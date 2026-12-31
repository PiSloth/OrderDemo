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
use App\Services\Order\MonthlyOrderSaleBalanceService;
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
        protected MonthlyOrderSaleBalanceService $balanceService,
    ) {}

    /**
     * Constrain an OrderLine query to lines ready for AGM approval:
     * - Fully requested orders (Status #3): active lines not yet approved/ordered/arrived/closed/canceled
     * - Partially requested orders (Status #2): lines individually marked line_status = 'requested'
     */
    protected function applyReadyForApprovalScope($query)
    {
        return $query->where(function ($q) {
            $q->where(function ($sub) {
                $sub->where(fn ($ls) => $ls->whereNull('line_status')->orWhereNotIn('line_status', ['approved', 'ordered', 'arrived', 'closed', 'canceled']))
                    ->whereHas('order', fn ($oq) => $oq->where('status_id', 3)->where('is_scheduled', false));
            })->orWhere(function ($sub) {
                $sub->where('line_status', 'requested')
                    ->whereHas('order', fn ($oq) => $oq->where('status_id', 2)->where('is_scheduled', false));
            });
        });
    }

    /**
     * Approvals Queue (Status 3 -> Status 4):
     * Shows all pending Requested order lines directly in a detail table with Approve buttons,
     * filterable by Gold Type, Item Name, Branch Name, and Search, and optionally grouped inline
     * by Gold Type, Product, or Gram (no separate detail page, no Supplier grouping).
     */
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));
        $goldType = trim((string) $request->query('gold_type', ''));
        $itemName = trim((string) $request->query('item_name', ''));
        $branchName = trim((string) $request->query('branch_name', ''));
        $groupBy = (string) $request->query('group_by', 'none');
        if (!in_array($groupBy, ['none', 'gold_type', 'product', 'gram'], true)) {
            $groupBy = 'none';
        }

        $requestedLines = $this->applyReadyForApprovalScope(OrderLine::query())
            ->with([
                'order:id,order_number,branch_id,status_id,quality_id,design_id',
                'order.branch:id,name',
                'order.lines:id,order_id,line_status',
                'product:id,source_product_key,odoo_reference,product_name,item_name,length,image_path,category,gold_type',
                'requestedOrders.supplierProduct.supplier:id,name',
                'approvedOrder.supplierProduct.supplier:id,name',
            ])
            ->orderBy('order_id')
            ->orderBy('id')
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

        $filteredLines = $requestedLines->filter(function (OrderLine $line) use ($goldType, $itemName, $branchName, $search) {
            if ($goldType !== '' && (string) ($line->product?->gold_type ?? '') !== $goldType) {
                return false;
            }
            if ($itemName !== '' && (string) ($line->product?->item_name ?? '') !== $itemName) {
                return false;
            }
            if ($branchName !== '' && (string) ($line->order?->branch?->name ?? '') !== $branchName) {
                return false;
            }
            if ($search !== '') {
                $hay = implode(' ', array_filter([
                    $line->order?->order_number,
                    $line->order?->branch?->name,
                    $line->product?->odoo_reference,
                    $line->odoo_reference_snapshot,
                    $line->product?->product_name,
                    $line->product_name_snapshot,
                    $line->product?->gold_type,
                    $line->product?->item_name,
                    $line->product_detail,
                    $line->approvedOrder?->supplierProduct?->supplier?->name,
                ]));
                if (stripos($hay, $search) === false) {
                    return false;
                }
            }
            return true;
        });

        $formattedLines = $filteredLines->map(function (OrderLine $line) {
            $order = $line->order;
            $activeOrderLines = ($order?->lines ?? collect())->filter(fn ($l) => $l->line_status !== 'canceled');
            $totalOrderLines = $activeOrderLines->count() ?: 1;
            $approvedOrderLines = $activeOrderLines
                ->filter(fn ($l) => in_array($l->line_status, ['approved', 'ordered', 'arrived', 'closed'], true))
                ->count();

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
                'odoo_reference_snapshot' => $line->odoo_reference_snapshot,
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

        $productIds = $filteredLines->pluck('product_id')->filter()->unique()->values()->all();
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

        return Inertia::render('Orders/ApprovalList', [
            'lines' => $formattedLines,
            'hero' => $this->balanceService->buildMonthlyHeroStats(),
            'supplierGramStats' => $this->balanceService->buildSupplierMeeLinStats(),
            'groupBy' => $groupBy,
            'filterOptions' => $filterOptions,
            'filters' => [
                'search' => $search,
                'group_by' => $groupBy,
                'gold_type' => $goldType,
                'item_name' => $itemName,
                'branch_name' => $branchName,
            ],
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
     * Apply Approval for selected lines from the Approvals page.
     */
    public function applyGroupApproval(Request $request): JsonResponse
    {
        return $this->processApproval($request, null, 'approvals');
    }

    /**
     * Bulk assign a chosen Supplier to multiple Requested (Status 3) order lines at once.
     * Reuses an existing SupplierProduct for (supplier_id, product_id) when available,
     * or creates one using the line's product detail/weight, attaches RequestedOrder,
     * and sets ApprovedOrder so all selected lines are immediately ready for one-click approval.
     */
    public function bulkAssignSupplier(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'order_line_ids' => ['required', 'array', 'min:1'],
            'order_line_ids.*' => ['integer', 'exists:order_lines,id'],
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'to_order_date' => ['nullable', 'date'],
            'approve_note' => ['nullable', 'string', 'max:2000'],
            'detail' => ['nullable', 'string', 'max:255'],
            'youktwat' => ['nullable', 'numeric', 'min:0'],
            'youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'laukkha' => ['nullable', 'numeric', 'min:0'],
            'lead_time_days' => ['nullable', 'integer', 'min:1', 'max:365'],
            'product_remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $supplier = Supplier::findOrFail((int) $validated['supplier_id']);
        $lineIds = array_values(array_unique(array_map('intval', $validated['order_line_ids'])));

        $lines = $this->applyReadyForApprovalScope(OrderLine::query()->whereIn('id', $lineIds))
            ->with(['product', 'order', 'approvedOrder'])
            ->get();

        if ($lines->isEmpty()) {
            return response()->json([
                'message' => 'No eligible Requested order lines found.',
            ], 422);
        }

        $defaultQualityId = Quality::first()?->id;
        $defaultDesignId = Design::first()?->id;
        $today = Carbon::today()->toDateString();
        $toOrderDate = !empty($validated['to_order_date']) ? (string) $validated['to_order_date'] : $today;
        $approveNote = array_key_exists('approve_note', $validated) ? (string) ($validated['approve_note'] ?? '') : null;
        $overrideDetail = isset($validated['detail']) && trim((string) $validated['detail']) !== '' ? trim((string) $validated['detail']) : null;
        $hasYouktwat = array_key_exists('youktwat', $validated) && $validated['youktwat'] !== null;
        $hasLaukkha = array_key_exists('laukkha', $validated) && $validated['laukkha'] !== null;
        $leadDays = !empty($validated['lead_time_days']) ? (int) $validated['lead_time_days'] : 14;
        $overrideRemark = isset($validated['product_remark']) ? trim((string) $validated['product_remark']) : '';
        $assignedMap = [];

        DB::transaction(function () use (
            $lines,
            $supplier,
            $defaultQualityId,
            $defaultDesignId,
            $toOrderDate,
            $approveNote,
            $overrideDetail,
            $hasYouktwat,
            $hasLaukkha,
            $validated,
            $leadDays,
            $overrideRemark,
            &$assignedMap
        ) {
            foreach ($lines as $line) {
                // Find an existing active SupplierProduct for this supplier & product
                $sp = SupplierProduct::query()
                    ->where('supplier_id', $supplier->id)
                    ->when(
                        $line->product_id !== null,
                        fn ($q) => $q->where('product_id', $line->product_id),
                        fn ($q) => $q->whereNull('product_id')
                    )
                    ->where(fn ($q) => $q->whereNull('is_reject')->orWhere('is_reject', false))
                    ->latest('id')
                    ->first();

                if (!$sp) {
                    $estDate = Carbon::today()->addDays($leadDays)->toDateString();
                    $avgWeight = (((float) $line->weight_min) + ((float) $line->weight_max)) / 2;
                    $sp = SupplierProduct::create([
                        'supplier_id' => $supplier->id,
                        'product_id' => $line->product_id,
                        'quality_id' => $line->order?->quality_id ?? $defaultQualityId,
                        'design_id' => $line->order?->design_id ?? $defaultDesignId,
                        'detail' => $overrideDetail ?: ($line->product_detail ?: ($line->product?->product_name ?: ($line->product_name_snapshot ?: 'Standard'))),
                        'color' => '',
                        'weight' => round($avgWeight, 2),
                        'weight_in_kpy' => '',
                        'youktwat' => $hasYouktwat ? (float) $validated['youktwat'] : 0,
                        'youktwat_in_kpy' => (string) ($validated['youktwat_in_kpy'] ?? ''),
                        'laukkha' => $hasLaukkha ? (float) $validated['laukkha'] : 0,
                        'lead_time_days' => $leadDays,
                        'min_ar_date' => $estDate,
                        'max_ar_date' => $estDate,
                        'product_remark' => $overrideRemark,
                        'remark' => $overrideRemark,
                    ]);
                }

                \App\Models\RequestedOrder::firstOrCreate([
                    'order_id' => $line->order_id,
                    'order_line_id' => $line->id,
                    'supplier_product_id' => $sp->id,
                ]);

                ApprovedOrder::updateOrCreate(
                    [
                        'order_id' => $line->order_id,
                        'order_line_id' => $line->id,
                    ],
                    [
                        'product_id' => $line->product_id ?? $sp->product_id,
                        'supplier_product_id' => $sp->id,
                        'to_order_date' => $toOrderDate,
                        'expected_arrival_date' => null,
                        'approve_note' => $approveNote !== null ? $approveNote : ($line->approvedOrder?->approve_note ?? ''),
                        'youktwat' => $hasYouktwat ? (float) $validated['youktwat'] : ($sp->youktwat ?? 0),
                        'youktwat_in_kpy' => !empty($validated['youktwat_in_kpy']) ? (string) $validated['youktwat_in_kpy'] : ($sp->youktwat_in_kpy ?? ''),
                        'laukkha' => $hasLaukkha ? (float) $validated['laukkha'] : ($sp->laukkha ?? 0),
                    ]
                );

                $assignedMap[$line->id] = $sp->id;
            }
        });

        return response()->json([
            'message' => "Updated {$lines->count()} line(s) with supplier {$supplier->name}.",
            'assigned_map' => $assignedMap,
        ]);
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

        $lines = $this->applyReadyForApprovalScope(
            OrderLine::query()
                ->when($productId !== null, fn ($q) => $q->where('product_id', $productId))
                ->whereIn('id', $lineIds)
        )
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
                    $oldStatusId = (int) $order->status_id;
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
                        ['from_status_id' => $oldStatusId, 'to_status_id' => 4, 'status_id' => 4],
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
