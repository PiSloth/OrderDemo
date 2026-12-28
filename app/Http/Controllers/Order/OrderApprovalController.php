<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\ApprovedOrder;
use App\Models\Design;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\Product;
use App\Models\ProductSupplierOrderHistory;
use App\Models\Quality;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class OrderApprovalController extends Controller
{
    public function __construct(
        protected TodoModuleContextService $todoModuleContext,
        protected TodoRuleEngineService $ruleEngine,
    ) {}

    /**
     * Requested Orders grouped by Supplier (default), Product, or Gram (Status 3 -> Status 4 Approval Queue).
     */
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));
        $goldType = trim((string) $request->query('gold_type', ''));
        $itemName = trim((string) $request->query('item_name', ''));
        $branchName = trim((string) $request->query('branch_name', ''));
        $groupBy = (string) $request->query('group_by', 'supplier');
        if (!in_array($groupBy, ['supplier', 'product', 'gram'], true)) {
            $groupBy = 'supplier';
        }

        $requestedLines = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 3)->where('is_scheduled', false))
            ->with([
                'order:id,order_number,branch_id,status_id',
                'order.branch:id,name',
                'product:id,source_product_key,odoo_reference,product_name,item_name,image_path,category,gold_type',
                'requestedOrders.supplierProduct.supplier:id,name',
                'approvedOrder.supplierProduct.supplier:id,name',
            ])
            ->get();

        // Filter options derived strictly from currently retrieved Status 3 order lines
        $filterOptions = [
            'gold_types' => $requestedLines
                ->pluck('product.gold_type')
                ->filter(fn ($v) => $v !== null && trim((string) $v) !== '')
                ->map(fn ($v) => (string) $v)
                ->unique()
                ->sort(SORT_NATURAL | SORT_FLAG_CASE)
                ->values()
                ->all(),
            'item_names' => $requestedLines
                ->pluck('product.item_name')
                ->filter(fn ($v) => $v !== null && trim((string) $v) !== '')
                ->map(fn ($v) => (string) $v)
                ->unique()
                ->sort(SORT_NATURAL | SORT_FLAG_CASE)
                ->values()
                ->all(),
            'branch_names' => $requestedLines
                ->pluck('order.branch.name')
                ->filter(fn ($v) => $v !== null && trim((string) $v) !== '')
                ->map(fn ($v) => (string) $v)
                ->unique()
                ->sort(SORT_NATURAL | SORT_FLAG_CASE)
                ->values()
                ->all(),
        ];

        $filteredLines = $requestedLines->filter(function (OrderLine $line) use ($goldType, $itemName, $branchName) {
            if ($goldType !== '' && (string) ($line->product?->gold_type ?? '') !== $goldType) {
                return false;
            }
            if ($itemName !== '' && (string) ($line->product?->item_name ?? '') !== $itemName) {
                return false;
            }
            if ($branchName !== '' && (string) ($line->order?->branch?->name ?? '') !== $branchName) {
                return false;
            }
            return true;
        });

        $grouped = [];

        foreach ($filteredLines as $line) {
            $qty = $line->effectiveQty();
            $grams = $line->estimatedGrams();
            $quoteCount = $line->requestedOrders->count();

            if ($groupBy === 'supplier') {
                // Collect distinct suppliers attached via requestedOrders (or approvedOrder)
                $lineSuppliers = [];
                foreach ($line->requestedOrders as $ro) {
                    $sup = $ro->supplierProduct?->supplier;
                    if ($sup) {
                        $lineSuppliers[$sup->id] = $sup->name;
                    }
                }
                if ($line->approvedOrder?->supplierProduct?->supplier) {
                    $sup = $line->approvedOrder->supplierProduct->supplier;
                    $lineSuppliers[$sup->id] = $sup->name;
                }
                if (empty($lineSuppliers)) {
                    $lineSuppliers['unassigned'] = 'Unassigned Supplier';
                }

                foreach ($lineSuppliers as $sid => $sname) {
                    if ($search !== '' && stripos($sname, $search) === false) {
                        continue;
                    }
                    $key = (string) $sid;
                    if (!isset($grouped[$key])) {
                        $grouped[$key] = [
                            'group_by' => 'supplier',
                            'group_key' => $key,
                            'title' => $sname,
                            'subtitle' => $key === 'unassigned' ? 'No supplier quote attached yet' : 'Requested supplier quotes',
                            'odoo_reference' => null,
                            'image_path' => null,
                            'line_count' => 0,
                            'order_ids' => [],
                            'total_qty' => 0,
                            'total_grams' => 0.0,
                            'quote_count' => 0,
                            'sort_weight' => 0.0,
                        ];
                    }
                    $grouped[$key]['line_count']++;
                    $grouped[$key]['order_ids'][$line->order_id] = true;
                    $grouped[$key]['total_qty'] += $qty;
                    $grouped[$key]['total_grams'] = round($grouped[$key]['total_grams'] + $grams, 3);
                    $grouped[$key]['quote_count'] += $quoteCount;
                }
            } elseif ($groupBy === 'gram') {
                $minStr = rtrim(rtrim(number_format((float) $line->weight_min, 3, '.', ''), '0'), '.');
                $maxStr = rtrim(rtrim(number_format((float) $line->weight_max, 3, '.', ''), '0'), '.');
                $key = "{$minStr}-{$maxStr}";
                $label = $minStr === $maxStr ? "{$minStr} g" : "{$minStr} – {$maxStr} g";

                if ($search !== '' && stripos($label, $search) === false && stripos($key, $search) === false) {
                    continue;
                }

                if (!isset($grouped[$key])) {
                    $grouped[$key] = [
                        'group_by' => 'gram',
                        'group_key' => $key,
                        'title' => $label,
                        'subtitle' => 'Unit weight range',
                        'odoo_reference' => null,
                        'image_path' => null,
                        'line_count' => 0,
                        'order_ids' => [],
                        'total_qty' => 0,
                        'total_grams' => 0.0,
                        'quote_count' => 0,
                        'sort_weight' => (float) $line->weight_min,
                    ];
                }
                $grouped[$key]['line_count']++;
                $grouped[$key]['order_ids'][$line->order_id] = true;
                $grouped[$key]['total_qty'] += $qty;
                $grouped[$key]['total_grams'] = round($grouped[$key]['total_grams'] + $grams, 3);
                $grouped[$key]['quote_count'] += $quoteCount;
            } else {
                // groupBy === 'product'
                $product = $line->product;
                $pid = $product ? (string) $product->id : 'unlinked';
                $title = $product?->product_name ?: ($line->product_name_snapshot ?: 'Unlinked Product');
                $odooRef = $product?->odoo_reference ?: $line->odoo_reference_snapshot;

                if ($search !== '') {
                    $hay = strtolower(($odooRef ?? '') . ' ' . $title . ' ' . ($line->product_detail ?? ''));
                    if (!str_contains($hay, strtolower($search))) {
                        continue;
                    }
                }

                if (!isset($grouped[$pid])) {
                    $grouped[$pid] = [
                        'group_by' => 'product',
                        'group_key' => $pid,
                        'product_id' => $product?->id,
                        'title' => $title,
                        'subtitle' => collect([$product?->category, $product?->gold_type])->filter()->implode(' · '),
                        'odoo_reference' => $odooRef,
                        'image_path' => $product?->image_path,
                        'line_count' => 0,
                        'order_ids' => [],
                        'total_qty' => 0,
                        'total_grams' => 0.0,
                        'quote_count' => 0,
                        'sort_weight' => 0.0,
                    ];
                }

                $grouped[$pid]['line_count']++;
                $grouped[$pid]['order_ids'][$line->order_id] = true;
                $grouped[$pid]['total_qty'] += $qty;
                $grouped[$pid]['total_grams'] = round($grouped[$pid]['total_grams'] + $grams, 3);
                $grouped[$pid]['quote_count'] += $quoteCount;
            }
        }

        $queue = collect($grouped)
            ->map(fn ($g) => [
                'group_by' => $g['group_by'],
                'group_key' => $g['group_key'],
                'product_id' => $g['product_id'] ?? null,
                'title' => $g['title'],
                'subtitle' => $g['subtitle'],
                'odoo_reference' => $g['odoo_reference'],
                'image_path' => $g['image_path'],
                'line_count' => $g['line_count'],
                'order_count' => count($g['order_ids']),
                'total_qty' => $g['total_qty'],
                'total_grams' => $g['total_grams'],
                'quote_count' => $g['quote_count'],
                'sort_weight' => $g['sort_weight'],
            ])
            ->when(
                $groupBy === 'gram',
                fn ($c) => $c->sortBy('sort_weight'),
                fn ($c) => $c->sortByDesc('total_grams')
            )
            ->values();

        return Inertia::render('Orders/ApprovalList', [
            'queue' => $queue,
            'groupBy' => $groupBy,
            'filterOptions' => $filterOptions,
            'filters' => [
                'search' => $search,
                'group_by' => $groupBy,
                'gold_type' => $goldType,
                'item_name' => $itemName,
                'branch_name' => $branchName,
            ],
        ]);
    }

    /**
     * Unified Group Approval Detail page (Supplier / Product / Gram).
     */
    public function showGroup(Request $request, string $groupBy, string $groupKey): Response
    {
        if (!in_array($groupBy, ['supplier', 'product', 'gram'], true)) {
            abort(404);
        }

        $query = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 3)->where('is_scheduled', false))
            ->with([
                'order.branch:id,name',
                'order.lines:id,order_id,line_status',
                'product:id,source_product_key,odoo_reference,product_name,item_name,length,image_path,category,gold_type',
                'approvedOrder.supplierProduct.supplier:id,name',
                'requestedOrders.supplierProduct.supplier:id,name',
            ])
            ->orderBy('order_id')
            ->orderBy('id');

        $preferredSupplierId = null;
        $groupMeta = [
            'group_by' => $groupBy,
            'group_key' => $groupKey,
            'title' => $groupKey,
            'subtitle' => '',
            'odoo_reference' => null,
            'image_path' => null,
        ];

        if ($groupBy === 'supplier') {
            if ($groupKey === 'unassigned') {
                $query->whereDoesntHave('requestedOrders.supplierProduct')
                    ->whereDoesntHave('approvedOrder.supplierProduct');
                $groupMeta['title'] = 'Unassigned Supplier';
                $groupMeta['subtitle'] = 'Lines with no supplier quote attached yet';
            } else {
                $supplier = Supplier::findOrFail((int) $groupKey);
                $preferredSupplierId = (int) $supplier->id;
                $query->where(function ($sub) use ($preferredSupplierId) {
                    $sub->whereHas('requestedOrders.supplierProduct', fn ($q) => $q->where('supplier_id', $preferredSupplierId))
                        ->orWhereHas('approvedOrder.supplierProduct', fn ($q) => $q->where('supplier_id', $preferredSupplierId));
                });
                $groupMeta['title'] = $supplier->name;
                $groupMeta['subtitle'] = 'Supplier Approval Queue';
            }
        } elseif ($groupBy === 'gram') {
            $parts = explode('-', $groupKey, 2);
            $minW = (float) ($parts[0] ?? 0);
            $maxW = (float) ($parts[1] ?? $minW);
            $query->where('weight_min', $minW)->where('weight_max', $maxW);
            $minStr = rtrim(rtrim(number_format($minW, 3, '.', ''), '0'), '.');
            $maxStr = rtrim(rtrim(number_format($maxW, 3, '.', ''), '0'), '.');
            $groupMeta['title'] = $minStr === $maxStr ? "{$minStr} g" : "{$minStr} – {$maxStr} g";
            $groupMeta['subtitle'] = 'Weight Range Approval Queue';
        } else {
            if ($groupKey === 'unlinked') {
                $query->whereNull('product_id');
                $groupMeta['title'] = 'Unlinked Product';
                $groupMeta['subtitle'] = 'Legacy lines without product_id';
            } else {
                $product = Product::findOrFail((int) $groupKey);
                return $this->showProduct($request, $product);
            }
        }

        $lines = $query->get();

        return $this->renderApprovalDetail($request, $lines, $groupMeta, '/order/approvals/apply', $preferredSupplierId);
    }

    /**
     * Product Approval Detail page:
     * Lists all Requested (Status 3) order lines for this product so the approver can
     * select a supplier & approved qty per line and apply (Requested -> Approved).
     */
    public function showProduct(Request $request, Product $product): Response
    {
        $lines = OrderLine::query()
            ->where('product_id', $product->id)
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 3)->where('is_scheduled', false))
            ->with([
                'order.branch:id,name',
                'order.lines:id,order_id,line_status',
                'product:id,source_product_key,odoo_reference,product_name,item_name,length,image_path,category,gold_type',
                'approvedOrder.supplierProduct.supplier:id,name',
                'requestedOrders.supplierProduct.supplier:id,name',
            ])
            ->orderBy('order_id')
            ->orderBy('id')
            ->get();

        $groupMeta = [
            'group_by' => 'product',
            'group_key' => (string) $product->id,
            'title' => $product->product_name,
            'subtitle' => collect([$product->category, $product->gold_type])->filter()->implode(' · '),
            'odoo_reference' => $product->odoo_reference,
            'image_path' => $product->image_path,
        ];

        return $this->renderApprovalDetail(
            $request,
            $lines,
            $groupMeta,
            "/order/approvals/product/{$product->id}/apply",
            null,
            $product->only(['id', 'odoo_reference', 'product_name', 'image_path', 'category', 'gold_type'])
        );
    }

    protected function renderApprovalDetail(
        Request $request,
        $lines,
        array $groupMeta,
        string $applyUrl,
        ?int $preferredSupplierId = null,
        ?array $productPayload = null
    ): Response {
        $formattedLines = $lines->map(function (OrderLine $line) use ($preferredSupplierId) {
            $order = $line->order;
            $totalOrderLines = $order?->lines?->count() ?? 1;
            $approvedOrderLines = $order?->lines
                ?->filter(fn ($l) => in_array($l->line_status, ['approved', 'ordered', 'arrived', 'closed'], true))
                ->count() ?? 0;

            $requestedQuotes = $line->requestedOrders
                ->filter(fn ($ro) => $ro->supplierProduct !== null)
                ->map(fn ($ro) => [
                    'supplier_product_id' => $ro->supplierProduct->id,
                    'supplier_id' => $ro->supplierProduct->supplier_id,
                    'supplier_name' => $ro->supplierProduct->supplier?->name ?? 'Supplier',
                    'detail' => $ro->supplierProduct->detail,
                    'weight' => $ro->supplierProduct->weight,
                    'youktwat' => $ro->supplierProduct->youktwat ?? 0,
                    'laukkha' => $ro->supplierProduct->laukkha ?? 0,
                    'lead_time_days' => $ro->supplierProduct->lead_time_days,
                ])
                ->values();

            if (
                $line->approvedOrder?->supplierProduct &&
                !$requestedQuotes->contains('supplier_product_id', $line->approvedOrder->supplier_product_id)
            ) {
                $sp = $line->approvedOrder->supplierProduct;
                $requestedQuotes->push([
                    'supplier_product_id' => $sp->id,
                    'supplier_id' => $sp->supplier_id,
                    'supplier_name' => $sp->supplier?->name ?? 'Supplier',
                    'detail' => $sp->detail,
                    'weight' => $sp->weight,
                    'youktwat' => $sp->youktwat ?? 0,
                    'laukkha' => $sp->laukkha ?? 0,
                    'lead_time_days' => $sp->lead_time_days,
                ]);
            }

            $preselectedSpId = $line->approvedOrder?->supplier_product_id;
            if (!$preselectedSpId && $preferredSupplierId !== null) {
                $matched = $requestedQuotes->first(fn ($q) => (int) ($q['supplier_id'] ?? 0) === $preferredSupplierId);
                if ($matched) {
                    $preselectedSpId = $matched['supplier_product_id'];
                }
            }

            return [
                'id' => $line->id,
                'order_id' => $line->order_id,
                'order_number' => $order?->order_number ?: "Order #{$line->order_id}",
                'order_status_id' => (int) ($order?->status_id ?? 3),
                'order_quality_id' => $order?->quality_id,
                'order_design_id' => $order?->design_id,
                'branch_name' => $order?->branch?->name ?? '-',
                'order_lines_approved' => $approvedOrderLines,
                'order_lines_total' => $totalOrderLines,
                'product_id' => $line->product_id,
                'product' => $line->product ? [
                    'id' => $line->product->id,
                    'odoo_reference' => $line->product->odoo_reference,
                    'product_name' => $line->product->product_name,
                    'item_name' => $line->product->item_name,
                    'length' => $line->product->length,
                    'image_path' => $line->product->image_path,
                    'gold_type' => $line->product->gold_type,
                    'category' => $line->product->category,
                ] : null,
                'item_name' => $line->product?->item_name,
                'length' => $line->product?->length,
                'gold_type' => $line->product?->gold_type,
                'category' => $line->product?->category,
                'image_path' => $line->product?->image_path,
                'note' => $line->note,
                'product_name_snapshot' => $line->product_name_snapshot,
                'line_status' => $line->line_status,
                'can_reassign_product' => (
                    $line->product_id === null
                    || $line->product?->source_product_key === 'LEGACY-UNMAPPED'
                    || $line->product?->odoo_reference === 'LEGACY'
                    || empty($line->odoo_reference_snapshot)
                ),
                'odoo_reference' => $line->product?->odoo_reference ?: $line->odoo_reference_snapshot,
                'product_name' => $line->product?->product_name ?: ($line->product_name_snapshot ?: 'Product'),
                'product_detail' => $line->product_detail,
                'counter_stock' => (int) ($line->counter_stock ?? 0),
                'sell_rate' => (float) ($line->sell_rate ?? 0),
                'weight_min' => (float) $line->weight_min,
                'weight_max' => (float) $line->weight_max,
                'size_min' => $line->size_min,
                'size_max' => $line->size_max,
                'requested_qty' => (int) ($line->requested_qty ?? $line->qty ?? 0),
                'confirmed_qty' => (int) ($line->confirmed_qty ?? $line->requested_qty ?? $line->qty ?? 0),
                'preselected_supplier_product_id' => $preselectedSpId,
                'supplier_options' => $requestedQuotes->values(),
                'requested_orders' => $line->requestedOrders->values()->all(),
                'approved_order' => $line->approvedOrder,
            ];
        })->values();

        $productIds = $lines->pluck('product_id')->filter()->unique()->values()->all();
        $supplierProducts = SupplierProduct::query()
            ->where(fn ($q) => $q->whereNull('is_reject')->orWhere('is_reject', false))
            ->when(!empty($productIds), function ($q) use ($productIds) {
                $q->where(function ($sub) use ($productIds) {
                    $sub->whereIn('product_id', $productIds)->orWhereNull('product_id');
                });
            })
            ->with(['supplier:id,name', 'product:id,odoo_reference,product_name'])
            ->latest()
            ->limit(250)
            ->get();

        $suppliers = Supplier::orderBy('name')->get(['id', 'name']);
        $qualities = Quality::orderBy('name')->get(['id', 'name']);
        $designs = Design::orderBy('name')->get(['id', 'name']);

        $users = User::query()
            ->with(['department:id,name', 'officePosition:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'office_position_id'])
            ->map(fn (User $u) => [
                'id' => $u->id,
                'name' => $u->name,
                'email' => $u->email,
                'department_name' => $u->department?->name,
                'position_name' => $u->officePosition?->name,
            ])
            ->values();

        $todoCtx = $this->todoModuleContext->resolveByTodoId(
            $request->query('todo_id') ? (int) $request->query('todo_id') : null,
            $request->user()
        );

        return Inertia::render('Orders/ApprovalProductDetail', [
            'product' => $productPayload ?? [
                'id' => null,
                'odoo_reference' => $groupMeta['odoo_reference'],
                'product_name' => $groupMeta['title'],
                'image_path' => $groupMeta['image_path'],
            ],
            'groupMeta' => $groupMeta,
            'applyUrl' => $applyUrl,
            'lines' => $formattedLines,
            'activeTodo' => $todoCtx['activeTodo'],
            'activeTodoTask' => $todoCtx['activeTodoTask'],
            'users' => $users,
            'todoStatuses' => TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']),
            'suppliers' => $suppliers,
            'qualities' => $qualities,
            'designs' => $designs,
            'supplierProducts' => $supplierProducts,
            'products' => Product::pickupList(250),
            'productFilterOptions' => Product::filterOptions(),
        ]);
    }

    /**
     * Apply Approval for selected lines of a Product.
     */
    public function applyApproval(Request $request, Product $product): JsonResponse
    {
        return $this->processApproval($request, (int) $product->id, $product->product_name);
    }

    /**
     * Apply Approval for selected lines from any Approval Group (Supplier / Product / Gram).
     */
    public function applyGroupApproval(Request $request): JsonResponse
    {
        return $this->processApproval($request, null, 'selected group');
    }

    protected function processApproval(Request $request, ?int $productId, string $contextLabel): JsonResponse
    {
        $validated = $request->validate([
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.order_line_id' => ['required', 'integer', 'exists:order_lines,id'],
            'lines.*.supplier_product_id' => ['required', 'integer', 'exists:supplier_products,id'],
            'lines.*.approved_qty' => ['required', 'integer', 'min:1'],
            'approve_note' => ['nullable', 'string', 'max:2000'],
        ]);

        $user = $request->user();
        $approveNote = trim((string) ($validated['approve_note'] ?? ''));
        $today = Carbon::today()->toDateString();

        $lineInputs = collect($validated['lines'])->keyBy('order_line_id');
        $lineIds = $lineInputs->keys()->map(fn ($id) => (int) $id)->all();

        $lines = OrderLine::query()
            ->when($productId !== null, fn ($q) => $q->where('product_id', $productId))
            ->whereIn('id', $lineIds)
            ->whereHas('order', fn ($q) => $q->where('status_id', 3))
            ->with(['order.todoReferences.todo.status'])
            ->get();

        if ($lines->isEmpty()) {
            return response()->json([
                'message' => 'No eligible Requested order lines found.',
            ], 422);
        }

        // If any target order has NO open Todo, enforce the user's own `order.approve` permission.
        $canApprovePerm = (bool) ($user && $user->can('order.approve'));
        foreach ($lines->pluck('order')->filter()->unique('id') as $targetOrder) {
            $hasOpenTodo = $targetOrder->todoReferences
                ->pluck('todo')
                ->contains(fn ($t) => $t && !$t->isClosed());
            if (!$hasOpenTodo && !$canApprovePerm) {
                abort(403, "Permission 'order.approve' is required to approve orders without an assigned Todo.");
            }
        }

        $result = DB::transaction(function () use ($lines, $lineInputs, $user, $approveNote, $today) {
            $affectedOrderIds = [];

            foreach ($lines as $line) {
                $input = $lineInputs->get($line->id);
                $sp = SupplierProduct::findOrFail((int) $input['supplier_product_id']);
                $approvedQty = (int) $input['approved_qty'];
                $oldQty = (int) ($line->approved_qty ?? $line->confirmed_qty ?? $line->requested_qty ?? $line->qty ?? 0);

                $effectiveApproveNote = $approveNote !== '' ? $approveNote : (string) ($line->approvedOrder?->approve_note ?? '');

                // Save locked price snapshot on ApprovedOrder (including product_id)
                $approvedOrder = ApprovedOrder::updateOrCreate(
                    [
                        'order_id' => $line->order_id,
                        'order_line_id' => $line->id,
                    ],
                    [
                        'product_id' => $line->product_id ?? $sp->product_id,
                        'supplier_product_id' => $sp->id,
                        'to_order_date' => $line->approvedOrder?->to_order_date ?: $today,
                        'expected_arrival_date' => null, // starts when Ordered (Status 5)
                        'approve_note' => $effectiveApproveNote,
                        'youktwat' => $sp->youktwat ?? 0,
                        'youktwat_in_kpy' => $sp->youktwat_in_kpy ?? '',
                        'laukkha' => $sp->laukkha ?? 0,
                    ]
                );

                // Record permanent product-supplier order price history trace
                ProductSupplierOrderHistory::recordForApproval(
                    $line,
                    $sp,
                    $approvedOrder,
                    $user,
                    $approvedQty,
                    $effectiveApproveNote
                );

                $line->approved_qty = $approvedQty;
                $line->line_status = 'approved';
                $line->syncEffectiveQty();
                $line->save();

                if ($approvedQty !== $oldQty) {
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'approved',
                        'old_qty' => $oldQty,
                        'new_qty' => $approvedQty,
                        'diff_qty' => $approvedQty - $oldQty,
                        'changed_by_user_id' => $user?->id,
                        'approved_by_user_id' => $user?->id,
                        'remark' => $approveNote !== '' ? $approveNote : 'Approved by product queue',
                    ]);
                }

                $affectedOrderIds[$line->order_id] = true;
            }

            // Rollup per affected Branch PO
            $readyTodos = [];
            $autoTransitionedOrderIds = [];
            $partiallyApprovedOrderIds = [];

            foreach (array_keys($affectedOrderIds) as $orderId) {
                $order = Order::with(['lines.approvedOrder'])->find($orderId);
                if (!$order) {
                    continue;
                }

                // Keep order header total qty synced
                $order->update(['qty' => (int) $order->lines->sum('qty')]);

                $allApproved = $order->lines->every(
                    fn (OrderLine $l) => in_array($l->line_status, ['approved', 'ordered', 'arrived', 'closed', 'canceled'], true)
                );

                if (!$allApproved) {
                    $partiallyApprovedOrderIds[] = $order->id;
                    continue;
                }

                // All lines of this PO are now approved!
                $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
                if ($todoCtx['activeTodo'] && !$todoCtx['activeTodo']['is_closed'] && ($todoCtx['activeTodo']['is_resolver'] || $todoCtx['activeTodo']['can_approve'])) {
                    $readyTodos[] = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $todoCtx['activeTodo'],
                        'activeTodoTask' => $todoCtx['activeTodoTask'],
                    ];
                } else {
                    $order->update([
                        'status_id' => 4,
                        'validator_remark' => $approveNote !== '' ? $approveNote : $order->validator_remark,
                        'validated_by_user_id' => $user?->id,
                        'validated_at' => now(),
                    ]);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 4,
                        'content' => 'All lines approved with supplier assignment.',
                        'validator_remark' => $approveNote !== '' ? $approveNote : null,
                    ]);
                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        ['from_status_id' => 3, 'to_status_id' => 4, 'status_id' => 4],
                        $user
                    );
                    $autoTransitionedOrderIds[] = $order->id;
                }
            }

            return [
                'approved_line_count' => $lines->count(),
                'ready_todos' => $readyTodos,
                'auto_transitioned_order_ids' => $autoTransitionedOrderIds,
                'partially_approved_order_ids' => $partiallyApprovedOrderIds,
            ];
        });

        return response()->json([
            'message' => "Approved {$result['approved_line_count']} order line(s) for {$contextLabel}.",
            'ready_todos' => $result['ready_todos'],
            'auto_transitioned_order_ids' => $result['auto_transitioned_order_ids'],
            'partially_approved_order_ids' => $result['partially_approved_order_ids'],
        ]);
    }
}
