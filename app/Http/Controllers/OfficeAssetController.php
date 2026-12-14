<?php

namespace App\Http\Controllers;

use App\Models\AssetBatch;
use App\Models\AssetCategory;
use App\Models\Branch;
use App\Models\Department;
use App\Models\OfficeAsset;
use App\Models\OfficeAssetItem;
use App\Models\OfficeAssetTransaction;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Response as ResponseFacade;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\SimpleExcel\SimpleExcelWriter;

class OfficeAssetController extends Controller
{
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));
        $filterBranch = (string) $request->query('branch', '');
        $filterDepartment = (string) $request->query('department', '');
        $filterCategory = (string) $request->query('category', '');
        $filterLevel = (string) $request->query('level', 'all');
        $groupBy = $request->query('groupBy') === 'category' ? 'category' : 'none';

        $assetQuery = OfficeAsset::with(['item.category', 'category', 'branch', 'department', 'batch.department'])
            ->when($search !== '', function ($query) use ($search) {
                $query->where(function ($q) use ($search) {
                    $q->whereHas('item', function ($iq) use ($search) {
                        $iq->where('name', 'like', '%' . $search . '%');
                    })->orWhere('name', 'like', '%' . $search . '%');
                });
            })
            ->when($filterBranch !== '', fn ($q) => $q->where('branch_id', $filterBranch))
            ->when($filterDepartment !== '', fn ($q) => $q->where('department_id', $filterDepartment))
            ->when($filterCategory !== '', function ($query) use ($filterCategory) {
                $query->where(function ($q) use ($filterCategory) {
                    $q->whereHas('item', fn ($iq) => $iq->where('asset_category_id', $filterCategory))
                        ->orWhere('asset_category_id', $filterCategory);
                });
            })
            ->when($filterLevel !== 'all', function ($query) use ($filterLevel) {
                if ($filterLevel === 'low') {
                    $query->whereHas('batch', fn ($bq) => $bq->whereColumn('total_cost', '<', 'minimum_cost'));
                } elseif ($filterLevel === 'high') {
                    $query->whereHas('batch', fn ($bq) => $bq->whereColumn('total_cost', '>', 'maximum_cost'));
                } elseif ($filterLevel === 'healthy') {
                    $query->whereHas('batch', function ($bq) {
                        $bq->whereColumn('total_cost', '>=', 'minimum_cost')
                            ->whereColumn('total_cost', '<=', 'maximum_cost');
                    });
                }
            });

        $assets = null;
        $groupedAssets = [];

        if ($groupBy === 'category') {
            $rawAssets = $assetQuery->get();

            $groupedAssets = $rawAssets
                ->groupBy(fn ($asset) => $asset->item->category->name ?? ($asset->category->name ?? 'Uncategorized'))
                ->map(function ($categoryAssets, $categoryName) {
                    $categoryTotalCost = $categoryAssets->sum(fn ($a) => ((float) ($a->cost ?? 0)) * ((int) ($a->balance ?? 0)));
                    $categoryTotalBalance = $categoryAssets->sum(fn ($a) => (int) ($a->balance ?? 0));

                    $branches = $categoryAssets
                        ->groupBy(fn ($asset) => $asset->branch->name ?? 'Unassigned Branch')
                        ->map(function ($branchAssets, $branchName) use ($categoryName) {
                            $branchTotalCost = $branchAssets->sum(fn ($a) => ((float) ($a->cost ?? 0)) * ((int) ($a->balance ?? 0)));
                            $branchTotalBalance = $branchAssets->sum(fn ($a) => (int) ($a->balance ?? 0));

                            $items = $branchAssets
                                ->groupBy(fn ($asset) => $asset->item->name ?? $asset->name ?? 'Unnamed Item')
                                ->map(function ($itemAssets, $itemName) use ($categoryName, $branchName) {
                                    $itemTotalCost = $itemAssets->sum(fn ($a) => ((float) ($a->cost ?? 0)) * ((int) ($a->balance ?? 0)));
                                    $itemTotalBalance = $itemAssets->sum(fn ($a) => (int) ($a->balance ?? 0));

                                    return [
                                        'key' => md5($categoryName . '|' . $branchName . '|' . $itemName),
                                        'name' => $itemName,
                                        'total_cost' => $itemTotalCost,
                                        'total_balance' => $itemTotalBalance,
                                        'assets' => $itemAssets
                                            ->sortBy(fn ($a) => ($a->department->name ?? '') . '|' . ($a->batch->name ?? ''))
                                            ->map(fn ($a) => [
                                                'id' => $a->id,
                                                'department_name' => $a->department->name ?? '-',
                                                'batch_name' => $a->batch->name ?? '-',
                                                'cost' => $a->cost,
                                                'balance' => (int) $a->balance,
                                                'total' => ((float) ($a->cost ?? 0)) * ((int) ($a->balance ?? 0)),
                                            ])
                                            ->values(),
                                    ];
                                })
                                ->sortKeys(SORT_NATURAL | SORT_FLAG_CASE)
                                ->values();

                            return [
                                'key' => md5($categoryName . '|' . $branchName),
                                'name' => $branchName,
                                'total_cost' => $branchTotalCost,
                                'total_balance' => $branchTotalBalance,
                                'items' => $items,
                            ];
                        })
                        ->sortKeys(SORT_NATURAL | SORT_FLAG_CASE)
                        ->values();

                    return [
                        'key' => md5($categoryName),
                        'name' => $categoryName,
                        'total_cost' => $categoryTotalCost,
                        'total_balance' => $categoryTotalBalance,
                        'branches' => $branches,
                    ];
                })
                ->sortKeys(SORT_NATURAL | SORT_FLAG_CASE)
                ->values();
        } else {
            $assets = $assetQuery
                ->orderByDesc('id')
                ->paginate(10)
                ->withQueryString()
                ->through(fn (OfficeAsset $asset) => [
                    'id' => $asset->id,
                    'asset_batch_id' => $asset->asset_batch_id,
                    'office_asset_item_id' => $asset->office_asset_item_id,
                    'asset_category_id' => $asset->asset_category_id,
                    'branch_id' => $asset->branch_id,
                    'department_id' => $asset->department_id,
                    'name' => $asset->item->name ?? $asset->name,
                    'category_name' => $asset->item->category->name ?? ($asset->category->name ?? '-'),
                    'photo_url' => $asset->photo ? Storage::url($asset->photo) : null,
                    'cost' => $asset->cost,
                    'balance' => (int) $asset->balance,
                    'minimum_balance' => $asset->minimum_balance,
                    'branch_name' => $asset->branch->name ?? '-',
                    'department_name' => $asset->department->name ?? '-',
                    'batch' => $asset->batch ? [
                        'id' => $asset->batch->id,
                        'name' => $asset->batch->name,
                        'department_id' => $asset->batch->department_id,
                        'department_name' => $asset->batch->department->name ?? '-',
                        'minimum_cost' => (float) $asset->batch->minimum_cost,
                        'maximum_cost' => (float) $asset->batch->maximum_cost,
                        'total_cost' => (float) $asset->batch->total_cost,
                    ] : null,
                ]);
        }

        return Inertia::render('OfficeAsset/Index', [
            'assets' => $assets,
            'groupedAssets' => $groupedAssets,
            'categories' => AssetCategory::orderBy('name')->get(['id', 'name', 'description']),
            'items' => OfficeAssetItem::with('category:id,name')->orderBy('name')->get(['id', 'asset_category_id', 'name', 'photo']),
            'batches' => AssetBatch::with('department:id,name')->orderBy('name')->get(['id', 'name', 'department_id', 'minimum_cost', 'maximum_cost', 'total_cost']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'filters' => [
                'search' => $search,
                'branch' => $filterBranch,
                'department' => $filterDepartment,
                'category' => $filterCategory,
                'level' => $filterLevel,
                'groupBy' => $groupBy,
            ],
        ]);
    }

    public function storeAsset(Request $request): JsonResponse
    {
        $validated = $this->validateAsset($request);

        $photoPath = $request->hasFile('photo')
            ? $request->file('photo')->store('office_assets', 'public')
            : null;

        $item = OfficeAssetItem::with('category')->findOrFail($validated['office_asset_item_id']);

        $asset = OfficeAsset::create([
            'asset_batch_id' => $validated['asset_batch_id'] ?? null,
            'office_asset_item_id' => $validated['office_asset_item_id'],
            'branch_id' => $validated['branch_id'],
            'department_id' => $validated['department_id'],
            'name' => $item->name,
            'asset_category_id' => $item->asset_category_id,
            'photo' => $photoPath,
            'cost' => $validated['cost'] ?? null,
            'balance' => $validated['balance'],
            'minimum_balance' => $validated['minimum_balance'] ?? null,
        ]);

        $this->recalculateBatchTotalCost($asset->asset_batch_id);

        return response()->json([
            'message' => 'Asset created successfully.',
            'asset' => $asset,
        ]);
    }

    public function updateAsset(Request $request, OfficeAsset $asset): JsonResponse
    {
        $validated = $this->validateAsset($request, $asset->id);
        $previousBatchId = $asset->asset_batch_id;

        $item = OfficeAssetItem::with('category')->findOrFail($validated['office_asset_item_id']);

        $data = [
            'asset_batch_id' => $validated['asset_batch_id'] ?? null,
            'office_asset_item_id' => $validated['office_asset_item_id'],
            'branch_id' => $validated['branch_id'],
            'department_id' => $validated['department_id'],
            'name' => $item->name,
            'asset_category_id' => $item->asset_category_id,
            'cost' => $validated['cost'] ?? null,
            'balance' => $validated['balance'],
            'minimum_balance' => $validated['minimum_balance'] ?? null,
        ];

        if ($request->hasFile('photo')) {
            $data['photo'] = $request->file('photo')->store('office_assets', 'public');
        }

        $asset->update($data);

        $this->recalculateBatchTotalCost($asset->asset_batch_id);
        if ($previousBatchId && $previousBatchId !== $asset->asset_batch_id) {
            $this->recalculateBatchTotalCost($previousBatchId);
        }

        return response()->json([
            'message' => 'Asset updated successfully.',
            'asset' => $asset,
        ]);
    }

    protected function validateAsset(Request $request, ?int $ignoreId = null): array
    {
        return $request->validate([
            'asset_batch_id' => ['nullable', 'exists:asset_batches,id'],
            'office_asset_item_id' => [
                'required',
                'exists:office_asset_items,id',
                Rule::unique('office_assets', 'office_asset_item_id')
                    ->where(fn ($q) => $q
                        ->where('office_asset_item_id', $request->input('office_asset_item_id'))
                        ->where('branch_id', $request->input('branch_id'))
                        ->where('department_id', $request->input('department_id')))
                    ->ignore($ignoreId),
            ],
            'branch_id' => ['required', 'exists:branches,id'],
            'department_id' => ['required', 'exists:departments,id'],
            'photo' => ['nullable', 'image', 'max:2048'],
            'cost' => ['nullable', 'numeric', 'min:0'],
            'balance' => ['required', 'integer', 'min:0'],
            'minimum_balance' => ['nullable', 'integer', 'min:0'],
        ], [
            'office_asset_item_id.unique' => 'This item already exists for the selected branch and department.',
        ]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255', Rule::unique('asset_categories', 'name')],
            'description' => ['nullable', 'string'],
        ]);

        $category = AssetCategory::create($validated);

        return response()->json([
            'message' => 'Category created successfully.',
            'category' => $category,
        ]);
    }

    public function updateCategory(Request $request, AssetCategory $category): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255', Rule::unique('asset_categories', 'name')->ignore($category->id)],
            'description' => ['nullable', 'string'],
        ]);

        $category->update($validated);

        return response()->json([
            'message' => 'Category updated successfully.',
            'category' => $category,
        ]);
    }

    public function destroyCategory(AssetCategory $category): JsonResponse
    {
        $itemCount = OfficeAssetItem::where('asset_category_id', $category->id)->count();
        $assetCount = OfficeAsset::where('asset_category_id', $category->id)->count();

        if ($itemCount > 0 || $assetCount > 0) {
            return response()->json(['message' => 'Cannot delete category because it is in use.'], 422);
        }

        $category->delete();

        return response()->json(['message' => 'Category deleted successfully.']);
    }

    public function storeItem(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'asset_category_id' => ['required', 'exists:asset_categories,id'],
            'name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('office_asset_items', 'name')
                    ->where(fn ($q) => $q->where('asset_category_id', $request->input('asset_category_id'))),
            ],
            'photo' => ['nullable', 'image', 'max:2048'],
        ]);

        $photoPath = $request->hasFile('photo')
            ? $request->file('photo')->store('office_asset_items', 'public')
            : null;

        $item = OfficeAssetItem::create([
            'asset_category_id' => $validated['asset_category_id'],
            'name' => $validated['name'],
            'photo' => $photoPath,
        ]);

        return response()->json([
            'message' => 'Item created successfully.',
            'item' => $item->load('category:id,name'),
        ]);
    }

    public function updateItem(Request $request, OfficeAssetItem $item): JsonResponse
    {
        $validated = $request->validate([
            'asset_category_id' => ['required', 'exists:asset_categories,id'],
            'name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('office_asset_items', 'name')
                    ->where(fn ($q) => $q->where('asset_category_id', $request->input('asset_category_id')))
                    ->ignore($item->id),
            ],
            'photo' => ['nullable', 'image', 'max:2048'],
        ]);

        $data = [
            'asset_category_id' => $validated['asset_category_id'],
            'name' => $validated['name'],
        ];

        if ($request->hasFile('photo')) {
            $data['photo'] = $request->file('photo')->store('office_asset_items', 'public');
        }

        $item->update($data);

        return response()->json([
            'message' => 'Item updated successfully.',
            'item' => $item->load('category:id,name'),
        ]);
    }

    public function destroyItem(OfficeAssetItem $item): JsonResponse
    {
        if (OfficeAsset::where('office_asset_item_id', $item->id)->exists()) {
            return response()->json(['message' => 'Cannot delete item because it is in use.'], 422);
        }

        $item->delete();

        return response()->json(['message' => 'Item deleted successfully.']);
    }

    public function storeBatch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'department_id' => ['required', 'exists:departments,id'],
            'minimum_cost' => ['required', 'numeric', 'min:0'],
            'maximum_cost' => ['required', 'numeric', 'min:0', 'gte:minimum_cost'],
        ]);

        $batch = AssetBatch::create([
            ...$validated,
            'total_cost' => 0,
        ]);

        return response()->json([
            'message' => 'Batch created successfully.',
            'batch' => $batch->load('department:id,name'),
        ]);
    }

    public function updateBatch(Request $request, AssetBatch $batch): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'department_id' => ['required', 'exists:departments,id'],
            'minimum_cost' => ['required', 'numeric', 'min:0'],
            'maximum_cost' => ['required', 'numeric', 'min:0', 'gte:minimum_cost'],
        ]);

        $batch->update($validated);

        return response()->json([
            'message' => 'Batch updated successfully.',
            'batch' => $batch->load('department:id,name'),
        ]);
    }

    public function destroyBatch(AssetBatch $batch): JsonResponse
    {
        if (OfficeAsset::where('asset_batch_id', $batch->id)->exists()) {
            return response()->json(['message' => 'Cannot delete batch because it is in use.'], 422);
        }

        $batch->delete();

        return response()->json(['message' => 'Batch deleted successfully.']);
    }

    public function storeTransaction(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'office_asset_id' => ['required', 'exists:office_assets,id'],
            'type' => ['required', 'in:in,out'],
            'quantity' => ['required', 'integer', 'min:1'],
            'date' => ['required', 'date'],
            'remark' => ['nullable', 'string'],
            'image' => ['nullable', 'image', 'max:2048'],
        ]);

        $asset = OfficeAsset::findOrFail($validated['office_asset_id']);

        if ($validated['type'] === 'out' && $asset->balance < (int) $validated['quantity']) {
            return response()->json(['message' => 'Insufficient balance.'], 422);
        }

        $imagePath = $request->hasFile('image')
            ? $request->file('image')->store('office_asset_transactions', 'public')
            : null;

        OfficeAssetTransaction::create([
            'office_asset_id' => $asset->id,
            'type' => $validated['type'],
            'quantity' => (int) $validated['quantity'],
            'date' => $validated['date'],
            'remark' => $validated['remark'] ?? null,
            'image' => $imagePath,
            'user_id' => $request->user()->id,
        ]);

        if ($validated['type'] === 'in') {
            $asset->increment('balance', (int) $validated['quantity']);
        } else {
            $asset->decrement('balance', (int) $validated['quantity']);
        }

        $this->recalculateBatchTotalCost($asset->asset_batch_id);

        return response()->json([
            'message' => 'Transaction recorded successfully.',
        ]);
    }

    public function exportCount(Request $request): JsonResponse
    {
        $startDate = (string) $request->query('start_date', '');
        $endDate = (string) $request->query('end_date', '');

        if ($startDate !== '' && $endDate !== '' && $startDate > $endDate) {
            return response()->json(['count' => 0]);
        }

        return response()->json([
            'count' => $this->buildExportQuery($request)->count(),
        ]);
    }

    public function exportTransactions(Request $request)
    {
        $startDate = (string) $request->query('start_date', '');
        $endDate = (string) $request->query('end_date', '');

        $request->validate([
            'start_date' => ['nullable', 'date'],
            'end_date' => array_filter(['nullable', 'date', $startDate !== '' ? 'after_or_equal:start_date' : null]),
            'branch_id' => ['nullable', 'exists:branches,id'],
            'category_id' => ['nullable', 'exists:asset_categories,id'],
            'type' => ['nullable', 'in:all,in,out'],
            'format' => ['nullable', 'in:xlsx,csv'],
        ]);

        $query = $this->buildExportQuery($request)
            ->orderBy('date', 'desc')
            ->orderBy('id', 'desc');

        $extension = $request->query('format') === 'csv' ? 'csv' : 'xlsx';
        $tempFilePath = tempnam(sys_get_temp_dir(), 'office_asset_tx_') . '.' . $extension;

        $writer = SimpleExcelWriter::create($tempFilePath)->addHeader([
            'Date',
            'Branch',
            'Product Name',
            'Category',
            'Department',
            'Type',
            'Quantity',
            'Unit Cost',
            'Total Cost',
            'Remark',
            'Recorded By',
        ]);

        foreach ($query->lazy(250) as $transaction) {
            $asset = $transaction->asset;
            $productName = $asset?->item?->name ?? $asset?->name ?? 'Unnamed';
            $categoryName = $asset?->item?->category?->name ?? ($asset?->category?->name ?? '-');
            $branchName = $asset?->branch?->name ?? '-';
            $departmentName = $asset?->department?->name ?? '-';
            $cost = $asset?->cost;
            $totalCost = ($cost !== null && $cost !== '') ? ((float) $cost * (int) $transaction->quantity) : null;

            $dateFormatted = $transaction->date
                ? Carbon::parse($transaction->date)->format('Y-m-d')
                : ($transaction->created_at ? $transaction->created_at->format('Y-m-d') : '-');

            $writer->addRow([
                'Date' => $dateFormatted,
                'Branch' => $branchName,
                'Product Name' => $productName,
                'Category' => $categoryName,
                'Department' => $departmentName,
                'Type' => strtoupper($transaction->type ?? ''),
                'Quantity' => (int) $transaction->quantity,
                'Unit Cost' => $cost !== null ? number_format((float) $cost, 2, '.', '') : '-',
                'Total Cost' => $totalCost !== null ? number_format((float) $totalCost, 2, '.', '') : '-',
                'Remark' => $transaction->remark ?? '-',
                'Recorded By' => $transaction->user?->name ?? '-',
            ]);
        }

        $writer->close();

        $dateSuffix = '';
        if ($startDate !== '' && $endDate !== '') {
            $dateSuffix = '_' . $startDate . '_to_' . $endDate;
        } elseif ($startDate !== '') {
            $dateSuffix = '_from_' . $startDate;
        } elseif ($endDate !== '') {
            $dateSuffix = '_until_' . $endDate;
        }

        $downloadFilename = 'office-asset-transactions' . $dateSuffix . '.' . $extension;

        return ResponseFacade::download($tempFilePath, $downloadFilename, [
            'Content-Type' => $extension === 'csv'
                ? 'text/csv'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend(true);
    }

    protected function buildExportQuery(Request $request)
    {
        $startDate = (string) $request->query('start_date', '');
        $endDate = (string) $request->query('end_date', '');
        $branchId = (string) $request->query('branch_id', '');
        $categoryId = (string) $request->query('category_id', '');
        $type = (string) $request->query('type', 'all');

        return OfficeAssetTransaction::query()
            ->with([
                'asset.item.category',
                'asset.category',
                'asset.branch',
                'asset.department',
                'user',
            ])
            ->when($startDate !== '', fn ($q) => $q->whereDate('date', '>=', $startDate))
            ->when($endDate !== '', fn ($q) => $q->whereDate('date', '<=', $endDate))
            ->when($branchId !== '', function ($q) use ($branchId) {
                $q->whereHas('asset', fn ($aq) => $aq->where('branch_id', $branchId));
            })
            ->when($categoryId !== '', function ($q) use ($categoryId) {
                $q->whereHas('asset', function ($aq) use ($categoryId) {
                    $aq->where(function ($sub) use ($categoryId) {
                        $sub->whereHas('item', fn ($iq) => $iq->where('asset_category_id', $categoryId))
                            ->orWhere('asset_category_id', $categoryId);
                    });
                });
            })
            ->when($type !== '' && $type !== 'all', fn ($q) => $q->where('type', $type));
    }

    protected function recalculateBatchTotalCost(?int $batchId): void
    {
        if (!$batchId) {
            return;
        }

        $total = OfficeAsset::query()
            ->where('asset_batch_id', $batchId)
            ->selectRaw('COALESCE(SUM(COALESCE(cost, 0) * balance), 0) as total_cost')
            ->value('total_cost');

        AssetBatch::whereKey($batchId)->update([
            'total_cost' => $total ?? 0,
        ]);
    }
}
