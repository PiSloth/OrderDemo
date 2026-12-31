<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\ApprovedOrder;
use App\Models\Design;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\ProductMovement;
use App\Models\Quality;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\SupplierPurchaseOrder;
use App\Models\TodoCreationRule;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Order\ProductMovementService;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class PurchaseOrderController extends Controller
{
    public function __construct(
        protected TodoModuleContextService $todoModuleContext,
        protected TodoRuleEngineService $ruleEngine,
        protected ProductMovementService $movementService,
    ) {}

    /**
     * Constrain an OrderLine query to lines that are approved and ready to be ordered to a supplier:
     * - Fully approved orders (Status #4): any active unordered line
     * - Partially approved orders (Status #3): lines individually marked line_status = 'approved'
     */
    protected function applyReadyToOrderScope($query)
    {
        return $query
            ->whereNull('supplier_purchase_order_id')
            ->where(function ($q) {
                $q->where(function ($sub) {
                    $sub->whereHas('order', fn ($oq) => $oq->where('status_id', 4)->where('is_scheduled', false))
                        ->where(fn ($ls) => $ls->whereNull('line_status')->orWhereNotIn('line_status', ['pending_approval', 'ordered', 'arrived', 'closed', 'canceled']));
                })->orWhere(function ($sub) {
                    $sub->where('line_status', 'approved')
                        ->whereHas('order', fn ($oq) => $oq->whereIn('status_id', [2, 3])->where('is_scheduled', false));
                });
            });
    }

    /**
     * Purchase List page:
     * - Tab 1: Pending Supplier Attachment (Status #2 Confirmed lines)
     * - Tab 2: Pending by Supplier (Approved lines ready to order, including single approved lines from partially approved POs)
     * Note: Issued Supplier POs tab has moved to the Order Arrivals page.
     */
    public function index(Request $request): Response|RedirectResponse
    {
        if ($request->query('tab') === 'issued') {
            $redirectParams = ['tab' => 'issued'];
            if ($request->filled('search')) {
                $redirectParams['search'] = $request->query('search');
            }
            if ($request->filled('todo_id')) {
                $redirectParams['todo_id'] = $request->query('todo_id');
            }
            return redirect()->route('orders.arrivals.index', $redirectParams);
        }

        $search = trim((string) $request->query('search', ''));

        // All Approved order lines (Status #4 POs or individually approved lines on Status #3 POs) ready to order
        $approvedLines = $this->applyReadyToOrderScope(OrderLine::query())
            ->whereHas('approvedOrder.supplierProduct.supplier')
            ->with([
                'order:id,order_number,branch_id,status_id',
                'approvedOrder.supplierProduct.supplier:id,name',
            ])
            ->get();

        $grouped = [];
        foreach ($approvedLines as $line) {
            $supplier = $line->approvedOrder?->supplierProduct?->supplier;
            if (!$supplier) {
                continue;
            }
            if ($search !== '' && stripos($supplier->name, $search) === false) {
                continue;
            }

            $sid = (int) $supplier->id;
            if (!isset($grouped[$sid])) {
                $grouped[$sid] = [
                    'supplier_id' => $sid,
                    'supplier_name' => $supplier->name,
                    'line_count' => 0,
                    'order_ids' => [],
                    'total_qty' => 0,
                    'total_grams' => 0.0,
                ];
            }

            $qty = $line->effectiveQty();
            $grams = $line->estimatedGrams();

            $grouped[$sid]['line_count']++;
            $grouped[$sid]['order_ids'][$line->order_id] = true;
            $grouped[$sid]['total_qty'] += $qty;
            $grouped[$sid]['total_grams'] = round($grouped[$sid]['total_grams'] + $grams, 3);
        }

        $supplierQueue = collect($grouped)
            ->map(fn ($g) => [
                'supplier_id' => $g['supplier_id'],
                'supplier_name' => $g['supplier_name'],
                'line_count' => $g['line_count'],
                'order_count' => count($g['order_ids']),
                'total_qty' => $g['total_qty'],
                'total_grams' => $g['total_grams'],
            ])
            ->sortByDesc('total_grams')
            ->values();

        $orderedAgg = SupplierPurchaseOrder::query()
            ->selectRaw('COUNT(*) as spo_count, COALESCE(SUM(total_qty), 0) as total_qty, COALESCE(SUM(total_grams), 0) as total_grams')
            ->first();
        $orderedTotalGrams = round((float) ($orderedAgg->total_grams ?? 0), 3);
        $orderedTotalQty = (int) ($orderedAgg->total_qty ?? 0);
        $orderedSpoCount = (int) ($orderedAgg->spo_count ?? 0);

        // Tab: Pending Supplier Attachment (status_id = 2, Confirmed orders waiting for supplier quotes)
        $user = $request->user();
        $status2Lines = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['requested', 'approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 2)->where('is_scheduled', false))
            ->with([
                'order:id,order_number,branch_id,status_id,quality_id,design_id,is_scheduled,created_at',
                'order.branch:id,name',
                'order.lines:id,order_id,line_status',
                'order.lines.requestedOrders:id,order_line_id',
                'order.lines.approvedOrder:id,order_line_id',
                'order.todoReferences.todo.status',
                'product:id,odoo_reference,product_name,item_name,gold_type,category,length,image_path',
                'requestedOrders.supplierProduct.supplier:id,name',
                'approvedOrder.supplierProduct.supplier:id,name',
            ])
            ->orderByDesc('order_id')
            ->orderBy('id')
            ->get();

        $canRequestPerm = (bool) ($user && $user->can('order.request'));
        $canCancelLinePerm = (bool) ($user && ($user->can('order.cancel') || $user->can('order.request') || $user->can('order.confirm')));
        $todoCtxCache = [];

        $pendingAttachmentLines = $status2Lines->map(function (OrderLine $line) use ($user, $canRequestPerm, $canCancelLinePerm, &$todoCtxCache) {
            $order = $line->order;
            $orderId = (int) $line->order_id;
            $orderLines = ($order?->lines ?? collect())->filter(
                fn (OrderLine $l) => !in_array($l->line_status, ['canceled', 'closed'], true)
            );
            $totalLines = $orderLines->count();
            $mappedLines = $orderLines->filter(
                fn (OrderLine $l) => $l->approvedOrder !== null || $l->requestedOrders->isNotEmpty()
            )->count();
            $requestedLines = $orderLines->filter(
                fn (OrderLine $l) => in_array($l->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed'], true)
            )->count();
            $lineHasSupplier = $line->approvedOrder !== null || $line->requestedOrders->isNotEmpty();
            $isPartialRequest = $requestedLines > 0 && $requestedLines < $totalLines;

            $hasOpenTodo = $order?->todoReferences
                ?->pluck('todo')
                ?->contains(fn ($t) => $t && !$t->isClosed()) ?? false;

            $canActViaTodo = false;
            if ($hasOpenTodo && $order) {
                if (!array_key_exists($orderId, $todoCtxCache)) {
                    $todoCtxCache[$orderId] = $this->todoModuleContext->resolveForModel($order, $user);
                }
                $activeTodo = $todoCtxCache[$orderId]['activeTodo'] ?? null;
                $canActViaTodo = (bool) (
                    $activeTodo
                    && empty($activeTodo['is_closed'])
                    && (!empty($activeTodo['is_resolver']) || !empty($activeTodo['can_approve']))
                );
            }

            $canMapSupplier = (bool) ($canRequestPerm || $canActViaTodo);
            $canRequest = $hasOpenTodo ? $canActViaTodo : $canRequestPerm;

            return [
                'id' => $line->id,
                'order_id' => $orderId,
                'order_number' => $order?->order_number ?: "Order #{$orderId}",
                'order_status_id' => (int) ($order?->status_id ?? 2),
                'order_quality_id' => $order?->quality_id,
                'order_design_id' => $order?->design_id,
                'order_created_at' => $order?->created_at?->format('Y-m-d'),
                'branch_name' => $order?->branch?->name ?? '-',
                'product_id' => $line->product_id,
                'product' => $line->product ? [
                    'id' => $line->product->id,
                    'odoo_reference' => $line->product->odoo_reference,
                    'product_name' => $line->product->product_name,
                    'item_name' => $line->product->item_name,
                    'gold_type' => $line->product->gold_type,
                    'category' => $line->product->category,
                    'length' => $line->product->length,
                    'image_path' => $line->product->image_path,
                ] : null,
                'odoo_reference_snapshot' => $line->odoo_reference_snapshot,
                'product_name_snapshot' => $line->product_name_snapshot,
                'odoo_reference' => $line->odoo_reference_snapshot ?? $line->product?->odoo_reference,
                'product_name' => $line->product_name_snapshot ?? $line->product?->product_name ?? 'Product',
                'item_name' => $line->product?->item_name,
                'gold_type' => $line->product?->gold_type,
                'category' => $line->product?->category,
                'length' => $line->product?->length,
                'image_path' => $line->product?->image_path,
                'product_detail' => $line->product_detail,
                'weight_min' => $line->weight_min !== null ? (float) $line->weight_min : null,
                'weight_max' => $line->weight_max !== null ? (float) $line->weight_max : null,
                'size_min' => $line->size_min,
                'size_max' => $line->size_max,
                'note' => $line->note,
                'counter_stock' => (int) ($line->counter_stock ?? 0),
                'sell_rate' => (float) ($line->sell_rate ?? 0),
                'requested_qty' => (int) ($line->requested_qty ?? $line->qty ?? 0),
                'confirmed_qty' => (int) ($line->confirmed_qty ?? $line->requested_qty ?? $line->qty ?? 0),
                'line_status' => $line->line_status,
                'requested_orders' => $line->requestedOrders->values()->all(),
                'approved_order' => $line->approvedOrder,
                'order_total_lines' => $totalLines,
                'order_mapped_lines' => $mappedLines,
                'order_all_lines_mapped' => $totalLines > 0 && $mappedLines === $totalLines,
                'line_has_supplier' => $lineHasSupplier,
                'order_requested_lines' => $requestedLines,
                'is_partial_request' => $isPartialRequest,
                'has_open_todo' => $hasOpenTodo,
                'can_map_supplier' => $canMapSupplier,
                'can_request' => $canRequest,
                'can_cancel_line' => $canCancelLinePerm,
            ];
        })->values();

        $attachmentProductIds = $status2Lines->pluck('product_id')->filter()->unique()->values()->all();
        $supplierProducts = SupplierProduct::query()
            ->where(fn ($q) => $q->whereNull('is_reject')->orWhere('is_reject', false))
            ->when(!empty($attachmentProductIds), function ($q) use ($attachmentProductIds) {
                $q->where(function ($sub) use ($attachmentProductIds) {
                    $sub->whereIn('product_id', $attachmentProductIds)->orWhereNull('product_id');
                });
            })
            ->with(['supplier:id,name', 'product:id,odoo_reference,product_name'])
            ->latest()
            ->limit(250)
            ->get();

        $suppliers = Supplier::orderBy('name')->get(['id', 'name']);
        $qualities = Quality::orderBy('name')->get(['id', 'name']);
        $designs = Design::orderBy('name')->get(['id', 'name']);
        $todoStatuses = TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']);

        return Inertia::render('Orders/PurchaseList', [
            'supplierQueue' => $supplierQueue,
            'pendingAttachmentLines' => $pendingAttachmentLines,
            'suppliers' => $suppliers,
            'qualities' => $qualities,
            'designs' => $designs,
            'supplierProducts' => $supplierProducts,
            'todoStatuses' => $todoStatuses,
            'orderedSummary' => [
                'spo_count' => $orderedSpoCount,
                'total_qty' => $orderedTotalQty,
                'total_grams' => $orderedTotalGrams,
            ],
            'filters' => [
                'search' => $search,
                'tab' => $request->query('tab', 'attachment'),
            ],
        ]);
    }

    /**
     * Advance a Status 2 (Confirmed) order to Status 3 (Requested) from the Pending Supplier Attachment tab.
     * Supports both Todo-driven workflows (returns `ready_todo` for GlobalTodoModal) and direct transitions.
     */
    public function requestOrder(Request $request, Order $order): JsonResponse
    {
        $user = $request->user();
        $order->load(['lines.requestedOrders', 'lines.approvedOrder', 'todoReferences.todo.status']);

        if ($order->is_scheduled || (int) $order->status_id !== 2) {
            return response()->json([
                'message' => 'Only active Confirmed (Status #2) orders can be requested here.',
            ], 422);
        }

        $activeOrderLines = $order->lines->filter(
            fn (OrderLine $l) => !in_array($l->line_status, ['canceled', 'closed'], true)
        );
        if ($activeOrderLines->isNotEmpty()) {
            $allMapped = $activeOrderLines->every(
                fn (OrderLine $l) => $l->approvedOrder !== null || $l->requestedOrders->isNotEmpty()
            );
            if (!$allMapped) {
                return response()->json([
                    'message' => 'Please attach available supplier(s) to all active order lines before requesting.',
                ], 422);
            }
        }

        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        if ($hasOpenTodo) {
            $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
            $activeTodo = $todoCtx['activeTodo'] ?? null;
            if ($activeTodo && empty($activeTodo['is_closed']) && (!empty($activeTodo['is_resolver']) || !empty($activeTodo['can_approve']))) {
                return response()->json([
                    'message' => 'Complete the assigned Todo to submit this order to Requested.',
                    'ready_todo' => [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $activeTodo,
                        'activeTodoTask' => $todoCtx['activeTodoTask'] ?? null,
                    ],
                ]);
            }

            return response()->json([
                'message' => 'This order has an active Todo task assigned to another user.',
            ], 422);
        }

        if (!$user || !$user->can('order.request')) {
            abort(403, "Permission 'order.request' is required to request this order.");
        }

        $remark = trim((string) $request->input('remark', ''));

        DB::transaction(function () use ($order, $user, $remark, $activeOrderLines) {
            foreach ($activeOrderLines as $activeLine) {
                if (!in_array($activeLine->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed', 'canceled'], true)) {
                    $activeLine->update(['line_status' => 'requested']);
                }
            }

            $order->update([
                'status_id' => 3,
                'validator_remark' => $remark !== '' ? $remark : $order->validator_remark,
                'validated_by_user_id' => $user->id,
                'validated_at' => now(),
            ]);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user->id,
                'status_id' => 3,
                'content' => "Status changed from #2 to #3 (Requested) by {$user->name}.",
                'validator_remark' => $remark !== '' ? $remark : null,
            ]);

            $this->ruleEngine->triggerForModel(
                $order->fresh(),
                'state_change',
                [
                    'from_status_id' => 2,
                    'to_status_id' => 3,
                    'status_id' => 3,
                ],
                $user
            );
        });

        return response()->json([
            'message' => ($order->order_number ?: "Order #{$order->id}") . ' moved to Requested.',
            'new_status_id' => 3,
        ]);
    }

    /**
     * Request a single Confirmed (Status #2) order line independently.
     * - Marks the line as 'requested' (leaving parent order at status_id = 2 as Partial Request).
     * - Once all active (non-canceled) lines of the order are requested, transitions the order to Status #3 (Requested)
     *   or returns `ready_todo` when an actionable Todo owns the transition.
     */
    public function requestLine(Request $request, OrderLine $line): JsonResponse
    {
        $user = $request->user();
        $line->load(['requestedOrders', 'approvedOrder', 'product:id,product_name']);
        $order = Order::with(['lines.requestedOrders', 'lines.approvedOrder', 'todoReferences.todo.status'])
            ->findOrFail($line->order_id);

        if ($order->is_scheduled || (int) $order->status_id !== 2) {
            return response()->json([
                'message' => 'Only active Confirmed (Status #2) order lines can be requested here.',
            ], 422);
        }

        if (in_array($line->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed', 'canceled'], true)) {
            return response()->json([
                'message' => 'This order line has already been requested or closed.',
            ], 422);
        }

        $lineHasSupplier = $line->approvedOrder !== null || $line->requestedOrders->isNotEmpty();
        if (!$lineHasSupplier) {
            return response()->json([
                'message' => 'Please attach at least one available supplier to this order line before requesting.',
            ], 422);
        }

        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        $activeTodo = null;
        $activeTodoTask = null;
        if ($hasOpenTodo) {
            $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
            $activeTodo = $todoCtx['activeTodo'] ?? null;
            $activeTodoTask = $todoCtx['activeTodoTask'] ?? null;
            $canActViaTodo = (bool) (
                $activeTodo
                && empty($activeTodo['is_closed'])
                && (!empty($activeTodo['is_resolver']) || !empty($activeTodo['can_approve']))
            );

            if (!$canActViaTodo) {
                return response()->json([
                    'message' => 'This order has an active Todo task assigned to another user.',
                ], 422);
            }
        } elseif (!$user || !$user->can('order.request')) {
            abort(403, "Permission 'order.request' is required to request this order line.");
        }

        $remark = trim((string) $request->input('remark', ''));
        $productLabel = $line->product_name_snapshot ?: ($line->product?->product_name ?: "Line #{$line->id}");

        $result = DB::transaction(function () use ($order, $line, $user, $remark, $productLabel, $hasOpenTodo, $activeTodo, $activeTodoTask) {
            $line->update([
                'line_status' => 'requested',
            ]);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user?->id,
                'status_id' => 2,
                'content' => "Order line ({$productLabel}) requested by {$user->name}.",
                'validator_remark' => $remark !== '' ? $remark : null,
            ]);

            $order->load('lines');
            $activeLines = $order->lines->filter(fn (OrderLine $l) => $l->line_status !== 'canceled');
            $totalActiveLines = $activeLines->count();
            $requestedLinesCount = $activeLines->filter(
                fn (OrderLine $l) => in_array($l->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed'], true)
            )->count();
            $allRequested = $totalActiveLines > 0 && $requestedLinesCount === $totalActiveLines;

            $readyTodo = null;
            $orderTransitioned = false;

            if ($allRequested) {
                if ($hasOpenTodo && $activeTodo) {
                    $readyTodo = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $activeTodo,
                        'activeTodoTask' => $activeTodoTask,
                    ];
                } else {
                    $order->update([
                        'status_id' => 3,
                        'validator_remark' => $remark !== '' ? $remark : $order->validator_remark,
                        'validated_by_user_id' => $user?->id,
                        'validated_at' => now(),
                    ]);

                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 3,
                        'content' => "All lines requested. Status changed from #2 to #3 (Requested) by {$user->name}.",
                        'validator_remark' => $remark !== '' ? $remark : null,
                    ]);

                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        [
                            'from_status_id' => 2,
                            'to_status_id' => 3,
                            'status_id' => 3,
                        ],
                        $user
                    );
                    $orderTransitioned = true;
                }
            }

            return [
                'all_requested' => $allRequested,
                'order_transitioned' => $orderTransitioned,
                'is_partial_request' => !$allRequested && $requestedLinesCount > 0,
                'requested_lines_count' => $requestedLinesCount,
                'total_active_lines' => $totalActiveLines,
                'ready_todo' => $readyTodo,
            ];
        });

        $orderNumber = $order->order_number ?: "Order #{$order->id}";
        $msg = $result['order_transitioned']
            ? "All lines requested. {$orderNumber} moved to Requested."
            : ($result['ready_todo']
                ? 'All lines requested. Complete the assigned Todo to submit this order to Requested.'
                : "Line requested. {$orderNumber} is now Partial Request ({$result['requested_lines_count']}/{$result['total_active_lines']}).");

        $payload = [
            'message' => $msg,
            'order_transitioned' => $result['order_transitioned'],
            'is_partial_request' => $result['is_partial_request'],
            'requested_lines_count' => $result['requested_lines_count'],
            'total_active_lines' => $result['total_active_lines'],
            'new_status_id' => $result['order_transitioned'] ? 3 : 2,
        ];

        if ($result['ready_todo']) {
            $payload['ready_todo'] = $result['ready_todo'];
        }

        return response()->json($payload);
    }

    /**
     * Supplier Purchase Detail page:
     * Lists all Approved order lines waiting to be ordered to this supplier.
     */
    public function showSupplier(Request $request, Supplier $supplier): Response
    {
        $user = $request->user();

        $lines = $this->applyReadyToOrderScope(OrderLine::query())
            ->whereHas('approvedOrder.supplierProduct', fn ($q) => $q->where('supplier_id', $supplier->id))
            ->with([
                'order.branch:id,name',
                'order.lines:id,order_id,line_status,supplier_purchase_order_id',
                'product:id,odoo_reference,product_name,image_path',
                'approvedOrder.supplierProduct',
            ])
            ->orderBy('order_id')
            ->orderBy('id')
            ->get();

        $formattedLines = $lines->map(function (OrderLine $line) {
            $order = $line->order;
            $totalOrderLines = $order?->lines?->count() ?? 1;
            $orderedOrderLines = $order?->lines
                ?->filter(fn ($l) => $l->line_status === 'ordered' || $l->supplier_purchase_order_id !== null)
                ->count() ?? 0;

            return [
                'id' => $line->id,
                'order_id' => $line->order_id,
                'order_number' => $order?->order_number ?: "Order #{$line->order_id}",
                'branch_name' => $order?->branch?->name ?? '-',
                'order_lines_ordered' => $orderedOrderLines,
                'order_lines_total' => $totalOrderLines,
                'odoo_reference' => $line->odoo_reference_snapshot ?? $line->product?->odoo_reference,
                'product_name' => $line->product_name_snapshot ?? $line->product?->product_name ?? 'Product',
                'product_detail' => $line->product_detail,
                'image_path' => $line->product?->image_path,
                'weight_min' => (float) $line->weight_min,
                'weight_max' => (float) $line->weight_max,
                'size_min' => $line->size_min,
                'size_max' => $line->size_max,
                'approved_qty' => $line->effectiveQty(),
                'est_grams' => round($line->estimatedGrams(), 3),
                'lead_time_days' => $line->approvedOrder?->supplierProduct?->lead_time_days,
                'supplier_detail' => $line->approvedOrder?->supplierProduct?->detail,
            ];
        })->values();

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

        // Also fetch lines currently in pending_approval (waiting on a qty_variance Todo task)
        $pendingLines = OrderLine::query()
            ->where('line_status', 'pending_approval')
            ->whereHas('approvedOrder.supplierProduct', fn ($q) => $q->where('supplier_id', $supplier->id))
            ->with([
                'order.branch:id,name',
                'order.todoReferences.todo.assignedUser:id,name',
                'order.todoReferences.todo.creationRule',
                'product:id,odoo_reference,product_name,image_path',
                'supplierPurchaseOrder:id,spo_number,status',
            ])
            ->latest('updated_at')
            ->get()
            ->map(function (OrderLine $line) {
                $openTodo = $line->order?->todoReferences
                    ?->pluck('todo')
                    ?->filter(fn ($t) => $t && !$t->closed_at)
                    ?->sortByDesc('id')
                    ?->first();

                return [
                    'id' => $line->id,
                    'order_id' => $line->order_id,
                    'order_number' => $line->order?->order_number ?: "Order #{$line->order_id}",
                    'branch_name' => $line->order?->branch?->name ?? '-',
                    'spo_id' => $line->supplierPurchaseOrder?->id,
                    'spo_number' => $line->supplierPurchaseOrder?->spo_number,
                    'odoo_reference' => $line->odoo_reference_snapshot ?? $line->product?->odoo_reference,
                    'product_name' => $line->product_name_snapshot ?? $line->product?->product_name ?? 'Product',
                    'product_detail' => $line->product_detail,
                    'approved_qty' => (int) ($line->approved_qty ?? $line->qty ?? 0),
                    'ordered_qty' => (int) ($line->ordered_qty ?? 0),
                    'todo_id' => $openTodo?->id,
                    'todo_task' => $openTodo?->task,
                    'todo_assignee' => $openTodo?->assignedUser?->name,
                    'todo_rule_name' => $openTodo?->creationRule?->name,
                ];
            })
            ->values();

        $todoCtx = $this->todoModuleContext->resolveByTodoId(
            $request->query('todo_id') ? (int) $request->query('todo_id') : null,
            $user
        );

        return Inertia::render('Orders/PurchaseSupplierDetail', [
            'supplier' => $supplier->only(['id', 'name']),
            'lines' => $formattedLines,
            'pendingLines' => $pendingLines,
            'activeTodo' => $todoCtx['activeTodo'],
            'activeTodoTask' => $todoCtx['activeTodoTask'],
            'users' => $users,
            'todoStatuses' => TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']),
        ]);
    }

    /**
     * Apply Purchase Order for a Supplier:
     * 1. Creates a consolidated SupplierPurchaseOrder (SPO/...)
     * 2. Marks submitted lines line_status='ordered', saves ordered_qty + ordered_at, starts lead_time_days ETA
     * 3. For each affected Branch Order where ALL lines are now ordered:
     *    - If user has an open responsible Todo -> returns it in `ready_todos` so frontend opens GlobalTodoModal!
     *    - Otherwise transitions the Branch Order to Status 5 (Ordered) directly.
     */
    public function applyOrder(Request $request, Supplier $supplier): JsonResponse
    {
        $validated = $request->validate([
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.order_line_id' => ['required', 'integer', 'exists:order_lines,id'],
            'lines.*.ordered_qty' => ['required', 'integer', 'min:1'],
            'note' => ['nullable', 'string', 'max:2000'],
        ]);

        $user = $request->user();
        $orderedAt = Carbon::now();
        $orderedDate = $orderedAt->copy()->startOfDay();
        $note = trim((string) ($validated['note'] ?? ''));

        $lineInputs = collect($validated['lines'])->keyBy('order_line_id');
        $lineIds = $lineInputs->keys()->map(fn ($id) => (int) $id)->all();

        $lines = $this->applyReadyToOrderScope(OrderLine::query()->whereIn('id', $lineIds))
            ->whereHas('approvedOrder.supplierProduct', fn ($q) => $q->where('supplier_id', $supplier->id))
            ->with(['order.todoReferences.todo.status', 'approvedOrder.supplierProduct'])
            ->get();

        if ($lines->isEmpty()) {
            return response()->json([
                'message' => 'No eligible Approved order lines found for this supplier.',
            ], 422);
        }

        // If any target order has NO open Todo, enforce the user's own `order.ordered` permission.
        $canOrderPerm = (bool) ($user && $user->can('order.ordered'));
        foreach ($lines->pluck('order')->filter()->unique('id') as $targetOrder) {
            $hasOpenTodo = $targetOrder->todoReferences
                ->pluck('todo')
                ->contains(fn ($t) => $t && !$t->isClosed());
            if (!$hasOpenTodo && !$canOrderPerm) {
                abort(403, "Permission 'order.ordered' is required to place supplier orders without an assigned Todo.");
            }
        }

        $result = DB::transaction(function () use ($supplier, $lines, $lineInputs, $user, $orderedAt, $orderedDate, $note) {
            $totalQty = 0;
            $totalGrams = 0.0;
            $maxEta = null;

            foreach ($lines as $line) {
                $qty = max(1, (int) ($lineInputs->get($line->id)['ordered_qty'] ?? $line->effectiveQty()));
                $avgWeight = (((float) $line->weight_min) + ((float) $line->weight_max)) / 2;
                $totalQty += $qty;
                $totalGrams += ($avgWeight * $qty);

                $leadDays = $line->approvedOrder?->supplierProduct?->lead_time_days;
                if ($leadDays !== null) {
                    $eta = $orderedDate->copy()->addDays(max(0, (int) $leadDays));
                    if (!$maxEta || $eta->gt($maxEta)) {
                        $maxEta = $eta;
                    }
                }
            }

            $spo = SupplierPurchaseOrder::create([
                'supplier_id' => $supplier->id,
                'created_by_user_id' => $user?->id,
                'status' => 'ordered',
                'ordered_at' => $orderedAt,
                'expected_arrival_date' => $maxEta?->toDateString(),
                'total_qty' => $totalQty,
                'total_grams' => round($totalGrams, 3),
                'note' => $note !== '' ? $note : null,
            ]);

            $affectedOrderIds = [];
            $varianceTriggeredCount = 0;
            $varianceReadyTodos = [];

            foreach ($lines as $line) {
                $approvedQty = $line->effectiveQty();
                $confirmedQty = (int) ($line->confirmed_qty ?? $approvedQty);
                $qty = max(1, (int) ($lineInputs->get($line->id)['ordered_qty'] ?? $approvedQty));

                // Check if qty differs from approved/confirmed qty and triggers a qty_variance Todo rule
                $varianceTodos = collect();
                if ($qty !== $approvedQty || $qty !== $confirmedQty) {
                    $varianceTodos = $this->ruleEngine->triggerForModel(
                        $line->order,
                        TodoCreationRule::TRIGGER_QTY_VARIANCE,
                        [
                            'order_line_id' => $line->id,
                            'order_qty' => $qty,
                            'approved_qty' => $approvedQty,
                            'confirmed_qty' => $confirmedQty,
                            'diff_qty' => $qty - $approvedQty,
                            'spo_number' => $spo->spo_number,
                        ],
                        $user
                    );
                }

                if ($varianceTodos->isNotEmpty()) {
                    $varianceTriggeredCount += $varianceTodos->count();
                    // Mark line & SPO as pending_approval based on generated Todo task
                    $line->update([
                        'ordered_qty' => $qty,
                        'line_status' => 'pending_approval',
                        'ordered_at' => $orderedAt,
                        'supplier_purchase_order_id' => $spo->id,
                    ]);
                    $spo->update(['status' => 'pending_approval']);

                    // If current user is a resolver on the spawned variance Todo, queue it so the drawer opens immediately
                    $myVarianceTodo = $user
                        ? $varianceTodos->first(fn ($t) => $t->isResolver($user))
                        : null;
                    if ($myVarianceTodo) {
                        $todoCtx = $this->todoModuleContext->resolveForModel($line->order, $user, (int) $myVarianceTodo->id);
                        if ($todoCtx['activeTodo']) {
                            $varianceReadyTodos[] = [
                                'order_id' => $line->order_id,
                                'order_number' => $line->order?->order_number ?: "Order #{$line->order_id}",
                                'activeTodo' => $todoCtx['activeTodo'],
                                'activeTodoTask' => $todoCtx['activeTodoTask'],
                            ];
                        }
                    }

                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'ordered',
                        'old_qty' => $approvedQty,
                        'new_qty' => $qty,
                        'diff_qty' => $qty - $approvedQty,
                        'changed_by_user_id' => $user?->id,
                        'remark' => "Qty variance ({$qty} vs approved {$approvedQty}) via {$spo->spo_number} — Pending Todo Approval" . ($note !== '' ? " — {$note}" : ''),
                    ]);
                } elseif ($qty < $approvedQty) {
                    $remainingQuota = $approvedQty - $qty;
                    // No qty_variance rule matched -> split remaining quota into sibling Approved line
                    $remainingLine = OrderLine::create([
                        'order_id' => $line->order_id,
                        'parent_order_line_id' => $line->id,
                        'product_id' => $line->product_id,
                        'odoo_reference_snapshot' => $line->odoo_reference_snapshot,
                        'product_name_snapshot' => $line->product_name_snapshot,
                        'product_detail' => $line->product_detail,
                        'counter_stock' => $line->counter_stock,
                        'sell_rate' => $line->sell_rate,
                        'weight_min' => $line->weight_min,
                        'weight_max' => $line->weight_max,
                        'size_min' => $line->size_min,
                        'size_max' => $line->size_max,
                        'requested_qty' => $remainingQuota,
                        'confirmed_qty' => $remainingQuota,
                        'approved_qty' => $remainingQuota,
                        'qty' => $remainingQuota,
                        'arrived_qty' => 0,
                        'return_qty' => 0,
                        'closed_qty' => 0,
                        'line_status' => 'approved',
                        'note' => $line->note,
                    ]);

                    if ($line->approvedOrder) {
                        ApprovedOrder::create([
                            'order_id' => $line->order_id,
                            'order_line_id' => $remainingLine->id,
                            'supplier_product_id' => $line->approvedOrder->supplier_product_id,
                            'to_order_date' => $line->approvedOrder->to_order_date,
                            'expected_arrival_date' => null,
                            'approve_note' => $line->approvedOrder->approve_note,
                            'youktwat' => $line->approvedOrder->youktwat,
                            'youktwat_in_kpy' => $line->approvedOrder->youktwat_in_kpy,
                            'laukkha' => $line->approvedOrder->laukkha,
                        ]);
                    }

                    $line->update([
                        'approved_qty' => $qty,
                        'qty' => $qty,
                        'ordered_qty' => $qty,
                        'line_status' => 'ordered',
                        'ordered_at' => $orderedAt,
                        'supplier_purchase_order_id' => $spo->id,
                    ]);

                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'ordered',
                        'old_qty' => $approvedQty,
                        'new_qty' => $qty,
                        'diff_qty' => -$remainingQuota,
                        'changed_by_user_id' => $user?->id,
                        'remark' => "Ordered quota {$qty}/{$approvedQty} via {$spo->spo_number} (remaining {$remainingQuota} kept in queue)" . ($note !== '' ? " — {$note}" : ''),
                    ]);
                } else {
                    $line->update([
                        'ordered_qty' => $qty,
                        'line_status' => 'ordered',
                        'ordered_at' => $orderedAt,
                        'supplier_purchase_order_id' => $spo->id,
                    ]);

                    if ($qty !== $approvedQty) {
                        OrderLineQtyHistory::create([
                            'order_line_id' => $line->id,
                            'stage' => 'ordered',
                            'old_qty' => $approvedQty,
                            'new_qty' => $qty,
                            'diff_qty' => $qty - $approvedQty,
                            'changed_by_user_id' => $user?->id,
                            'remark' => "Ordered {$qty} (approved {$approvedQty}) via {$spo->spo_number}" . ($note !== '' ? " — {$note}" : ''),
                        ]);
                    }
                }

                // Start supplier lead_time_days countdown on this line's ApprovedOrder
                $approvedOrder = $line->approvedOrder;
                if ($approvedOrder) {
                    $leadDays = $approvedOrder->supplierProduct?->lead_time_days;
                    $etaDate = $leadDays !== null
                        ? $orderedDate->copy()->addDays(max(0, (int) $leadDays))->toDateString()
                        : $approvedOrder->expected_arrival_date;

                    $approvedOrder->update([
                        'to_order_date' => $orderedDate->toDateString(),
                        'expected_arrival_date' => $etaDate,
                    ]);
                }

                // Record ProductMovement (ordered) for this line using exact schema columns
                if ($line->product_id) {
                    $avgWeight = (((float) $line->weight_min) + ((float) $line->weight_max)) / 2;
                    ProductMovement::create([
                        'product_id' => $line->product_id,
                        'order_id' => $line->order_id,
                        'order_line_id' => $line->id,
                        'branch_id' => $line->order?->branch_id,
                        'department_id' => $line->order?->department_id,
                        'movement_type' => ProductMovement::TYPE_ORDERED,
                        'qty' => $qty,
                        'weight_min' => $line->weight_min,
                        'weight_max' => $line->weight_max,
                        'actual_weight_g' => round($avgWeight * $qty, 3),
                        'user_id' => $user?->id,
                        'remark' => "Ordered to {$supplier->name} ({$spo->spo_number})",
                        'occurred_at' => $orderedAt,
                    ]);
                }

                $affectedOrderIds[$line->order_id] = true;
            }

            // Rollup check per affected Branch Order
            $readyTodos = $varianceReadyTodos;
            $autoTransitionedOrderIds = [];
            $partiallyOrderedOrderIds = [];

            foreach (array_keys($affectedOrderIds) as $orderId) {
                $order = Order::with('lines')->find($orderId);
                if (!$order) {
                    continue;
                }

                $allOrdered = $order->lines->every(
                    fn (OrderLine $l) => in_array($l->line_status, ['ordered', 'arrived', 'closed', 'canceled'], true)
                );

                if (!$allOrdered) {
                    $partiallyOrderedOrderIds[] = $order->id;
                    continue;
                }

                // All lines of this Branch Order are now ordered!
                $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
                if ($todoCtx['activeTodo'] && !$todoCtx['activeTodo']['is_closed'] && ($todoCtx['activeTodo']['is_resolver'] || $todoCtx['activeTodo']['can_approve'])) {
                    $readyTodos[] = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $todoCtx['activeTodo'],
                        'activeTodoTask' => $todoCtx['activeTodoTask'],
                    ];
                } else {
                    // No open Todo for this user -> transition Order 4 -> 5 automatically
                    $oldStatusId = (int) $order->status_id;
                    $order->update(['status_id' => 5]);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 5,
                        'content' => "All lines ordered (completed via {$spo->spo_number}).",
                    ]);
                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        ['from_status_id' => $oldStatusId, 'to_status_id' => 5, 'status_id' => 5],
                        $user
                    );
                    $autoTransitionedOrderIds[] = $order->id;
                }
            }

            return [
                'spo' => $spo,
                'ready_todos' => $readyTodos,
                'auto_transitioned_order_ids' => $autoTransitionedOrderIds,
                'partially_ordered_order_ids' => $partiallyOrderedOrderIds,
                'variance_todos_created' => $varianceTriggeredCount,
            ];
        });

        return response()->json([
            'message' => $result['variance_todos_created'] > 0
                ? "Created {$result['spo']->spo_number}. {$result['variance_todos_created']} qty-variance Todo(s) triggered (line marked Pending)."
                : "Created {$result['spo']->spo_number} for {$supplier->name}.",
            'spo' => $result['spo'],
            'ready_todos' => $result['ready_todos'],
            'auto_transitioned_order_ids' => $result['auto_transitioned_order_ids'],
            'partially_ordered_order_ids' => $result['partially_ordered_order_ids'],
            'variance_todos_created' => $result['variance_todos_created'],
        ]);
    }

    /**
     * Supplier PO Detail page for recording Arrived Qty & Return Qty per line.
     */
    public function showSpo(Request $request, SupplierPurchaseOrder $spo): Response
    {
        $spo->load([
            'supplier:id,name',
            'createdBy:id,name',
            'lines.order.branch:id,name',
            'lines.order.status:id,name',
            'lines.product:id,odoo_reference,product_name,image_path',
            'lines.approvedOrder.supplierProduct',
        ]);

        $lines = $spo->lines->map(function (OrderLine $line) {
            return [
                'id' => $line->id,
                'order_id' => $line->order_id,
                'order_number' => $line->order?->order_number ?: "Order #{$line->order_id}",
                'order_status_name' => $line->order?->status?->name ?? "Status #{$line->order?->status_id}",
                'branch_name' => $line->order?->branch?->name ?? '-',
                'odoo_reference' => $line->odoo_reference_snapshot ?? $line->product?->odoo_reference,
                'product_name' => $line->product_name_snapshot ?? $line->product?->product_name ?? 'Product',
                'product_detail' => $line->product_detail,
                'image_path' => $line->product?->image_path,
                'weight_min' => (float) $line->weight_min,
                'weight_max' => (float) $line->weight_max,
                'ordered_qty' => (int) ($line->ordered_qty ?? $line->effectiveQty()),
                'arrived_qty' => (int) ($line->arrived_qty ?? 0),
                'return_qty' => (int) ($line->return_qty ?? 0),
                'line_status' => $line->line_status ?? 'ordered',
                'expected_arrival_date' => $line->approvedOrder?->expected_arrival_date
                    ? Carbon::parse($line->approvedOrder->expected_arrival_date)->toDateString()
                    : null,
            ];
        })->values();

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

        return Inertia::render('Orders/PurchaseSpoDetail', [
            'spo' => [
                'id' => $spo->id,
                'spo_number' => $spo->spo_number,
                'status' => $spo->status,
                'ordered_at' => $spo->ordered_at?->toIso8601String(),
                'expected_arrival_date' => $spo->expected_arrival_date?->toDateString(),
                'total_qty' => $spo->total_qty,
                'total_grams' => $spo->total_grams,
                'note' => $spo->note,
                'supplier' => $spo->supplier?->only(['id', 'name']),
                'created_by' => $spo->createdBy?->only(['id', 'name']),
            ],
            'lines' => $lines,
            'activeTodo' => $todoCtx['activeTodo'],
            'activeTodoTask' => $todoCtx['activeTodoTask'],
            'users' => $users,
            'todoStatuses' => TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']),
        ]);
    }

    /**
     * Record Arrived Qty & Return Qty on lines of a Supplier Purchase Order:
     * 1. Updates order_lines (arrived_qty, return_qty, line_status) + logs OrderLineQtyHistory & ProductMovement
     * 2. Updates SPO status (partial_arrived / arrived)
     * 3. Rolls up to affected Branch Orders:
     *    - If all lines of a Branch Order are now arrived -> returns ready Todo for GlobalTodoModal (Ordered -> Arrived),
     *      or transitions Order 5 -> 6 automatically if no Todo blocks it.
     */
    public function receiveSpo(Request $request, SupplierPurchaseOrder $spo): JsonResponse
    {
        $validated = $request->validate([
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.order_line_id' => ['required', 'integer', 'exists:order_lines,id'],
            'lines.*.arrived_qty' => ['required', 'integer', 'min:0'],
            'lines.*.return_qty' => ['required', 'integer', 'min:0', 'lte:lines.*.arrived_qty'],
            'remark' => ['nullable', 'string', 'max:2000'],
        ], [
            'lines.*.return_qty.lte' => 'Return Qty cannot be greater than Arrived Qty.',
        ]);

        $user = $request->user();
        $remark = trim((string) ($validated['remark'] ?? ''));
        $lineInputs = collect($validated['lines'])->keyBy('order_line_id');

        $lines = OrderLine::query()
            ->where('supplier_purchase_order_id', $spo->id)
            ->whereIn('id', $lineInputs->keys()->map(fn ($id) => (int) $id)->all())
            ->with(['order.todoReferences.todo.status'])
            ->get();

        if ($lines->isEmpty()) {
            return response()->json([
                'message' => 'No matching order lines found on this Supplier PO.',
            ], 422);
        }

        // If any target order has NO open Todo, enforce the user's own `order.arrive` permission.
        $canArrivePerm = (bool) ($user && $user->can('order.arrive'));
        foreach ($lines->pluck('order')->filter()->unique('id') as $targetOrder) {
            $hasOpenTodo = $targetOrder->todoReferences
                ->pluck('todo')
                ->contains(fn ($t) => $t && !$t->isClosed());
            if (!$hasOpenTodo && !$canArrivePerm) {
                abort(403, "Permission 'order.arrive' is required to record arrivals without an assigned Todo.");
            }
        }

        if ($lines->contains(fn (OrderLine $l) => $l->line_status === 'pending_approval')) {
            return response()->json([
                'message' => 'Cannot record arrival while an order line is Pending Todo approval. Please close the pending Todo first.',
            ], 422);
        }

        $result = DB::transaction(function () use ($spo, $lines, $lineInputs, $user, $remark) {
            $affectedOrderIds = [];

            foreach ($lines as $line) {
                $input = $lineInputs->get($line->id);
                $newArrived = (int) $input['arrived_qty'];
                $newReturn = (int) $input['return_qty'];
                $oldArrived = (int) ($line->arrived_qty ?? 0);
                $oldReturn = (int) ($line->return_qty ?? 0);

                if ($newArrived !== $oldArrived) {
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'arrived',
                        'old_qty' => $oldArrived,
                        'new_qty' => $newArrived,
                        'diff_qty' => $newArrived - $oldArrived,
                        'changed_by_user_id' => $user?->id,
                        'remark' => "Received via {$spo->spo_number}" . ($remark !== '' ? " — {$remark}" : ''),
                    ]);

                    $arrivedDelta = $newArrived - $oldArrived;
                    if ($arrivedDelta > 0 && $line->product_id) {
                        $avgWeight = (((float) $line->weight_min) + ((float) $line->weight_max)) / 2;
                        ProductMovement::create([
                            'product_id' => $line->product_id,
                            'order_id' => $line->order_id,
                            'order_line_id' => $line->id,
                            'branch_id' => $line->order?->branch_id,
                            'department_id' => $line->order?->department_id,
                            'movement_type' => ProductMovement::TYPE_ARRIVED,
                            'qty' => $arrivedDelta,
                            'weight_min' => $line->weight_min,
                            'weight_max' => $line->weight_max,
                            'actual_weight_g' => round($avgWeight * $arrivedDelta, 3),
                            'user_id' => $user?->id,
                            'remark' => "Arrived from {$spo->spo_number}" . ($remark !== '' ? " — {$remark}" : ''),
                            'occurred_at' => now(),
                        ]);
                    }
                }

                if ($newReturn !== $oldReturn) {
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'return',
                        'old_qty' => $oldReturn,
                        'new_qty' => $newReturn,
                        'diff_qty' => $newReturn - $oldReturn,
                        'changed_by_user_id' => $user?->id,
                        'remark' => "Returned via {$spo->spo_number}" . ($remark !== '' ? " — {$remark}" : ''),
                    ]);
                }

                $nextLineStatus = $line->line_status;
                if (($newArrived > 0 || $newReturn > 0) && $nextLineStatus === 'ordered') {
                    $nextLineStatus = 'arrived';
                }

                $line->update([
                    'arrived_qty' => $newArrived,
                    'return_qty' => $newReturn,
                    'line_status' => $nextLineStatus,
                ]);

                $affectedOrderIds[$line->order_id] = true;
            }

            // Update SPO status
            $allSpoLines = $spo->lines()->get();
            $allSpoArrived = $allSpoLines->every(fn (OrderLine $l) => in_array($l->line_status, ['arrived', 'closed'], true));
            $anySpoActivity = $allSpoLines->contains(fn (OrderLine $l) => ((int) $l->arrived_qty > 0 || (int) $l->return_qty > 0));

            $spo->update([
                'status' => $allSpoArrived ? 'arrived' : ($anySpoActivity ? 'partial_arrived' : 'ordered'),
            ]);

            // Rollup per affected Branch Order
            $readyTodos = [];
            $autoTransitionedOrderIds = [];
            $partiallyArrivedOrderIds = [];

            foreach (array_keys($affectedOrderIds) as $orderId) {
                $order = Order::with('lines')->find($orderId);
                if (!$order || (int) $order->status_id !== 5) {
                    continue;
                }

                $allOrderArrived = $order->lines->every(
                    fn (OrderLine $l) => in_array($l->line_status, ['arrived', 'closed'], true)
                );

                if (!$allOrderArrived) {
                    $partiallyArrivedOrderIds[] = $order->id;
                    continue;
                }

                $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
                if ($todoCtx['activeTodo'] && !$todoCtx['activeTodo']['is_closed'] && ($todoCtx['activeTodo']['is_resolver'] || $todoCtx['activeTodo']['can_approve'])) {
                    $readyTodos[] = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $todoCtx['activeTodo'],
                        'activeTodoTask' => $todoCtx['activeTodoTask'],
                    ];
                } else {
                    $order->update(['status_id' => 6]);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 6,
                        'content' => "All lines arrived (received via {$spo->spo_number}).",
                        'validator_remark' => $remark !== '' ? $remark : null,
                    ]);
                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        ['from_status_id' => 5, 'to_status_id' => 6, 'status_id' => 6],
                        $user
                    );
                    $autoTransitionedOrderIds[] = $order->id;
                }
            }

            return [
                'spo' => $spo->fresh(),
                'ready_todos' => $readyTodos,
                'auto_transitioned_order_ids' => $autoTransitionedOrderIds,
                'partially_arrived_order_ids' => $partiallyArrivedOrderIds,
            ];
        });

        return response()->json([
            'message' => "Arrival / return updated for {$result['spo']->spo_number}.",
            'spo' => $result['spo'],
            'ready_todos' => $result['ready_todos'],
            'auto_transitioned_order_ids' => $result['auto_transitioned_order_ids'],
            'partially_arrived_order_ids' => $result['partially_arrived_order_ids'],
        ]);
    }
}
