<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\ApprovedOrder;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\ProductMovement;
use App\Models\Supplier;
use App\Models\SupplierPurchaseOrder;
use App\Models\TodoCreationRule;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Order\ProductMovementService;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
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
     * Purchase List page:
     * - Tab 1: Suppliers with pending Approved order lines (sum of total grams & qty)
     * - Tab 2: Issued Supplier Purchase Orders (SPO/...)
     */
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));

        // All Approved (status_id = 4) order lines that have an approved supplier and are not yet ordered/pending_approval
        $approvedLines = OrderLine::query()
            ->whereNull('supplier_purchase_order_id')
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['pending_approval', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 4)->where('is_scheduled', false))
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

        $issuedSpos = SupplierPurchaseOrder::query()
            ->with([
                'supplier:id,name',
                'createdBy:id,name',
                'lines.approvedOrder.supplierProduct:id,lead_time_days',
            ])
            ->withCount('lines')
            ->when($search !== '', function ($q) use ($search) {
                $q->where(function ($sub) use ($search) {
                    $sub->where('spo_number', 'like', "%{$search}%")
                        ->orWhereHas('supplier', fn ($s) => $s->where('name', 'like', "%{$search}%"));
                });
            })
            ->latest('ordered_at')
            ->limit(100)
            ->get();

        // Compute ordered total grams & estimated arrival breakdown by date across issued SPOs
        $orderedTotalGrams = 0.0;
        $orderedTotalQty = 0;
        $arrivalsByDate = [];

        foreach ($issuedSpos as $spo) {
            $spoGrams = (float) ($spo->total_grams ?? 0);
            $spoQty = (int) ($spo->total_qty ?? 0);
            $orderedTotalGrams = round($orderedTotalGrams + $spoGrams, 3);
            $orderedTotalQty += $spoQty;

            // Resolve ETA date: SPO expected_arrival_date -> max line approvedOrder expected_arrival_date -> ordered_at + max lead_time_days
            $etaDate = $spo->expected_arrival_date
                ? Carbon::parse($spo->expected_arrival_date)->toDateString()
                : null;

            if (!$etaDate && $spo->lines->isNotEmpty()) {
                $maxLineEta = null;
                foreach ($spo->lines as $line) {
                    $lineEta = $line->approvedOrder?->expected_arrival_date
                        ? Carbon::parse($line->approvedOrder->expected_arrival_date)
                        : null;
                    if (!$lineEta && $spo->ordered_at && $line->approvedOrder?->supplierProduct?->lead_time_days !== null) {
                        $lineEta = Carbon::parse($spo->ordered_at)
                            ->startOfDay()
                            ->addDays(max(0, (int) $line->approvedOrder->supplierProduct->lead_time_days));
                    }
                    if ($lineEta && (!$maxLineEta || $lineEta->gt($maxLineEta))) {
                        $maxLineEta = $lineEta;
                    }
                }
                $etaDate = $maxLineEta?->toDateString();
            }

            // Attach resolved ETA onto the SPO payload for table display
            $spo->setAttribute('resolved_eta_date', $etaDate);

            // Include non-arrived (in-transit) SPOs in estimated arrival schedule
            if ($spo->status !== 'arrived') {
                $dateKey = $etaDate ?: 'unscheduled';
                if (!isset($arrivalsByDate[$dateKey])) {
                    $arrivalsByDate[$dateKey] = [
                        'date' => $etaDate,
                        'date_key' => $dateKey,
                        'spo_count' => 0,
                        'line_count' => 0,
                        'total_qty' => 0,
                        'total_grams' => 0.0,
                        'suppliers' => [],
                    ];
                }
                $arrivalsByDate[$dateKey]['spo_count']++;
                $arrivalsByDate[$dateKey]['line_count'] += (int) ($spo->lines_count ?? 0);
                $arrivalsByDate[$dateKey]['total_qty'] += $spoQty;
                $arrivalsByDate[$dateKey]['total_grams'] = round($arrivalsByDate[$dateKey]['total_grams'] + $spoGrams, 3);
                if ($spo->supplier?->name && !in_array($spo->supplier->name, $arrivalsByDate[$dateKey]['suppliers'], true)) {
                    $arrivalsByDate[$dateKey]['suppliers'][] = $spo->supplier->name;
                }
            }
        }

        // Sort scheduled dates ascending, keeping 'unscheduled' at the end
        $estimatedArrivalsByDate = collect($arrivalsByDate)
            ->sortBy(fn ($item) => $item['date'] ? "0_{$item['date']}" : '1_unscheduled')
            ->values();

        return Inertia::render('Orders/PurchaseList', [
            'supplierQueue' => $supplierQueue,
            'issuedSpos' => $issuedSpos,
            'orderedSummary' => [
                'spo_count' => $issuedSpos->count(),
                'total_qty' => $orderedTotalQty,
                'total_grams' => $orderedTotalGrams,
            ],
            'estimatedArrivalsByDate' => $estimatedArrivalsByDate,
            'filters' => [
                'search' => $search,
                'tab' => $request->query('tab', 'pending'),
            ],
        ]);
    }

    /**
     * Supplier Purchase Detail page:
     * Lists all Approved order lines waiting to be ordered to this supplier.
     */
    public function showSupplier(Request $request, Supplier $supplier): Response
    {
        $user = $request->user();

        $lines = OrderLine::query()
            ->whereNull('supplier_purchase_order_id')
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['pending_approval', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 4)->where('is_scheduled', false))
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

        $lines = OrderLine::query()
            ->whereIn('id', $lineIds)
            ->whereNull('supplier_purchase_order_id')
            ->whereHas('order', fn ($q) => $q->where('status_id', 4))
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
                    fn (OrderLine $l) => in_array($l->line_status, ['ordered', 'arrived', 'closed'], true)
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
