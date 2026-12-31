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
use App\Models\ProductMovement;
use App\Models\ProductSupplierOrderHistory;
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
use Illuminate\Validation\ValidationException;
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
        $canViewSupplierInfo = $this->canUserViewSupplierInfo($user);

        $relations = [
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
            'lines.product:id,source_product_key,odoo_reference,product_name,item_name,length,image_path,details,category,gold_type',
            'lines.supplierPurchaseOrder:id,spo_number,status,expected_arrival_date',
            'lines.arrivalMappings.arrivalLine.arrival:id,arrival_number,arrival_date',
            'lines.qtyHistories.changedBy:id,name',
            'lines.qtyHistories.approvedBy:id,name',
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
        ];

        if ($canViewSupplierInfo) {
            array_push(
                $relations,
                'lines.requestedOrders.supplierProduct.supplier:id,name',
                'lines.approvedOrder.supplierProduct.supplier:id,name',
                'lines.supplierPurchaseOrder:id,spo_number,status,expected_arrival_date',
                'requestedOrder.supplierProduct.supplier:id,name',
                'approvedOrders.supplierProduct.supplier:id,name',
            );
        }

        $order->load($relations);

        // Resolve global Todo context (full TaskDetailModal payload + rule metadata)
        $todoId = $request->query('todo_id');
        $todoContext = $this->todoModuleContext->resolveForModel(
            $order,
            $user,
            $todoId ? (int) $todoId : null
        );

        // Only retrieve supplier & supplier product catalog when user has permission to view supplier info
        $supplierProducts = [];
        $suppliers = [];
        if ($canViewSupplierInfo) {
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

            $suppliers = Supplier::orderBy('name')->get(['id', 'name']);
        }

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
            $nextStatusPermission &&
            $user->can($nextStatusPermission)
        );
        $directEditableFields = $this->resolveDirectEditableFields($order, $user, $hasOpenTodo);
        $canMapSupplier = $canViewSupplierInfo && $this->canUserMapSupplier($order, $user, $hasOpenTodo, $todoContext['activeTodo'] ?? null);

        // Next order in default list sort order (id DESC) as fallback when opened directly
        $nextOrderId = Order::query()
            ->when(!$order->is_scheduled, fn ($q) => $q->activeOrders())
            ->where('id', '<', $order->id)
            ->orderByDesc('id')
            ->value('id');

        return Inertia::render('Orders/OrderDetail', [
            'order' => $order,
            'nextOrderId' => $nextOrderId ? (int) $nextOrderId : null,
            'statuses' => Status::orderBy('id')->get(['id', 'name']),
            'activeTodo' => $todoContext['activeTodo'],
            'activeTodoTask' => $todoContext['activeTodoTask'],
            'todoStatuses' => $todoContext['todoStatuses'],
            'hasOpenTodo' => $hasOpenTodo,
            'nextStatusId' => $nextStatusId,
            'nextStatusPermission' => $nextStatusPermission,
            'canAdvanceDirectly' => $canAdvanceDirectly,
            'directEditableFields' => $directEditableFields,
            'canViewSupplierInfo' => $canViewSupplierInfo,
            'canMapSupplier' => $canMapSupplier,
            'canCancelOrder' => (bool) ($user && $user->can('order.cancel')),
            'canCancelLine' => (bool) (
                $currentStatusId === 1
                && $user
                && ($user->can('order.cancel') || $user->can('order.draft') || $user->can('order.confirm'))
            ),
            'suppliers' => $suppliers,
            'qualities' => $canViewSupplierInfo ? Quality::orderBy('name')->get(['id', 'name']) : [],
            'designs' => $canViewSupplierInfo ? Design::orderBy('name')->get(['id', 'name']) : [],
            'supplierProducts' => $supplierProducts,
            'products' => Product::pickupList(250),
            'productFilterOptions' => Product::filterOptions(),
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

        if (!$user || !$requiredPerm || !$user->can($requiredPerm)) {
            abort(403, "Permission '{$requiredPerm}' is required to advance to this state.");
        }

        // Enforce supplier mapping gates on Status 2 -> 3 (quotes) and Status 3 -> 4 (approved supplier)
        if ($oldStatusId === 2 && $order->lines->isNotEmpty()) {
            $activeLines = $order->lines->filter(
                fn (OrderLine $l) => !in_array($l->line_status, ['canceled', 'closed'], true)
            );
            $allMapped = $activeLines->every(
                fn (OrderLine $l) => $l->approvedOrder !== null || $l->requestedOrders->isNotEmpty()
            );
            if ($activeLines->isNotEmpty() && !$allMapped) {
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
            'proposed_changes' => ['nullable', 'array'],
            'proposed_changes.header' => ['nullable', 'array'],
            'proposed_changes.lines' => ['nullable', 'array'],
        ]);
        $remark = trim((string) ($validated['remark'] ?? ''));
        $proposedChanges = is_array($validated['proposed_changes'] ?? null) ? $validated['proposed_changes'] : [];
        $allowedFields = $this->resolveDirectEditableFields($order, $user, false);

        DB::transaction(function () use ($order, $oldStatusId, $targetStatusId, $user, $remark, $proposedChanges, $allowedFields) {
            if (!empty($proposedChanges)) {
                $this->applyDirectChanges($order, $proposedChanges, $allowedFields, $user, $remark !== '' ? $remark : null);
            }

            if ($oldStatusId === 2 && $targetStatusId === 3) {
                foreach ($order->lines as $activeLine) {
                    if (!in_array($activeLine->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed', 'canceled'], true)) {
                        $activeLine->update(['line_status' => 'requested']);
                    }
                }
            }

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
     * Save inline value changes directly when NO open Todo exists, governed by user permissions.
     */
    public function updateValues(Request $request, Order $order): JsonResponse
    {
        $user = $request->user();
        $order->load(['lines', 'todoReferences.todo.status']);

        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        if ($hasOpenTodo) {
            return response()->json([
                'message' => 'This order has an active Todo task. Please submit changes through the assigned Todo.',
            ], 422);
        }

        $allowedFields = $this->resolveDirectEditableFields($order, $user, false);
        if (empty($allowedFields)) {
            abort(403, 'You do not have permission to edit values for this order at its current stage.');
        }

        $validated = $request->validate([
            'proposed_changes' => ['required', 'array'],
            'proposed_changes.header' => ['nullable', 'array'],
            'proposed_changes.lines' => ['nullable', 'array'],
            'remark' => ['nullable', 'string', 'max:2000'],
        ]);

        $remark = trim((string) ($validated['remark'] ?? ''));

        DB::transaction(function () use ($order, $validated, $allowedFields, $user, $remark) {
            $this->applyDirectChanges($order, $validated['proposed_changes'], $allowedFields, $user, $remark !== '' ? $remark : null);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user->id,
                'status_id' => (int) $order->status_id,
                'content' => "Order values updated by {$user->name}.",
                'validator_remark' => $remark !== '' ? $remark : null,
            ]);
        });

        return response()->json([
            'message' => 'Order values updated.',
        ]);
    }

    /**
     * Determine which fields a user may directly edit when NO open Todo exists, based on user permissions.
     *
     * @return array<int, string>
     */
    protected function resolveDirectEditableFields(Order $order, ?User $user, bool $hasOpenTodo): array
    {
        if ($hasOpenTodo || $order->is_scheduled || !$user) {
            return [];
        }

        $statusId = (int) $order->status_id;
        if ($statusId < 1 || $statusId >= 7) {
            return [];
        }

        return match ($statusId) {
            1 => $user->can('order.confirm')
                ? ['counter_stock', 'sell_rate', 'confirmed_qty', 'note']
                : ($user->can('order.draft') ? ['counter_stock', 'sell_rate', 'note'] : []),
            2 => $user->can('order.request')
                ? ['counter_stock', 'sell_rate', 'confirmed_qty', 'note']
                : [],
            3 => $user->can('order.approve')
                ? ['approved_qty', 'note']
                : [],
            4 => $user->can('order.ordered')
                ? ['note']
                : [],
            5 => $user->can('order.arrive')
                ? ['arrived_qty', 'return_qty', 'note']
                : [],
            6 => $user->can('order.close')
                ? ['closed_qty', 'note']
                : [],
            default => [],
        };
    }

    /**
     * Validate and apply direct header/line value changes with OrderLineQtyHistory audit trail.
     */
    protected function applyDirectChanges(
        Order $order,
        array $proposedChanges,
        array $allowedFields,
        User $user,
        ?string $remark = null
    ): void {
        foreach (array_keys($proposedChanges['header'] ?? []) as $field) {
            if (!in_array($field, $allowedFields, true)) {
                throw ValidationException::withMessages([
                    "proposed_changes.header.{$field}" => "You do not have permission to edit '{$field}' at this stage.",
                ]);
            }
        }

        foreach (($proposedChanges['lines'] ?? []) as $lineId => $fields) {
            if (!is_array($fields)) {
                continue;
            }
            foreach (array_keys($fields) as $field) {
                if (!in_array($field, $allowedFields, true)) {
                    throw ValidationException::withMessages([
                        "proposed_changes.lines.{$lineId}.{$field}" => "You do not have permission to edit '{$field}' at this stage.",
                    ]);
                }
            }
        }

        if (!empty($proposedChanges['header']) && is_array($proposedChanges['header'])) {
            $allowedHeader = array_intersect_key($proposedChanges['header'], array_flip(['note']));
            if (!empty($allowedHeader)) {
                $order->update($allowedHeader);
            }
        }

        if (!empty($proposedChanges['lines']) && is_array($proposedChanges['lines'])) {
            $lines = $order->lines()->get()->keyBy('id');
            $qtyStageMap = [
                'confirmed_qty' => 'confirmed',
                'approved_qty' => 'approved',
                'arrived_qty' => 'arrived',
                'return_qty' => 'returned',
                'closed_qty' => 'closed',
            ];

            foreach ($proposedChanges['lines'] as $lineId => $fields) {
                /** @var OrderLine|null $line */
                $line = $lines->get((int) $lineId);
                if (!$line || !is_array($fields)) {
                    continue;
                }

                foreach ($fields as $field => $value) {
                    if ($value === '' && in_array($field, ['size_min', 'size_max', 'product_detail', 'note'], true)) {
                        $value = null;
                    }

                    if (isset($qtyStageMap[$field])) {
                        $oldVal = $line->{$field};
                        $newVal = (int) $value;
                        if ($oldVal !== $newVal) {
                            $line->{$field} = $newVal;
                            OrderLineQtyHistory::create([
                                'order_line_id' => $line->id,
                                'stage' => $qtyStageMap[$field],
                                'old_qty' => $oldVal,
                                'new_qty' => $newVal,
                                'diff_qty' => $newVal - (int) ($oldVal ?? 0),
                                'changed_by_user_id' => $user->id,
                                'approved_by_user_id' => $user->id,
                                'remark' => $remark ?: "Updated directly by {$user->name}",
                            ]);
                        }
                    } else {
                        $line->{$field} = $value;
                    }
                }

                $line->syncEffectiveQty();
                $line->save();
            }

            $order->update([
                'qty' => (int) $order->lines()->sum('qty'),
            ]);
        }
    }

    /**
     * Close an order directly (Status 7) with arrival shortfall choice:
     * generate_shortfall_order = true -> auto-generates new Draft backorder for diff qty
     * generate_shortfall_order = false -> closes without generating
     */
    public function closeOrder(Request $request, Order $order): JsonResponse
    {
        $user = $request->user();
        $order->load(['todoReferences.todo.status']);

        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        if ($hasOpenTodo) {
            return response()->json([
                'message' => 'This order has an active Todo task. Please complete the assigned Todo to close this order.',
            ], 422);
        }

        if (!$user || !$user->can('order.close')) {
            abort(403, "Permission 'order.close' is required to close this order.");
        }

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
            'proposed_changes' => ['nullable', 'array'],
        ]);

        $remark = trim((string) ($validated['remark'] ?? ''));

        $result = DB::transaction(function () use ($order, $validated, $user, $remark) {
            if (!empty($validated['proposed_changes']['header']['note'])) {
                $order->update(['note' => $validated['proposed_changes']['header']['note']]);
            }

            $order->load('lines');
            $shortfalls = [];

            foreach ($order->lines as $line) {
                $proposedClosed = $validated['proposed_changes']['lines'][$line->id]['closed_qty'] ?? null;
                $closedQty = isset($validated['closed_qtys'][$line->id])
                    ? (int) $validated['closed_qtys'][$line->id]
                    : ($proposedClosed !== null && $proposedClosed !== ''
                        ? (int) $proposedClosed
                        : (int) ($line->arrived_qty > 0 ? $line->arrived_qty : $line->effectiveQty()));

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
        $canCancel = $user && $user->can('order.cancel');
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
     * Cancel a single OrderLine inside a PO (allowed when PO is New #1 or Confirmed #2).
     * If all lines of the PO become canceled, the parent PO is automatically marked Canceled (#8).
     */
    public function cancelLine(Request $request, Order $order, OrderLine $line): JsonResponse
    {
        if ((int) $line->order_id !== (int) $order->id) {
            abort(404, 'Order line does not belong to this order.');
        }

        $user = $request->user();
        $statusId = (int) $order->status_id;

        $canCancelLine = (bool) (
            $user && (
                $user->can('order.cancel')
                || ($statusId === 1 && ($user->can('order.draft') || $user->can('order.confirm')))
                || ($statusId === 2 && ($user->can('order.request') || $user->can('order.confirm')))
            )
        );

        if (!$canCancelLine) {
            return response()->json([
                'message' => 'You do not have permission to cancel this order line.',
            ], 403);
        }

        if (!in_array($statusId, [1, 2], true)) {
            return response()->json([
                'message' => 'Individual order lines can only be canceled when the order is in New or Confirmed status.',
            ], 422);
        }

        if ($line->line_status === 'canceled') {
            return response()->json([
                'message' => 'This order line is already canceled.',
            ], 422);
        }

        if ($line->line_status === 'closed') {
            return response()->json([
                'message' => 'Closed order lines cannot be canceled.',
            ], 422);
        }

        $validated = $request->validate([
            'cancel_reason' => ['nullable', 'string', 'max:1000'],
        ]);
        $reason = trim((string) ($validated['cancel_reason'] ?? ''));

        $orderCanceled = false;
        $orderTransitioned = false;
        $newStatusId = $statusId;

        DB::transaction(function () use ($order, $line, $user, $reason, $statusId, &$orderCanceled, &$orderTransitioned, &$newStatusId) {
            $oldQty = $line->effectiveQty();
            $productLabel = $line->product_name_snapshot ?: ($line->product?->product_name ?: "Line #{$line->id}");

            $nextNote = $line->note;
            if ($reason !== '') {
                $nextNote = $nextNote ? "{$nextNote} | Canceled: {$reason}" : "Canceled: {$reason}";
            }

            $line->update([
                'line_status' => 'canceled',
                'note' => $nextNote,
            ]);

            OrderLineQtyHistory::create([
                'order_line_id' => $line->id,
                'stage' => 'canceled',
                'old_qty' => $oldQty,
                'new_qty' => 0,
                'diff_qty' => -$oldQty,
                'changed_by_user_id' => $user?->id,
                'remark' => 'Line canceled' . ($reason !== '' ? ": {$reason}" : ''),
            ]);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user?->id,
                'status_id' => $statusId,
                'content' => "Order line ({$productLabel}) canceled by {$user->name}" . ($reason !== '' ? ": {$reason}" : '.'),
                'validator_remark' => $reason !== '' ? $reason : null,
            ]);

            // If all lines of this PO are now canceled, cancel the parent PO automatically
            $order->load('lines');
            $allLinesCanceled = $order->lines->isNotEmpty()
                && $order->lines->every(fn (OrderLine $l) => $l->line_status === 'canceled');

            if ($allLinesCanceled) {
                $orderCanceled = true;
                $orderReason = $reason !== '' ? "All lines canceled ({$reason})" : 'All order lines canceled.';

                $order->update([
                    'status_id' => 8,
                    'is_scheduled' => false,
                    'validator_remark' => $orderReason,
                    'validated_by_user_id' => $user?->id,
                    'validated_at' => now(),
                ]);

                OrderHistory::create([
                    'order_id' => $order->id,
                    'user_id' => $user?->id,
                    'status_id' => 8,
                    'content' => 'Order automatically canceled because all lines were canceled.',
                    'validator_remark' => $orderReason,
                ]);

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
                            'closed_by_user_id' => $user?->id,
                            'closed_at' => now(),
                            'closing_remark' => "Auto-closed: {$orderReason}",
                        ]);
                    }
                }
            } elseif ($statusId === 2) {
                $remainingActive = $order->lines->filter(fn (OrderLine $l) => $l->line_status !== 'canceled');
                $allRemainingRequestedOrBeyond = $remainingActive->isNotEmpty()
                    && $remainingActive->every(
                        fn (OrderLine $l) => in_array($l->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed'], true)
                    );

                if ($allRemainingRequestedOrBeyond) {
                    $hasOpenTodo = $order->todoReferences()
                        ->with('todo.status')
                        ->get()
                        ->pluck('todo')
                        ->contains(fn ($t) => $t && !$t->isClosed());

                    if (!$hasOpenTodo) {
                        $allRemainingApprovedOrBeyond = $remainingActive->every(
                            fn (OrderLine $l) => in_array($l->line_status, ['approved', 'ordered', 'arrived', 'closed'], true)
                        );
                        $targetStatusId = $allRemainingApprovedOrBeyond ? 4 : 3;
                        $targetLabel = $targetStatusId === 4 ? 'Approved' : 'Requested';

                        $order->update([
                            'status_id' => $targetStatusId,
                            'validated_by_user_id' => $user?->id,
                            'validated_at' => now(),
                        ]);

                        OrderHistory::create([
                            'order_id' => $order->id,
                            'user_id' => $user?->id,
                            'status_id' => $targetStatusId,
                            'content' => "Remaining lines are already requested. Status changed from #2 to #{$targetStatusId} ({$targetLabel}) by {$user->name} after line cancellation.",
                            'validator_remark' => $reason !== '' ? $reason : null,
                        ]);

                        $this->ruleEngine->triggerForModel(
                            $order->fresh(),
                            'state_change',
                            [
                                'from_status_id' => 2,
                                'to_status_id' => $targetStatusId,
                                'status_id' => $targetStatusId,
                            ],
                            $user
                        );

                        $orderTransitioned = true;
                        $newStatusId = $targetStatusId;
                    }
                }
            }
        });

        $message = $orderCanceled
            ? 'Order line canceled. All lines were canceled, so the order has been marked Canceled.'
            : ($orderTransitioned
                ? ($newStatusId === 4
                    ? 'Order line canceled. Remaining lines are approved, so the order moved to Approved.'
                    : 'Order line canceled. Remaining lines are requested, so the order moved to Requested.')
                : 'Order line has been canceled.');

        return response()->json([
            'message' => $message,
            'order_canceled' => $orderCanceled,
            'order_transitioned' => $orderTransitioned,
            'new_status_id' => $newStatusId,
            'line_id' => $line->id,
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
     * Only users with order.request, order.approve, order.ordered, or order.arrive
     * may retrieve or view supplier information on orders (strictly via Spatie permissions, never positions table).
     */
    protected function canUserViewSupplierInfo(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        return $user->can('order.request')
            || $user->can('order.approve')
            || $user->can('order.ordered')
            || $user->can('order.arrive');
    }

    /**
     * Check whether the user is allowed to map suppliers to order lines.
     * Allowed for: `order.request` permission, `order.approve` (at Status 3),
     * or the active Todo's resolver/approver when an open Todo exists (and user can view supplier info).
     */
    protected function canUserMapSupplier(Order $order, ?User $user, bool $hasOpenTodo, ?array $activeTodo = null): bool
    {
        if (!$user || $order->is_scheduled || (int) $order->status_id >= 5) {
            return false;
        }

        if (!$this->canUserViewSupplierInfo($user)) {
            return false;
        }

        if ($user->can('order.request')) {
            return true;
        }

        if ((int) $order->status_id === 3 && $user->can('order.approve')) {
            return true;
        }

        if ($hasOpenTodo && $activeTodo && empty($activeTodo['is_closed'])) {
            if (!empty($activeTodo['is_resolver']) || !empty($activeTodo['can_approve'])) {
                return true;
            }
        }

        return false;
    }

    protected function authorizeSupplierMapping(Request $request, Order $order): void
    {
        $user = $request->user();
        $order->loadMissing('todoReferences.todo.status');
        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        $activeTodo = $hasOpenTodo
            ? ($this->todoModuleContext->resolveForModel($order, $user)['activeTodo'] ?? null)
            : null;

        if (!$this->canUserMapSupplier($order, $user, $hasOpenTodo, $activeTodo)) {
            abort(403, "Permission 'order.request' is required to map suppliers to order lines.");
        }
    }

    /**
     * Attach an existing SupplierProduct to an Order / OrderLine (RequestedOrder).
     */
    public function attachRequestedSupplier(Request $request, Order $order): JsonResponse
    {
        $this->authorizeSupplierMapping($request, $order);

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
    public function removeRequestedSupplier(Request $request, Order $order, RequestedOrder $requestedOrder): JsonResponse
    {
        $this->authorizeSupplierMapping($request, $order);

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
        $this->authorizeSupplierMapping($request, $order);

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
        $this->authorizeSupplierMapping($request, $order);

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

        $orderLine = !empty($validated['order_line_id'])
            ? OrderLine::find((int) $validated['order_line_id'])
            : $order->lines()->first();

        $approved = ApprovedOrder::updateOrCreate(
            [
                'order_id' => $order->id,
                'order_line_id' => $validated['order_line_id'] ?? null,
            ],
            [
                'product_id' => $orderLine?->product_id ?? $sp->product_id,
                'supplier_product_id' => $sp->id,
                'to_order_date' => $validated['to_order_date'],
                'expected_arrival_date' => $expectedArrival,
                'approve_note' => $validated['approve_note'] ?? '',
                'youktwat' => $sp->youktwat,
                'youktwat_in_kpy' => $sp->youktwat_in_kpy,
                'laukkha' => $sp->laukkha,
            ]
        );

        if ($orderLine) {
            ProductSupplierOrderHistory::recordForApproval(
                $orderLine,
                $sp,
                $approved,
                $request->user(),
                null,
                $validated['approve_note'] ?? ''
            );
        }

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
        $this->authorizeSupplierMapping($request, $order);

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
            'new_quotes.*.weight' => ['nullable', 'numeric', 'min:0'],
            'new_quotes.*.weight_in_kpy' => ['nullable', 'string', 'max:100'],
            'new_quotes.*.youktwat' => ['nullable', 'numeric', 'min:0'],
            'new_quotes.*.youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'new_quotes.*.laukkha' => ['nullable', 'numeric', 'min:0'],
            'new_quotes.*.lead_time_days' => ['required', 'integer', 'min:1', 'max:365'],
            'new_quotes.*.remark' => ['nullable', 'string', 'max:1000'],
            'quote_updates' => ['nullable', 'array'],
            'quote_updates.*.supplier_product_id' => ['required', 'integer', 'exists:supplier_products,id'],
            'quote_updates.*.detail' => ['required', 'string', 'max:255'],
            'quote_updates.*.weight' => ['nullable', 'numeric', 'min:0'],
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
        $actor = $request->user();

        DB::transaction(function () use ($order, $line, $validated, $defaultQualityId, $defaultDesignId, $actor) {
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
                    'weight' => $nq['weight'] ?? ($line->weight_min ?? 0),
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
                    'weight' => array_key_exists('weight', $upd) && $upd['weight'] !== null ? $upd['weight'] : $sp->weight,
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

                    $approvedOrder = ApprovedOrder::updateOrCreate(
                        [
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                        ],
                        [
                            'product_id' => $line->product_id ?? $sp->product_id,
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

                    ProductSupplierOrderHistory::recordForApproval(
                        $line,
                        $sp,
                        $approvedOrder,
                        $actor,
                        null,
                        $approvedInput['approve_note'] ?? ''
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

    /**
     * Assign or replace a Product on an unlinked or legacy placeholder OrderLine.
     */
    public function assignLineProduct(Request $request, Order $order, OrderLine $line): JsonResponse
    {
        if ((int) $line->order_id !== (int) $order->id) {
            abort(404);
        }

        $line->loadMissing('product:id,source_product_key,odoo_reference,product_name');

        $isLegacyOrUnlinked = $line->product_id === null
            || $line->product?->source_product_key === 'LEGACY-UNMAPPED'
            || $line->product?->odoo_reference === 'LEGACY'
            || empty($line->odoo_reference_snapshot);

        if (!$isLegacyOrUnlinked) {
            return response()->json([
                'message' => 'This order line already has a catalog product assigned.',
            ], 422);
        }

        if (in_array((int) $order->status_id, [7, 8], true)) {
            return response()->json([
                'message' => 'Cannot assign product to a closed or canceled order.',
            ], 422);
        }

        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'exists:products,id'],
            'product_detail' => ['nullable', 'string', 'max:255'],
        ]);

        $product = Product::findOrFail((int) $validated['product_id']);
        $detail = isset($validated['product_detail']) ? trim((string) $validated['product_detail']) : '';
        $user = $request->user();

        DB::transaction(function () use ($order, $line, $product, $detail, $user) {
            $oldName = $line->product_name_snapshot ?: 'Unlinked';

            if ($detail !== '') {
                $product->appendDetailOption($detail);
            }

            $line->update([
                'product_id' => $product->id,
                'odoo_reference_snapshot' => $product->odoo_reference,
                'product_name_snapshot' => $product->product_name,
                'product_detail' => $detail !== '' ? $detail : null,
            ]);

            $refPrefix = $product->odoo_reference ? "[{$product->odoo_reference}] " : '';
            $detailSuffix = $detail !== '' ? " (Detail: {$detail})" : '';
            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user?->id,
                'status_id' => (int) $order->status_id,
                'content' => "Assigned product {$refPrefix}{$product->product_name}{$detailSuffix} to Line #{$line->id} (was: {$oldName}).",
            ]);
        });

        return response()->json([
            'message' => "Assigned {$product->product_name} to Line #{$line->id}.",
            'line' => $line->fresh('product:id,odoo_reference,product_name,length,image_path,details,category,gold_type'),
        ]);
    }
}
