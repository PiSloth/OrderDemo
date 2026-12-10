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
use App\Models\RequestedOrder;
use App\Models\Status;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\SupplierProductPriceHistory;
use App\Models\TaskComment;
use App\Models\TodoList;
use App\Models\User;
use App\Services\Order\OrderBackorderService;
use App\Services\Order\ProductMovementService;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleCompletionService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class OrderDetailController extends Controller
{
    public const STATE_PERMISSIONS = [
        1 => 'order.draft',
        2 => 'order.confirm',
        3 => 'order.request',
        4 => 'order.approve',
        5 => 'order.ordered',
        6 => 'order.arrive',
        7 => 'order.close',
    ];

    public function __construct(
        protected TodoRuleCompletionService $completionService,
        protected TodoRuleEngineService $ruleEngine,
        protected OrderBackorderService $backorderService,
        protected ProductMovementService $movementService,
        protected TodoModuleContextService $todoModuleContext,
    ) {}

    public function show(Request $request, Order $order): Response
    {
        $user = $request->user();

        $order->load([
            'user:id,name',
            'branch:id,name',
            'department:id,name',
            'priority:id,name,color',
            'grade:id,name',
            'quality:id,name',
            'design:id,name',
            'status:id,name',
            'validatedBy:id,name',
            'parentOrder:id,status_id,created_at',
            'childOrders:id,parent_order_id,status_id,is_scheduled,scheduled_for,backorder_reason,qty,created_at',
            'childOrders.status:id,name',
            'lines.product:id,odoo_reference,product_name,image_path,details,category,gold_type',
            'lines.qtyHistories.changedBy:id,name',
            'lines.qtyHistories.approvedBy:id,name',
            'lines.requestedOrders.supplierProduct.supplier:id,name',
            'lines.approvedOrder.supplierProduct.supplier:id,name',
            'lines.supplierPurchaseOrder:id,spo_number,status,expected_arrival_date',
            'requestedOrder.supplierProduct.supplier:id,name',
            'approvedOrders.supplierProduct.supplier:id,name',
            'histories.user:id,name',
            'histories.status:id,name',
            'histories.todoList:id,task',
            'movements.product:id,odoo_reference,product_name',
            'movements.user:id,name',
            'images',
            ...array_map(
                fn (string $rel) => "todoReferences.todo.{$rel}",
                TodoModuleContextService::modalRelations()
            ),
        ]);

        // Resolve global Todo context (full TaskDetailModal payload + rule metadata)
        $todoId = $request->query('todo_id');
        $todoContext = $this->todoModuleContext->resolveForModel(
            $order,
            $user,
            $todoId ? (int) $todoId : null
        );

        // Supplier catalog options for mapping on Order Detail page
        $productIds = $order->lines->pluck('product_id')->filter()->unique()->values()->all();
        $supplierProducts = SupplierProduct::query()
            ->where(fn ($q) => $q->whereNull('is_reject')->orWhere('is_reject', false))
            ->when(!empty($productIds), function ($q) use ($productIds) {
                $q->where(function ($sub) use ($productIds) {
                    $sub->whereIn('product_id', $productIds)->orWhereNull('product_id');
                });
            })
            ->with(['supplier:id,name', 'product:id,odoo_reference,product_name'])
            ->latest()
            ->limit(100)
            ->get();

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

        $isSuperUser = (bool) ($user && method_exists($user, 'isSuperUser') && $user->isSuperUser());
        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        $currentStatusId = (int) $order->status_id;
        $nextStatusId = ($currentStatusId >= 1 && $currentStatusId < 7) ? $currentStatusId + 1 : null;
        $nextStatusPermission = $nextStatusId ? (self::STATE_PERMISSIONS[$nextStatusId] ?? null) : null;
        $canAdvanceDirectly = (bool) (
            !$hasOpenTodo &&
            !$order->is_scheduled &&
            $nextStatusId !== null &&
            $user &&
            ($isSuperUser || ($nextStatusPermission && $user->can($nextStatusPermission)))
        );

        return Inertia::render('Orders/OrderDetail', [
            'order' => $order,
            'statuses' => Status::orderBy('id')->get(['id', 'name']),
            'activeTodo' => $todoContext['activeTodo'],
            'activeTodoTask' => $todoContext['activeTodoTask'],
            'todoStatuses' => $todoContext['todoStatuses'],
            'hasOpenTodo' => $hasOpenTodo,
            'nextStatusId' => $nextStatusId,
            'nextStatusPermission' => $nextStatusPermission,
            'canAdvanceDirectly' => $canAdvanceDirectly,
            'canCancelOrder' => (bool) ($user && ($user->can('order.cancel') || $isSuperUser)),
            'suppliers' => Supplier::orderBy('name')->get(['id', 'name']),
            'qualities' => Quality::orderBy('name')->get(['id', 'name']),
            'designs' => Design::orderBy('name')->get(['id', 'name']),
            'supplierProducts' => $supplierProducts,
            'users' => $users,
        ]);
    }

    /**
     * Traditional permission-gated state advance when NO open Todo owner exists for this order.
     */
    public function advanceStatus(Request $request, Order $order): JsonResponse
    {
        $user = $request->user();
        $order->load(['lines.requestedOrders', 'lines.approvedOrder', 'todoReferences.todo.status']);

        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        if ($hasOpenTodo) {
            return response()->json([
                'message' => 'This order has an active Todo task. Please complete the assigned Todo to change status.',
            ], 422);
        }

        $oldStatusId = (int) $order->status_id;
        if ($oldStatusId < 1 || $oldStatusId >= 6) {
            return response()->json([
                'message' => 'This order cannot be advanced via direct transition from its current state.',
            ], 422);
        }

        $targetStatusId = $oldStatusId + 1;
        $requiredPerm = self::STATE_PERMISSIONS[$targetStatusId] ?? null;
        $isSuperUser = (bool) ($user && method_exists($user, 'isSuperUser') && $user->isSuperUser());

        if (!$user || (!$isSuperUser && (!$requiredPerm || !$user->can($requiredPerm)))) {
            abort(403, "Permission '{$requiredPerm}' is required to advance to this state.");
        }

        // Enforce supplier mapping gates on Status 2 -> 3 (quotes) and Status 3 -> 4 (approved supplier)
        if ($oldStatusId === 2 && $order->lines->isNotEmpty()) {
            $allMapped = $order->lines->every(
                fn (OrderLine $l) => $l->approvedOrder !== null || $l->requestedOrders->isNotEmpty()
            );
            if (!$allMapped) {
                return response()->json([
                    'message' => 'Please attach available supplier(s) to all order lines before submitting.',
                ], 422);
            }
        }

        if ($oldStatusId === 3 && $order->lines->isNotEmpty()) {
            $allApproved = $order->lines->every(fn (OrderLine $l) => $l->approvedOrder !== null);
            if (!$allApproved) {
                return response()->json([
                    'message' => 'Please approve a supplier for all order lines before approving this order.',
                ], 422);
            }
        }

        $validated = $request->validate([
            'remark' => ['nullable', 'string', 'max:2000'],
        ]);
        $remark = trim((string) ($validated['remark'] ?? ''));

        DB::transaction(function () use ($order, $oldStatusId, $targetStatusId, $user, $remark) {
            $order->update([
                'status_id' => $targetStatusId,
                'validator_remark' => $remark !== '' ? $remark : $order->validator_remark,
                'validated_by_user_id' => $user->id,
                'validated_at' => now(),
            ]);

            // Start supplier lead_time_days countdown when entering Ordered (Status 5)
            if ($targetStatusId === 5) {
                $orderedDate = now()->startOfDay();
                $approvedOrders = $order->approvedOrders()->with('supplierProduct')->get();
                foreach ($approvedOrders as $approved) {
                    $leadDays = $approved->supplierProduct?->lead_time_days;
                    if ($leadDays !== null) {
                        $approved->update([
                            'to_order_date' => $orderedDate->toDateString(),
                            'expected_arrival_date' => $orderedDate->copy()->addDays(max(0, (int) $leadDays))->toDateString(),
                        ]);
                    }
                }
            }

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user->id,
                'status_id' => $targetStatusId,
                'content' => "Status changed from #{$oldStatusId} to #{$targetStatusId} by {$user->name}.",
                'validator_remark' => $remark !== '' ? $remark : null,
            ]);

            $movementType = match ($targetStatusId) {
                5 => ProductMovement::TYPE_ORDERED,
                6 => ProductMovement::TYPE_ARRIVED,
                default => null,
            };
            if ($movementType) {
                $this->movementService->recordOrderMovement($order->fresh('lines'), $movementType, $user, $remark);
            }

            $this->ruleEngine->triggerForModel(
                $order->fresh(),
                'state_change',
                [
                    'from_status_id' => $oldStatusId,
                    'to_status_id' => $targetStatusId,
                    'status_id' => $targetStatusId,
                ],
                $user
            );
        });

        $nextName = Status::find($targetStatusId)?->name ?? "Status #{$targetStatusId}";

        return response()->json([
            'message' => "Order moved to {$nextName}.",
            'new_status_id' => $targetStatusId,
        ]);
    }

    /**
     * Close an order directly (Status 7) with arrival shortfall choice:
     * generate_shortfall_order = true -> auto-generates new Draft backorder for diff qty
     * generate_shortfall_order = false -> closes without generating
     */
    public function closeOrder(Request $request, Order $order): JsonResponse
    {
        if ((int) $order->status_id !== 6) {
            return response()->json([
                'message' => 'Order can only be closed after it has arrived.',
            ], 422);
        }

        $validated = $request->validate([
            'generate_shortfall_order' => ['required', 'boolean'],
            'shortfall_schedule_mode' => ['nullable', 'in:now,custom'],
            'shortfall_scheduled_date' => ['nullable', 'date', 'required_if:shortfall_schedule_mode,custom'],
            'line_ids' => ['nullable', 'array'],
            'line_ids.*' => ['integer'],
            'remark' => ['nullable', 'string', 'max:2000'],
            'closed_qtys' => ['nullable', 'array'],
        ]);

        $user = $request->user();
        $remark = trim((string) ($validated['remark'] ?? ''));

        $result = DB::transaction(function () use ($order, $validated, $user, $remark) {
            $order->load('lines');
            $shortfalls = [];

            foreach ($order->lines as $line) {
                $closedQty = isset($validated['closed_qtys'][$line->id])
                    ? (int) $validated['closed_qtys'][$line->id]
                    : (int) ($line->arrived_qty > 0 ? $line->arrived_qty : $line->effectiveQty());

                if ($line->closed_qty !== $closedQty) {
                    $old = $line->closed_qty;
                    $line->closed_qty = $closedQty;
                    $line->save();

                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'closed',
                        'old_qty' => $old,
                        'new_qty' => $closedQty,
                        'diff_qty' => $closedQty - (int) $old,
                        'changed_by_user_id' => $user->id,
                        'remark' => $remark ?: 'Order closed',
                    ]);
                }

                $diff = $line->shortfallQty();
                if ($diff > 0) {
                    if (empty($validated['line_ids']) || in_array($line->id, array_map('intval', $validated['line_ids']), true)) {
                        $shortfalls[$line->id] = $diff;
                    }
                }
            }

            $generatedOrder = null;
            $scheduleMode = $validated['shortfall_schedule_mode'] ?? 'now';
            $scheduledDate = $validated['shortfall_scheduled_date'] ?? null;

            if ($validated['generate_shortfall_order'] && !empty($shortfalls)) {
                if ($scheduleMode === 'custom' && !empty($scheduledDate)) {
                    $generatedOrder = $this->backorderService->createScheduledReorder(
                        $order,
                        $shortfalls,
                        $user,
                        14,
                        'arrival_shortfall',
                        \Carbon\Carbon::parse($scheduledDate)
                    );
                    $shortfallAction = 'scheduled_reorder';
                } else {
                    $generatedOrder = $this->backorderService->createImmediateBackorder(
                        $order,
                        $shortfalls,
                        $user,
                        'arrival_shortfall'
                    );
                    $shortfallAction = 'auto_generated';
                }
            } else {
                $shortfallAction = !empty($shortfalls) ? 'closed_without_reorder' : null;
            }

            $oldStatusId = (int) $order->status_id;
            $order->update([
                'status_id' => 7,
                'shortfall_action' => $shortfallAction,
                'validator_remark' => $remark !== '' ? $remark : $order->validator_remark,
                'validated_by_user_id' => $user->id,
                'validated_at' => now(),
            ]);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user->id,
                'status_id' => 7,
                'content' => $generatedOrder
                    ? ($shortfallAction === 'scheduled_reorder'
                        ? "Order closed. Scheduled backorder #{$generatedOrder->id} for {$scheduledDate}."
                        : "Order closed. Auto-generated backorder #{$generatedOrder->id} for shortfall.")
                    : 'Order closed.',
                'validator_remark' => $remark !== '' ? $remark : null,
            ]);

            $this->movementService->recordOrderMovement($order->fresh('lines'), ProductMovement::TYPE_CLOSED, $user, $remark);

            return [
                'order' => $order->fresh(),
                'generated_backorder_id' => $generatedOrder?->id,
                'old_status_id' => $oldStatusId,
            ];
        });

        return response()->json([
            'message' => $result['generated_backorder_id']
                ? "Order closed and backorder #{$result['generated_backorder_id']} created."
                : 'Order closed successfully.',
            'generated_backorder_id' => $result['generated_backorder_id'],
        ]);
    }

    /**
     * Cancel an order at any state (requires `order.cancel` permission).
     */
    public function cancelOrder(Request $request, Order $order): JsonResponse
    {
        $user = $request->user();
        $canCancel = $user && ($user->can('order.cancel') || (method_exists($user, 'isSuperUser') && $user->isSuperUser()));
        if (!$canCancel) {
            return response()->json(['message' => 'You do not have permission (order.cancel) to cancel this order.'], 403);
        }

        if ((int) $order->status_id === 8) {
            return response()->json(['message' => 'This order is already canceled.'], 422);
        }

        $validated = $request->validate([
            'cancel_reason' => ['required', 'string', 'max:2000'],
        ]);

        $reason = trim($validated['cancel_reason']);

        DB::transaction(function () use ($order, $user, $reason) {
            $oldStatusId = (int) $order->status_id;

            $order->update([
                'status_id' => 8,
                'is_scheduled' => false,
                'validator_remark' => $reason,
                'validated_by_user_id' => $user->id,
                'validated_at' => now(),
            ]);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user->id,
                'status_id' => 8,
                'content' => "Order canceled from status #{$oldStatusId}: {$reason}",
                'validator_remark' => $reason,
            ]);

            // Auto-close any open Todos linked to this canceled order
            $openRefs = $order->todoReferences()->with('todo.status')->get();
            $closedStatus = \App\Models\TodoStatus::where('status', 'like', '%close%')
                ->orWhere('status', 'like', '%complete%')
                ->orWhere('status', 'like', '%cancel%')
                ->first();

            foreach ($openRefs as $ref) {
                $todo = $ref->todo;
                if ($todo && !$todo->isClosed()) {
                    $todo->update([
                        'todo_status_id' => $closedStatus?->id ?? $todo->todo_status_id,
                        'closed_by_user_id' => $user->id,
                        'closed_at' => now(),
                        'closing_remark' => "Auto-closed: Order canceled ({$reason})",
                    ]);
                }
            }
        });

        return response()->json([
            'message' => 'Order canceled successfully.',
        ]);
    }

    /**
     * Manually activate a scheduled future reorder immediately.
     */
    public function activateScheduled(Request $request, Order $order): JsonResponse
    {
        if (!$order->is_scheduled) {
            return response()->json(['message' => 'Order is already active.'], 422);
        }

        $activated = $this->backorderService->activateScheduledOrder($order, $request->user());

        return response()->json([
            'message' => "Scheduled Order #{$activated->id} is now active.",
            'order_id' => $activated->id,
        ]);
    }

    /**
     * Attach an existing SupplierProduct to an Order / OrderLine (RequestedOrder).
     */
    public function attachRequestedSupplier(Request $request, Order $order): JsonResponse
    {
        $validated = $request->validate([
            'supplier_product_id' => ['required', 'exists:supplier_products,id'],
            'order_line_id' => ['nullable', 'exists:order_lines,id'],
        ]);

        $requested = RequestedOrder::firstOrCreate([
            'order_id' => $order->id,
            'order_line_id' => $validated['order_line_id'] ?? null,
            'supplier_product_id' => (int) $validated['supplier_product_id'],
        ]);

        return response()->json([
            'message' => 'Supplier option attached to order.',
            'requested_order' => $requested->load('supplierProduct.supplier:id,name'),
        ], 201);
    }

    /**
     * Remove an attached RequestedOrder quote from the order/line.
     */
    public function removeRequestedSupplier(Order $order, RequestedOrder $requestedOrder): JsonResponse
    {
        if ((int) $requestedOrder->order_id !== (int) $order->id) {
            abort(404);
        }

        $requestedOrder->delete();

        return response()->json([
            'message' => 'Supplier option removed.',
        ]);
    }

    /**
     * Create a new SupplierProduct (optionally linked to product_id) and attach it to the Order/Line.
     */
    public function createSupplierProduct(Request $request, Order $order): JsonResponse
    {
        $validated = $request->validate([
            'supplier_id' => ['required', 'exists:suppliers,id'],
            'product_id' => ['nullable', 'exists:products,id'],
            'order_line_id' => ['nullable', 'exists:order_lines,id'],
            'quality_id' => ['nullable', 'exists:qualities,id'],
            'design_id' => ['nullable', 'exists:designs,id'],
            'detail' => ['required', 'string', 'max:255'],
            'color' => ['nullable', 'string', 'max:100'],
            'weight' => ['required', 'numeric', 'min:0'],
            'weight_in_kpy' => ['nullable', 'string', 'max:100'],
            'youktwat' => ['nullable', 'numeric'],
            'youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'laukkha' => ['nullable', 'numeric'],
            'lead_time_days' => ['required', 'integer', 'min:1', 'max:365'],
            'min_ar_date' => ['nullable', 'date'],
            'max_ar_date' => ['nullable', 'date'],
            'product_remark' => ['nullable', 'string', 'max:1000'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $qualityId = $validated['quality_id'] ?? Quality::first()?->id;
        $designId = $validated['design_id'] ?? Design::first()?->id;
        $leadDays = (int) $validated['lead_time_days'];
        $estimatedDate = now()->addDays($leadDays)->toDateString();

        $sp = DB::transaction(function () use ($validated, $order, $qualityId, $designId, $leadDays, $estimatedDate) {
            $sp = SupplierProduct::create([
                'supplier_id' => $validated['supplier_id'],
                'product_id' => $validated['product_id'] ?? null,
                'quality_id' => $qualityId,
                'design_id' => $designId,
                'detail' => $validated['detail'],
                'color' => $validated['color'] ?? '',
                'weight' => $validated['weight'],
                'weight_in_kpy' => $validated['weight_in_kpy'] ?? '',
                'youktwat' => $validated['youktwat'] ?? 0,
                'youktwat_in_kpy' => $validated['youktwat_in_kpy'] ?? '',
                'laukkha' => $validated['laukkha'] ?? 0,
                'lead_time_days' => $leadDays,
                'min_ar_date' => $validated['min_ar_date'] ?? $estimatedDate,
                'max_ar_date' => $validated['max_ar_date'] ?? $estimatedDate,
                'product_remark' => $validated['product_remark'] ?? '',
                'remark' => $validated['remark'] ?? '',
            ]);

            if (($validated['youktwat'] ?? 0) > 0 || ($validated['laukkha'] ?? 0) > 0) {
                SupplierProductPriceHistory::create([
                    'supplier_product_id' => $sp->id,
                    'youktwat' => $validated['youktwat'] ?? 0,
                    'youktwat_in_kpy' => $validated['youktwat_in_kpy'] ?? '',
                    'laukkha' => $validated['laukkha'] ?? 0,
                ]);
            }

            RequestedOrder::create([
                'order_id' => $order->id,
                'order_line_id' => $validated['order_line_id'] ?? null,
                'supplier_product_id' => $sp->id,
            ]);

            return $sp;
        });

        return response()->json([
            'message' => 'Supplier product created and attached.',
            'supplier_product' => $sp->load('supplier:id,name'),
        ], 201);
    }

    /**
     * Select & save an ApprovedOrder for an Order / OrderLine (computes expected_arrival_date from to_order_date + max_ar_date).
     */
    public function approveSupplier(Request $request, Order $order): JsonResponse
    {
        $validated = $request->validate([
            'supplier_product_id' => ['required', 'exists:supplier_products,id'],
            'order_line_id' => ['nullable', 'exists:order_lines,id'],
            'to_order_date' => ['required', 'date'],
            'approve_note' => ['nullable', 'string', 'max:2000'],
        ]);

        $sp = SupplierProduct::findOrFail($validated['supplier_product_id']);
        $toOrderDate = Carbon::parse($validated['to_order_date']);

        if ($sp->lead_time_days !== null) {
            // Lead time starts when status changes to Ordered (Status 5); if already Ordered, compute from to_order_date
            $expectedArrival = (int) $order->status_id >= 5
                ? $toOrderDate->copy()->addDays(max(0, (int) $sp->lead_time_days))->toDateString()
                : null;
        } else {
            $rawAr = $sp->max_ar_date ?? $sp->min_ar_date;
            if ($rawAr && !is_numeric($rawAr)) {
                $expectedArrival = Carbon::parse($rawAr)->toDateString();
            } else {
                $leadDays = (int) ($rawAr ?? 0);
                $expectedArrival = $toOrderDate->copy()->addDays(max(0, $leadDays))->toDateString();
            }
        }

        $approved = ApprovedOrder::updateOrCreate(
            [
                'order_id' => $order->id,
                'order_line_id' => $validated['order_line_id'] ?? null,
            ],
            [
                'supplier_product_id' => $sp->id,
                'to_order_date' => $validated['to_order_date'],
                'expected_arrival_date' => $expectedArrival,
                'approve_note' => $validated['approve_note'] ?? '',
                'youktwat' => $sp->youktwat,
                'youktwat_in_kpy' => $sp->youktwat_in_kpy,
                'laukkha' => $sp->laukkha,
            ]
        );

        return response()->json([
            'message' => 'Approved supplier saved.',
            'approved_order' => $approved->load('supplierProduct.supplier:id,name'),
        ]);
    }

    /**
     * Atomically save staged supplier mapping changes for an OrderLine:
     * - Creates any new supplier quotes
     * - Updates edited supplier product details & logs SupplierProductPriceHistory
     * - Syncs requested_orders for this line
     * - Locks price snapshot (youktwat, youktwat_in_kpy, laukkha, approve_note) on approved_orders
     */
    public function syncSupplierMapping(Request $request, Order $order, OrderLine $line): JsonResponse
    {
        if ((int) $line->order_id !== (int) $order->id) {
            abort(404);
        }

        if ((int) $order->status_id >= 5 || in_array($line->line_status, ['ordered', 'arrived', 'closed', 'canceled'], true)) {
            return response()->json([
                'message' => 'Supplier mapping and price snapshot are locked once the order is Ordered.',
            ], 422);
        }

        $validated = $request->validate([
            'attached_supplier_product_ids' => ['nullable', 'array'],
            'attached_supplier_product_ids.*' => ['integer', 'exists:supplier_products,id'],
            'new_quotes' => ['nullable', 'array'],
            'new_quotes.*.temp_key' => ['required', 'string'],
            'new_quotes.*.supplier_id' => ['required', 'exists:suppliers,id'],
            'new_quotes.*.quality_id' => ['nullable', 'exists:qualities,id'],
            'new_quotes.*.design_id' => ['nullable', 'exists:designs,id'],
            'new_quotes.*.detail' => ['required', 'string', 'max:255'],
            'new_quotes.*.color' => ['nullable', 'string', 'max:100'],
            'new_quotes.*.weight' => ['required', 'numeric', 'min:0'],
            'new_quotes.*.weight_in_kpy' => ['nullable', 'string', 'max:100'],
            'new_quotes.*.youktwat' => ['nullable', 'numeric', 'min:0'],
            'new_quotes.*.youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'new_quotes.*.laukkha' => ['nullable', 'numeric', 'min:0'],
            'new_quotes.*.lead_time_days' => ['required', 'integer', 'min:1', 'max:365'],
            'new_quotes.*.remark' => ['nullable', 'string', 'max:1000'],
            'quote_updates' => ['nullable', 'array'],
            'quote_updates.*.supplier_product_id' => ['required', 'integer', 'exists:supplier_products,id'],
            'quote_updates.*.detail' => ['required', 'string', 'max:255'],
            'quote_updates.*.weight' => ['required', 'numeric', 'min:0'],
            'quote_updates.*.youktwat' => ['nullable', 'numeric', 'min:0'],
            'quote_updates.*.youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'quote_updates.*.laukkha' => ['nullable', 'numeric', 'min:0'],
            'quote_updates.*.lead_time_days' => ['nullable', 'integer', 'min:1', 'max:365'],
            'quote_updates.*.product_remark' => ['nullable', 'string', 'max:1000'],
            'approved' => ['nullable', 'array'],
            'approved.key' => ['required_with:approved', 'string'], // "sp:{id}" or "new:{temp_key}"
            'approved.to_order_date' => ['required_with:approved', 'date'],
            'approved.approve_note' => ['nullable', 'string', 'max:2000'],
            'approved.youktwat' => ['nullable', 'numeric', 'min:0'],
            'approved.youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'approved.laukkha' => ['nullable', 'numeric', 'min:0'],
        ]);

        $defaultQualityId = Quality::first()?->id;
        $defaultDesignId = Design::first()?->id;

        DB::transaction(function () use ($order, $line, $validated, $defaultQualityId, $defaultDesignId) {
            $tempKeyToSpId = [];

            // 1. Create any newly staged quotes
            foreach ($validated['new_quotes'] ?? [] as $nq) {
                $leadDays = (int) $nq['lead_time_days'];
                $estDate = now()->addDays($leadDays)->toDateString();

                $sp = SupplierProduct::create([
                    'supplier_id' => (int) $nq['supplier_id'],
                    'product_id' => $line->product_id,
                    'quality_id' => $nq['quality_id'] ?? $defaultQualityId,
                    'design_id' => $nq['design_id'] ?? $defaultDesignId,
                    'detail' => $nq['detail'],
                    'color' => $nq['color'] ?? '',
                    'weight' => $nq['weight'],
                    'weight_in_kpy' => $nq['weight_in_kpy'] ?? '',
                    'youktwat' => $nq['youktwat'] ?? 0,
                    'youktwat_in_kpy' => $nq['youktwat_in_kpy'] ?? '',
                    'laukkha' => $nq['laukkha'] ?? 0,
                    'lead_time_days' => $leadDays,
                    'min_ar_date' => $estDate,
                    'max_ar_date' => $estDate,
                    'product_remark' => $nq['remark'] ?? '',
                    'remark' => $nq['remark'] ?? '',
                ]);

                if (($nq['youktwat'] ?? 0) > 0 || ($nq['laukkha'] ?? 0) > 0) {
                    SupplierProductPriceHistory::create([
                        'supplier_product_id' => $sp->id,
                        'youktwat' => $nq['youktwat'] ?? 0,
                        'youktwat_in_kpy' => $nq['youktwat_in_kpy'] ?? '',
                        'laukkha' => $nq['laukkha'] ?? 0,
                    ]);
                }

                $tempKeyToSpId[$nq['temp_key']] = $sp->id;
            }

            // 2. Apply any edited supplier product details + log price history if price changed
            foreach ($validated['quote_updates'] ?? [] as $upd) {
                $sp = SupplierProduct::find($upd['supplier_product_id']);
                if (!$sp) {
                    continue;
                }
                $newYouktwat = (float) ($upd['youktwat'] ?? 0);
                $newLaukkha = (float) ($upd['laukkha'] ?? 0);
                $priceChanged = $newYouktwat !== (float) $sp->youktwat || $newLaukkha !== (float) $sp->laukkha;

                $sp->update([
                    'detail' => $upd['detail'],
                    'weight' => $upd['weight'],
                    'youktwat' => $newYouktwat,
                    'youktwat_in_kpy' => $upd['youktwat_in_kpy'] ?? $sp->youktwat_in_kpy,
                    'laukkha' => $newLaukkha,
                    'lead_time_days' => !empty($upd['lead_time_days']) ? (int) $upd['lead_time_days'] : $sp->lead_time_days,
                    'product_remark' => $upd['product_remark'] ?? $sp->product_remark,
                ]);

                if ($priceChanged) {
                    SupplierProductPriceHistory::create([
                        'supplier_product_id' => $sp->id,
                        'youktwat' => $newYouktwat,
                        'youktwat_in_kpy' => $upd['youktwat_in_kpy'] ?? $sp->youktwat_in_kpy ?? '',
                        'laukkha' => $newLaukkha,
                    ]);
                }
            }

            // 3. Sync requested_orders for this line
            $finalSpIds = collect($validated['attached_supplier_product_ids'] ?? [])
                ->map(fn ($id) => (int) $id)
                ->merge(array_values($tempKeyToSpId))
                ->unique()
                ->values()
                ->all();

            RequestedOrder::where('order_id', $order->id)
                ->where('order_line_id', $line->id)
                ->whereNotIn('supplier_product_id', $finalSpIds ?: [0])
                ->delete();

            foreach ($finalSpIds as $spId) {
                RequestedOrder::firstOrCreate([
                    'order_id' => $order->id,
                    'order_line_id' => $line->id,
                    'supplier_product_id' => $spId,
                ]);
            }

            // 4. Save locked price snapshot on ApprovedOrder (or remove if unselected)
            $approvedInput = $validated['approved'] ?? null;
            if ($approvedInput && !empty($approvedInput['key'])) {
                $key = (string) $approvedInput['key'];
                $approvedSpId = null;
                if (str_starts_with($key, 'sp:')) {
                    $approvedSpId = (int) substr($key, 3);
                } elseif (str_starts_with($key, 'new:')) {
                    $approvedSpId = $tempKeyToSpId[substr($key, 4)] ?? null;
                }

                if ($approvedSpId && ($sp = SupplierProduct::find($approvedSpId))) {
                    $toOrderDate = Carbon::parse($approvedInput['to_order_date']);
                    $expectedArrival = null;
                    if ($sp->lead_time_days === null) {
                        $rawAr = $sp->max_ar_date ?? $sp->min_ar_date;
                        if ($rawAr && !is_numeric($rawAr)) {
                            $expectedArrival = Carbon::parse($rawAr)->toDateString();
                        }
                    }

                    ApprovedOrder::updateOrCreate(
                        [
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                        ],
                        [
                            'supplier_product_id' => $sp->id,
                            'to_order_date' => $toOrderDate->toDateString(),
                            'expected_arrival_date' => $expectedArrival,
                            'approve_note' => $approvedInput['approve_note'] ?? '',
                            // Locked price snapshot preserved for this order's history
                            'youktwat' => $approvedInput['youktwat'] ?? $sp->youktwat ?? 0,
                            'youktwat_in_kpy' => $approvedInput['youktwat_in_kpy'] ?? $sp->youktwat_in_kpy ?? '',
                            'laukkha' => $approvedInput['laukkha'] ?? $sp->laukkha ?? 0,
                        ]
                    );
                }
            } else {
                ApprovedOrder::where('order_id', $order->id)
                    ->where('order_line_id', $line->id)
                    ->delete();
            }
        });

        return response()->json([
            'message' => 'Supplier mapping & locked price snapshot saved.',
        ]);
    }
}
