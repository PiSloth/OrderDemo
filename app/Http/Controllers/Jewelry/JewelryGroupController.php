<?php

namespace App\Http\Controllers\Jewelry;

use App\Http\Controllers\Controller;
use App\Models\BatchNumberAndGroup;
use App\Models\Branch;
use App\Models\GroupNumber;
use App\Models\GroupNumberComment;
use App\Models\ItemCategory;
use App\Models\JewelryItem;
use App\Services\Jewelry\JewelryExcelImportService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Response as ResponseFacade;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\SimpleExcel\SimpleExcelWriter;

class JewelryGroupController extends Controller
{
    public function index(Request $request): Response
    {
        $branchId = $request->filled('branch_id') ? (int) $request->input('branch_id') : null;
        $search = trim((string) $request->input('search', ''));

        $branches = Branch::query()
            ->where('is_jewelry_shop', true)
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn ($b) => ['id' => (int) $b->id, 'name' => (string) $b->name])
            ->all();

        $groups = GroupNumber::query()
            ->with(['purchaseBy:id,name'])
            ->when(!is_null($branchId), function ($q) use ($branchId) {
                $q->whereExists(function ($sub) use ($branchId) {
                    $sub->selectRaw('1')
                        ->from('jewelry_items')
                        ->whereColumn('jewelry_items.group_number_id', 'group_numbers.id')
                        ->where('jewelry_items.branch_id', (int) $branchId);
                });
            })
            ->when($search !== '', function ($q) use ($search, $branchId) {
                $like = "%{$search}%";

                $q->where(function ($w) use ($like, $branchId) {
                    $w->where('po_reference', 'like', $like)
                        ->orWhereExists(function ($sub) use ($like, $branchId) {
                            $sub->selectRaw('1')
                                ->from('jewelry_items')
                                ->whereColumn('jewelry_items.group_number_id', 'group_numbers.id')
                                ->when(!is_null($branchId), fn ($sq) => $sq->where('jewelry_items.branch_id', (int) $branchId))
                                ->where(function ($iw) use ($like) {
                                    $iw->where('jewelry_items.product_name', 'like', $like)
                                        ->orWhere('jewelry_items.barcode', 'like', $like);
                                });
                        });
                });
            })
            ->withCount([
                'jewelryItems as items_count' => function ($q) use ($branchId) {
                    $q->when(!is_null($branchId), fn ($qq) => $qq->where('branch_id', (int) $branchId));
                },
                'jewelryItems as registered_items_count' => function ($q) use ($branchId) {
                    $q->where('is_register', true)
                        ->when(!is_null($branchId), fn ($qq) => $qq->where('branch_id', (int) $branchId));
                },
            ])
            ->orderByRaw("(`purchase_status` = 'processing') DESC")
            ->orderByRaw("CASE WHEN `purchase_status` = 'processing' THEN `registered_items_count` ELSE -1 END DESC")
            ->orderByDesc('id')
            ->paginate(20)
            ->withQueryString()
            ->through(function (GroupNumber $g) {
                return [
                    'id' => (int) $g->id,
                    'number' => (string) $g->number,
                    'po_reference' => $g->po_reference,
                    'purchase_status' => (string) ($g->purchase_status ?? ''),
                    'is_purchase' => (bool) $g->is_purchase,
                    'purchase_by_name' => $g->purchaseBy?->name,
                    'skill_grade_label' => $g->skillGradeLabel(),
                    'items_count' => (int) ($g->items_count ?? 0),
                    'registered_items_count' => (int) ($g->registered_items_count ?? 0),
                    'started_at' => $g->started_at?->format('Y-m-d H:i'),
                    'finished_at' => $g->finished_at?->format('Y-m-d H:i'),
                ];
            });

        $categories = ItemCategory::query()
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn ($c) => ['id' => (int) $c->id, 'name' => (string) $c->name])
            ->all();

        $productNames = JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('product_name', '!=', '')
            ->select('product_name')
            ->distinct()
            ->orderBy('product_name')
            ->limit(500)
            ->pluck('product_name')
            ->map(fn ($v) => (string) $v)
            ->all();

        $qualityNames = JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->whereNotNull('quality')
            ->where('quality', '!=', '')
            ->select('quality')
            ->distinct()
            ->orderBy('quality')
            ->limit(500)
            ->pluck('quality')
            ->map(fn ($v) => (string) $v)
            ->all();

        return Inertia::render('Jewelry/Groups/Index', [
            'groups' => $groups,
            'branches' => $branches,
            'categories' => $categories,
            'productNames' => $productNames,
            'qualityNames' => $qualityNames,
            'importErrors' => session('jewelry_import_errors', []),
            'filters' => [
                'branch_id' => $branchId,
                'search' => $search,
            ],
        ]);
    }

    public function importNewGroup(Request $request, JewelryExcelImportService $service): RedirectResponse
    {
        $request->validate([
            'import_file' => ['required', 'file', 'mimes:xlsx,csv,ods'],
        ]);

        $file = $request->file('import_file');
        $path = $file?->getRealPath() ?: $file?->getPathname();
        if (!$path) {
            return back()->withErrors(['import_file' => 'Could not read uploaded file.']);
        }

        $userId = (int) auth()->id();
        $importErrors = [];
        $importedCount = 0;
        $createdGroupNumbers = [];
        $groupsCount = 0;

        try {
            DB::transaction(function () use ($service, $path, $userId, &$importErrors, &$importedCount, &$createdGroupNumbers, &$groupsCount) {
                $tmpNumber = 'TMP-' . (string) Str::uuid();

                $group = GroupNumber::create([
                    'number' => $tmpNumber,
                    'po_reference' => null,
                    'purchase_by' => null,
                    'is_purchase' => false,
                    'purchase_status' => 'not_started',
                ]);

                $group->update([
                    'number' => 'JV-' . str_pad((string) $group->id, 6, '0', STR_PAD_LEFT),
                ]);

                $result = $service->importIntoGroup($group, $path, $userId);
                if (!empty($result['errors'])) {
                    $importErrors = array_values($result['errors']);
                    throw new \RuntimeException($importErrors[0] ?? 'Import failed.');
                }

                $importedCount = (int) ($result['inserted'] ?? 0);
                $groups = $result['groups'] ?? [];
                $groupsCount = is_array($groups) ? count($groups) : 0;
                $newGroups = is_array($groups) ? array_values(array_filter($groups, fn ($g) => !empty($g['is_new']))) : [];
                $createdGroupNumbers = array_values(array_filter(array_map(fn ($g) => (string) ($g['number'] ?? ''), $newGroups), fn ($v) => $v !== ''));
            });
        } catch (\Throwable $e) {
            if (!empty($importErrors)) {
                return back()
                    ->with('jewelry_import_errors', $importErrors)
                    ->withErrors(['import_file' => $importErrors[0] ?? 'Import failed.']);
            }

            return back()->withErrors(['import_file' => $e->getMessage() ?: 'Import failed.']);
        }

        if ($groupsCount > 1) {
            $suffix = empty($createdGroupNumbers) ? '' : (' New groups: ' . implode(', ', $createdGroupNumbers));
            $message = "Imported {$importedCount} items across {$groupsCount} groups. First group created." . $suffix;
        } else {
            $message = "Imported {$importedCount} items into new group.";
        }

        return back()->with('message', $message);
    }

    public function updateExistingByBarcode(Request $request, JewelryExcelImportService $service): RedirectResponse
    {
        $validated = $request->validate([
            'update_file' => ['required', 'file', 'mimes:xlsx,csv,ods'],
            'branch_id' => ['nullable', 'integer'],
        ]);

        $file = $request->file('update_file');
        $path = $file?->getRealPath() ?: $file?->getPathname();
        if (!$path) {
            return back()->withErrors(['update_file' => 'Could not read uploaded file.']);
        }

        $branchId = isset($validated['branch_id']) && $validated['branch_id'] !== '' ? (int) $validated['branch_id'] : null;

        try {
            $result = $service->updateExistingByBarcode($path, $branchId);
        } catch (\Throwable $e) {
            return back()->withErrors(['update_file' => $e->getMessage() ?: 'Update failed.']);
        }

        $updatedCount = (int) ($result['updated'] ?? 0);

        $messages = [];
        $messages = array_merge($messages, (array) ($result['errors'] ?? []));
        $messages = array_merge($messages, (array) ($result['not_found'] ?? []));
        $messages = array_merge($messages, (array) ($result['warnings'] ?? []));
        $messages = array_values(array_filter(array_map(fn ($v) => trim((string) $v), $messages), fn ($v) => $v !== ''));

        $notFoundCount = is_array($result['not_found'] ?? null) ? count($result['not_found']) : 0;
        $suffix = $notFoundCount > 0 ? " ({$notFoundCount} barcodes not found)" : '';

        return back()
            ->with('jewelry_import_errors', $messages)
            ->with('message', "Updated {$updatedCount} item(s) by barcode{$suffix}.");
    }

    public function updateExternalByMatch(Request $request, JewelryExcelImportService $service): RedirectResponse
    {
        $validated = $request->validate([
            'external_file' => ['required', 'file', 'mimes:xlsx,csv,ods'],
            'branch_id' => ['nullable', 'integer'],
        ]);

        $file = $request->file('external_file');
        $path = $file?->getRealPath() ?: $file?->getPathname();
        if (!$path) {
            return back()->withErrors(['external_file' => 'Could not read uploaded file.']);
        }

        $branchId = isset($validated['branch_id']) && $validated['branch_id'] !== '' ? (int) $validated['branch_id'] : null;

        try {
            $result = $service->updateExternalIdAndLotSerialByMatch($path, $branchId);
        } catch (\Throwable $e) {
            return back()->withErrors(['external_file' => $e->getMessage() ?: 'Update failed.']);
        }

        $externalUpdatedCount = (int) ($result['updated'] ?? 0);

        $messages = [];
        $messages = array_merge($messages, (array) ($result['errors'] ?? []));
        $messages = array_merge($messages, (array) ($result['not_found'] ?? []));
        $messages = array_merge($messages, (array) ($result['warnings'] ?? []));
        $messages = array_values(array_filter(array_map(fn ($v) => trim((string) $v), $messages), fn ($v) => $v !== ''));

        $notFoundCount = is_array($result['not_found'] ?? null) ? count($result['not_found']) : 0;
        $suffix = $notFoundCount > 0 ? " ({$notFoundCount} row(s) not matched)" : '';

        return back()
            ->with('jewelry_import_errors', $messages)
            ->with('message', "Updated {$externalUpdatedCount} item(s) external fields{$suffix}.");
    }

    public function exportOptions(Request $request): JsonResponse
    {
        $branchId = $request->filled('branch_id') ? (int) $request->input('branch_id') : null;
        $poRefSearch = trim((string) $request->input('po_ref_search', ''));
        $barcodeSearch = trim((string) $request->input('barcode_search', ''));
        $productNameSearch = trim((string) $request->input('product_name_search', ''));

        $poRefs = $this->cleanStringArray($request->input('po_refs', []));
        $barcodes = $this->cleanStringArray($request->input('barcodes', []));
        $productNames = $this->cleanStringArray($request->input('product_names', []));

        $poRefOptions = GroupNumber::query()
            ->whereNotNull('po_reference')
            ->where('po_reference', '!=', '')
            ->when($poRefSearch !== '', fn ($q) => $q->where('po_reference', 'like', "%{$poRefSearch}%"))
            ->when(!is_null($branchId), function ($q) use ($branchId) {
                $q->whereExists(function ($sub) use ($branchId) {
                    $sub->selectRaw('1')
                        ->from('jewelry_items')
                        ->whereColumn('jewelry_items.group_number_id', 'group_numbers.id')
                        ->where('jewelry_items.branch_id', (int) $branchId);
                });
            })
            ->select('po_reference')
            ->distinct()
            ->orderBy('po_reference')
            ->limit(500)
            ->pluck('po_reference')
            ->map(fn ($v) => (string) $v)
            ->all();

        $barcodeOptions = JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->whereNotNull('barcode')
            ->where('barcode', '!=', '')
            ->when($barcodeSearch !== '', fn ($q) => $q->where('barcode', 'like', "%{$barcodeSearch}%"))
            ->select('barcode')
            ->distinct()
            ->orderBy('barcode')
            ->limit(500)
            ->pluck('barcode')
            ->map(fn ($v) => (string) $v)
            ->all();

        $productNameOptions = JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('product_name', '!=', '')
            ->when($productNameSearch !== '', fn ($q) => $q->where('product_name', 'like', "%{$productNameSearch}%"))
            ->select('product_name')
            ->distinct()
            ->orderBy('product_name')
            ->limit(500)
            ->pluck('product_name')
            ->map(fn ($v) => (string) $v)
            ->all();

        $previewItems = [];
        $previewHasMore = false;
        $matchedCount = 0;

        $hasAnyFilter = !empty($poRefs) || !empty($barcodes) || !empty($productNames);
        if ($hasAnyFilter) {
            $baseQuery = $this->exportItemsQuery($branchId, $poRefs, $barcodes, $productNames);

            $matchedCount = (int) (clone $baseQuery)
                ->reorder()
                ->count('jewelry_items.id');

            $preview = (clone $baseQuery)
                ->limit(201)
                ->get([
                    'jewelry_items.id',
                    'jewelry_items.product_name',
                    'jewelry_items.barcode',
                    'group_numbers.po_reference as po_reference',
                ]);

            $previewHasMore = $preview->count() > 200;
            $slice = $previewHasMore ? $preview->take(200)->values() : $preview;
            $previewItems = $slice->map(fn ($it) => [
                'id' => (int) $it->id,
                'product_name' => (string) ($it->product_name ?? ''),
                'barcode' => (string) ($it->barcode ?? ''),
                'po_reference' => (string) ($it->po_reference ?? ''),
            ])->all();
        }

        return response()->json([
            'po_ref_options' => $poRefOptions,
            'barcode_options' => $barcodeOptions,
            'product_name_options' => $productNameOptions,
            'matched_count' => $matchedCount,
            'preview_items' => $previewItems,
            'preview_has_more' => $previewHasMore,
        ]);
    }

    public function exportFilteredItems(Request $request)
    {
        $branchId = $request->filled('branch_id') ? (int) $request->input('branch_id') : null;
        $selectedPoRefs = $this->cleanStringArray($request->input('po_refs', []));
        $selectedBarcodes = $this->cleanStringArray($request->input('barcodes', []));
        $selectedProductNames = $this->cleanStringArray($request->input('product_names', []));

        $hasAnyExportFilter = !empty($selectedPoRefs) || !empty($selectedBarcodes) || !empty($selectedProductNames);
        if (!$hasAnyExportFilter) {
            return response()->json([
                'message' => 'Please select at least one filter (PO Ref / Barcode / Product name) to export.',
            ], 422);
        }

        $tempFilePath = tempnam(sys_get_temp_dir(), 'jewelry_items_') . '.xlsx';

        $writer = SimpleExcelWriter::create($tempFilePath)
            ->addHeader([
                'ID',
                'Lot/Serial Number',
                'Purchase Order',
                'Barcode',
                'Addition Wastage(g)',
                'Addition Wastage K',
                'Addition Wastage P',
                'Addition Wastage Y',
                'Labor Fee(s)',
            ]);

        $this->exportItemsQuery($branchId, $selectedPoRefs, $selectedBarcodes, $selectedProductNames)
            ->select([
                'jewelry_items.id as id',
                'jewelry_items.external_id',
                'jewelry_items.lot_serial',
                'group_numbers.po_reference as po_reference',
                'jewelry_items.barcode',
                'jewelry_items.profit_loss',
                'jewelry_items.goldsmith_labor_fee',
                'jewelry_items.profit_labor_fee',
                'jewelry_items.stone_price',
            ])
            ->chunkById(1000, function ($chunk) use ($writer) {
                foreach ($chunk as $r) {
                    $profitLoss = (float) ($r->profit_loss ?? 0);
                    $profitLossStr = $profitLoss == 0.0 ? '0' : number_format($profitLoss, 2, '.', '');
                    [$wK, $wP, $wY] = $this->calcAdditionWastageKPY($profitLoss);

                    $writer->addRow([
                        'ID' => $this->zeroIfBlank((string) ($r->external_id ?? '')),
                        'Lot/Serial Number' => $this->zeroIfBlank((string) ($r->lot_serial ?? '')),
                        'Purchase Order' => $this->zeroIfBlank((string) ($r->po_reference ?? '')),
                        'Barcode' => $this->zeroIfBlank((string) ($r->barcode ?? '')),
                        'Addition Wastage(g)' => $this->zeroIfBlank($profitLossStr),
                        'Addition Wastage K' => $this->zeroIfBlank($wK),
                        'Addition Wastage P' => $this->zeroIfBlank($wP),
                        'Addition Wastage Y' => $this->zeroIfBlank($wY),
                        'Labor Fee(s)' => $this->zeroIfBlank($this->formatLaborFee($r->goldsmith_labor_fee ?? null, $r->profit_labor_fee ?? null, $r->stone_price ?? null)),
                    ]);
                }
            }, 'jewelry_items.id', 'id');

        $writer->close();

        // If PO Ref filter is used, mark all items in those PO refs as registered by the exporter.
        if (!empty($selectedPoRefs)) {
            $userId = auth()->id();
            if (!is_null($userId)) {
                JewelryItem::query()
                    ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
                    ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
                    ->whereIn('group_numbers.po_reference', $selectedPoRefs)
                    ->where(function ($q) {
                        $q->where('jewelry_items.is_register', false)
                            ->orWhereNull('jewelry_items.register_by_id');
                    })
                    ->update([
                        'is_register' => true,
                        'register_by_id' => (int) $userId,
                        'updated_at' => now(),
                    ]);
            }
        }

        $filename = Carbon::now()->format('Ymd_His') . '-jewelry-items.xlsx';
        return ResponseFacade::download($tempFilePath, $filename)->deleteFileAfterSend(true);
    }

    public function storeCategory(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255', Rule::unique('item_categories', 'name')],
        ]);

        ItemCategory::create([
            'name' => trim((string) $validated['name']),
        ]);

        return back()->with('message', 'Category created.');
    }

    public function updateCategory(Request $request, ItemCategory $category): RedirectResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255', Rule::unique('item_categories', 'name')->ignore($category->id)],
        ]);

        $category->update([
            'name' => trim((string) $validated['name']),
        ]);

        return back()->with('message', 'Category updated.');
    }

    public function destroyCategory(ItemCategory $category): RedirectResponse
    {
        $category->delete();

        return back()->with('message', 'Category deleted.');
    }

    public function lookupProductCategory(Request $request): JsonResponse
    {
        $productName = trim((string) $request->input('product_name', ''));
        $branchId = $request->filled('branch_id') ? (int) $request->input('branch_id') : null;

        if ($productName === '') {
            return response()->json(['item_category_id' => null]);
        }

        $existing = JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('product_name', $productName)
            ->select('item_category_id', DB::raw('COUNT(*) as c'))
            ->groupBy('item_category_id')
            ->orderByDesc('c')
            ->value('item_category_id');

        return response()->json([
            'item_category_id' => $existing ? (int) $existing : null,
        ]);
    }

    public function saveProductCategoryMapping(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'product_name' => ['required', 'string', 'max:255'],
            'category_id' => ['required', 'integer', Rule::exists('item_categories', 'id')],
            'branch_id' => ['nullable', 'integer'],
        ]);

        $productName = trim((string) $validated['product_name']);
        $categoryId = (int) $validated['category_id'];
        $branchId = isset($validated['branch_id']) && $validated['branch_id'] !== '' ? (int) $validated['branch_id'] : null;

        $q = JewelryItem::query()->where('product_name', $productName);
        if (!is_null($branchId)) {
            $q->where('branch_id', (int) $branchId);
        }

        $q->update([
            'item_category_id' => $categoryId,
            'updated_at' => now(),
        ]);

        return back()->with('message', 'Product category mapping saved.');
    }

    public function show(GroupNumber $group): Response
    {
        $group->load('purchaseBy:id,name');

        $items = JewelryItem::query()
            ->where('group_number_id', $group->id)
            ->orderByRaw('batch_id is null')
            ->orderBy('batch_id')
            ->orderBy('id')
            ->get();

        $batchLinks = BatchNumberAndGroup::query()
            ->where('group_number_id', $group->id)
            ->get()
            ->keyBy(fn ($r) => (int) $r->batch_id);

        $batchSummaries = [];
        $grouped = $items->groupBy(fn ($i) => (int) ($i->batch_id ?? 0));
        foreach ($grouped as $batchId => $rows) {
            $batchSummaries[] = [
                'batch_id' => (int) $batchId,
                'count' => (int) $rows->count(),
                'product_name' => (string) ($rows->first()->product_name ?? ''),
                'quality' => (string) ($rows->first()->quality ?? ''),
                'gold_weight' => (float) $rows->sum(fn ($r) => (float) $r->gold_weight),
                'total_weight' => (float) $rows->sum(fn ($r) => (float) $r->total_weight),
                'goldsmith_deduction' => (float) $rows->sum(fn ($r) => (float) $r->goldsmith_deduction),
                'goldsmith_labor_fee' => (int) $rows->sum(fn ($r) => (int) $r->goldsmith_labor_fee),
                'kyauk_weight' => (float) $rows->sum(fn ($r) => (float) $r->kyauk_weight),
                'stone_price' => (int) $rows->sum(fn ($r) => (int) ($r->stone_price ?? 0)),
                'profit_loss' => (float) $rows->sum(fn ($r) => (float) ($r->profit_loss ?? 0)),
                'profit_labor_fee' => (int) $rows->sum(fn ($r) => (int) ($r->profit_labor_fee ?? 0)),
                'is_post' => (bool) ($batchLinks[$batchId]->is_post ?? false),
            ];
        }

        $totalWeight = (float) $items->sum(fn ($r) => (float) $r->total_weight);
        $totalGoldsmithDeduction = (float) $items->sum(fn ($r) => (float) $r->goldsmith_deduction);

        $footer = [
            'item_count' => (int) $items->count(),
            'total_weight' => $totalWeight,
            'goldsmith_deduction' => $totalGoldsmithDeduction,
            'total_weight_plus_deduction' => $totalWeight + $totalGoldsmithDeduction,
        ];

        $poOk = trim((string) ($group->po_reference ?? '')) !== '';
        $allPosted = true;
        if ($items->isNotEmpty()) {
            foreach ($batchSummaries as $b) {
                if (empty($b['is_post'])) {
                    $allPosted = false;
                    break;
                }
            }
        }
        $canFinish = $poOk && $allPosted;

        $comments = GroupNumberComment::query()
            ->where('group_number_id', $group->id)
            ->with(['user:id,name'])
            ->latest('id')
            ->get()
            ->map(fn ($c) => [
                'id' => (int) $c->id,
                'user_name' => (string) ($c->user?->name ?? '—'),
                'content' => (string) ($c->content ?? ''),
                'created_at' => $c->created_at?->format('Y-m-d H:i') ?? '',
            ])
            ->all();

        $serializedItems = $items->map(fn ($item) => [
            'id' => (int) $item->id,
            'batch_id' => (int) ($item->batch_id ?? 0),
            'product_name' => (string) ($item->product_name ?? ''),
            'quality' => (string) ($item->quality ?? ''),
            'total_weight' => (float) $item->total_weight,
            'kyauk_weight' => (float) $item->kyauk_weight,
            'goldsmith_deduction' => (float) $item->goldsmith_deduction,
            'goldsmith_labor_fee' => (int) $item->goldsmith_labor_fee,
            'stone_price' => (int) ($item->stone_price ?? 0),
            'profit_loss' => (float) ($item->profit_loss ?? 0),
            'profit_labor_fee' => (int) ($item->profit_labor_fee ?? 0),
            'barcode' => (string) ($item->barcode ?? ''),
            'external_id' => (string) ($item->external_id ?? ''),
            'lot_serial' => (string) ($item->lot_serial ?? ''),
            'is_register' => (bool) ($item->is_register ?? false),
        ])->all();

        return Inertia::render('Jewelry/Groups/Show', [
            'group' => [
                'id' => (int) $group->id,
                'number' => (string) $group->number,
                'po_reference' => (string) ($group->po_reference ?? ''),
                'purchase_status' => (string) ($group->purchase_status ?? ''),
                'is_purchase' => (bool) $group->is_purchase,
                'purchase_by_name' => $group->purchaseBy?->name,
                'started_at_ts' => $group->started_at?->getTimestamp(),
                'finished_at_ts' => $group->finished_at?->getTimestamp(),
                'started_at_formatted' => $group->started_at?->format('Y-m-d H:i'),
                'finished_at_formatted' => $group->finished_at?->format('Y-m-d H:i'),
            ],
            'items' => $serializedItems,
            'batchSummaries' => $batchSummaries,
            'footer' => $footer,
            'canFinish' => $canFinish,
            'durationMinutes' => $group->durationMinutes(),
            'gradeLabel' => $group->skillGradeLabel(),
            'gradeValue' => $group->calculatedSkillGrade(),
            'comments' => $comments,
        ]);
    }

    public function savePoReference(Request $request, GroupNumber $group): RedirectResponse
    {
        $validated = $request->validate([
            'po_reference' => ['nullable', 'string', 'max:255'],
        ]);

        $old = trim((string) ($group->po_reference ?? ''));
        $new = trim((string) ($validated['po_reference'] ?? ''));

        $group->update([
            'po_reference' => $new !== '' ? $new : null,
        ]);

        if ($old !== $new) {
            $content = match (true) {
                $old === '' && $new !== '' => "PO reference added: {$new}",
                $old !== '' && $new === '' => "PO reference cleared (was {$old})",
                default => "PO reference changed: {$old} → {$new}",
            };

            GroupNumberComment::create([
                'group_number_id' => $group->id,
                'user_id' => auth()->id(),
                'content' => $content,
            ]);
        }

        return back()->with('message', 'PO reference updated.');
    }

    public function start(GroupNumber $group): RedirectResponse
    {
        if (!$group->started_at) {
            $purchaseBy = $group->purchase_by ?: auth()->id();
            $group->update([
                'started_at' => now(),
                'purchase_status' => 'processing',
                'purchase_by' => $purchaseBy,
            ]);
        }

        return back();
    }

    public function finish(Request $request, GroupNumber $group): RedirectResponse
    {
        $poInput = $request->has('po_reference')
            ? $request->input('po_reference')
            : $group->po_reference;
        $po = trim((string) ($poInput ?? ''));

        if ($po === '') {
            return back()
                ->withErrors(['po_reference' => 'PO reference is required to finish.'])
                ->with('error', 'Please enter PO reference before finishing.');
        }

        $oldPo = trim((string) ($group->po_reference ?? ''));

        if (!$this->allBatchesPosted($group)) {
            return back()->with('error', 'Please post all batches before finishing.');
        }

        if (!$group->started_at) {
            $group->started_at = now();
        }

        $group->finished_at = now();
        $group->purchase_status = 'done';
        $group->is_purchase = true;
        $group->po_reference = $po;
        $group->entry_skill_grade = $group->calculatedSkillGrade();
        $group->save();

        if ($oldPo !== $po) {
            $content = $oldPo === '' ? "PO reference added: {$po}" : "PO reference changed: {$oldPo} → {$po}";

            GroupNumberComment::create([
                'group_number_id' => $group->id,
                'user_id' => auth()->id(),
                'content' => $content,
            ]);
        }

        return back()->with('message', 'Group finished.');
    }

    public function toggleBatchPost(Request $request, GroupNumber $group, int $batchId): RedirectResponse
    {
        $validated = $request->validate([
            'is_post' => ['required', 'boolean'],
        ]);

        $isPost = (bool) $validated['is_post'];

        BatchNumberAndGroup::updateOrCreate(
            ['group_number_id' => $group->id, 'batch_id' => (int) $batchId],
            ['is_post' => $isPost, 'post_by' => $isPost ? auth()->id() : null]
        );

        return back();
    }

    public function toggleItemRegister(GroupNumber $group, JewelryItem $item): RedirectResponse
    {
        abort_if((int) $item->group_number_id !== (int) $group->id, 404);

        $new = !$item->is_register;
        $item->update([
            'is_register' => $new,
            'register_by_id' => $new ? auth()->id() : null,
        ]);

        return back();
    }

    public function registerItem(GroupNumber $group, JewelryItem $item): RedirectResponse
    {
        abort_if((int) $item->group_number_id !== (int) $group->id, 404);

        if (!(bool) $item->is_register) {
            $item->update([
                'is_register' => true,
                'register_by_id' => auth()->id(),
            ]);
        }

        return back();
    }

    public function addComment(Request $request, GroupNumber $group): RedirectResponse
    {
        $validated = $request->validate([
            'content' => ['required', 'string', 'max:2000'],
        ]);

        GroupNumberComment::create([
            'group_number_id' => $group->id,
            'user_id' => auth()->id(),
            'content' => trim((string) $validated['content']),
        ]);

        return back()->with('message', 'Comment added.');
    }

    private function allBatchesPosted(GroupNumber $group): bool
    {
        $batchIds = JewelryItem::query()
            ->where('group_number_id', $group->id)
            ->selectRaw('COALESCE(batch_id, 0) as batch_id')
            ->distinct()
            ->pluck('batch_id')
            ->map(fn ($v) => (int) $v)
            ->values();

        if ($batchIds->isEmpty()) {
            return true;
        }

        $posted = BatchNumberAndGroup::query()
            ->where('group_number_id', $group->id)
            ->whereIn('batch_id', $batchIds)
            ->pluck('is_post', 'batch_id');

        foreach ($batchIds as $batchId) {
            if (empty($posted[$batchId])) {
                return false;
            }
        }

        return true;
    }

    private function cleanStringArray(mixed $values): array
    {
        return array_values(array_filter(
            array_map(fn ($v) => trim((string) $v), (array) $values),
            fn ($v) => $v !== ''
        ));
    }

    private function exportItemsQuery(?int $branchId, array $poRefs, array $barcodes, array $productNames): Builder
    {
        return JewelryItem::query()
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->when(!empty($poRefs), fn ($q) => $q->whereIn('group_numbers.po_reference', $poRefs))
            ->when(!empty($barcodes), fn ($q) => $q->whereIn('jewelry_items.barcode', $barcodes))
            ->when(!empty($productNames), fn ($q) => $q->whereIn('jewelry_items.product_name', $productNames))
            ->orderByDesc('jewelry_items.id');
    }

    private function zeroIfBlank(?string $value): string
    {
        $value = trim((string) ($value ?? ''));
        return $value === '' ? '0' : $value;
    }

    /**
     * Convert grams to K/P/Y parts using: base = g / 16.329
     * Returns strings: [K, P, Y]
     */
    private function calcAdditionWastageKPY(?float $grams): array
    {
        $g = (float) ($grams ?? 0);
        if ($g == 0.0) {
            return ['0', '0', '0.00'];
        }

        $gAbs = abs($g);
        $base = $gAbs / 16.329;

        $k = (int) floor($base + 1e-9);
        $fracBase = max(0.0, $base - $k);

        $pFloat = $fracBase * 16;
        $p = (int) floor($pFloat + 1e-9);
        $fracP = max(0.0, $pFloat - $p);

        $yFloat = $fracP * 8;
        $y = number_format($yFloat, 2, '.', '');

        return [(string) $k, (string) $p, $y];
    }

    private function formatLaborFee(?int $goldsmithLaborFee, ?int $profitLaborFee, ?int $stonePrice): string
    {
        $goldsmithLaborFee = (int) ($goldsmithLaborFee ?? 0);
        $profitLaborFee = (int) ($profitLaborFee ?? 0);
        $stonePrice = (int) ($stonePrice ?? 0);
        $sum = ((float) ($goldsmithLaborFee + $profitLaborFee)) + (((float) $stonePrice) / 2.0);

        if ($sum == 0.0) {
            return '0';
        }

        return fmod($sum, 1.0) == 0.0
            ? (string) ((int) $sum)
            : rtrim(rtrim(number_format($sum, 1, '.', ''), '0'), '.');
    }
}
