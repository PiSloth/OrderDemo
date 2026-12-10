<?php

namespace App\Services\Todo;

use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\ProductMovement;
use App\Models\TaskComment;
use App\Models\TaskNotification;
use App\Models\TodoCreationRule;
use App\Models\TodoList;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Order\OrderBackorderService;
use App\Services\Order\ProductMovementService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class TodoRuleCompletionService
{
    public function __construct(
        protected TodoScopeResolver $scopeResolver,
        protected TodoRuleEngineService $ruleEngine,
        protected OrderBackorderService $backorderService,
        protected ProductMovementService $movementService,
    ) {}

    /**
     * Handle closing a rule-linked Todo task (either direct close with skip_approval or approval request).
     *
     * @param TodoList $task
     * @param User $actor
     * @param array<string, mixed> $payload
     *   - remark?: string
     *   - skip_approval?: bool
     *   - proposed_changes?: array{header?: array<string, mixed>, lines?: array<int|string, array<string, mixed>>}
     *   - generate_shortfall_order?: bool
     * @return array<string, mixed>
     */
    public function submitClose(TodoList $task, User $actor, array $payload): array
    {
        $rule = $task->creationRule;
        $remark = trim((string) ($payload['remark'] ?? ''));
        $proposedChanges = $payload['proposed_changes'] ?? [];

        if ($remark === '') {
            throw ValidationException::withMessages([
                'remark' => ['Closing / Validator remark is required.'],
            ]);
        }

        // 1. Validate proposed changes strictly against live rule editable_fields
        if (!empty($proposedChanges)) {
            $this->assertEditableFieldsAllowed($rule, $proposedChanges);
        }

        // 2. Determine whether skip approval is permitted and requested
        $allowSkip = (bool) ($rule?->allow_skip_approval ?? false);
        $wantsSkip = (array_key_exists('skip_approval', $payload) && $payload['skip_approval'] !== null)
            ? (bool) $payload['skip_approval']
            : $allowSkip;
        $canDirectClose = $allowSkip && $wantsSkip;

        // 3. Compute any qty diffs for approval display (e.g. confirmed_qty vs approved_qty)
        $reference = $this->resolveReferenceModel($task);
        $qtyDiffs = ($reference instanceof Order)
            ? $this->computeProposedQtyDiffs($reference, $proposedChanges)
            : [];

        if ($canDirectClose) {
            return DB::transaction(function () use ($task, $actor, $rule, $remark, $proposedChanges, $payload, $reference) {
                if ($reference instanceof Order && !empty($proposedChanges)) {
                    $this->applyChangesToOrder($reference, $proposedChanges, $actor, null, $task, $remark);
                }

                $closingStatus = $this->resolveClosingStatus($task);

                $task->update([
                    'todo_status_id' => $closingStatus->id,
                    'closed_by_user_id' => $actor->id,
                    'closed_at' => now(),
                    'skip_approval' => true,
                    'proposed_changes' => !empty($proposedChanges) ? $proposedChanges : $task->proposed_changes,
                    'closing_remark' => $remark ?: $task->closing_remark,
                ]);

                $generatedBackorder = null;
                $isClosingOrder = $reference instanceof Order
                    && ((int) $reference->status_id === 6 || (int) ($rule?->target_status_id) === 7);

                if ($isClosingOrder && !empty($payload['generate_shortfall_order'])) {
                    $shortfalls = $this->computeArrivalShortfalls($reference->fresh('lines'));
                    if (!empty($shortfalls)) {
                        $scheduleMode = $payload['shortfall_schedule_mode'] ?? 'now';
                        $scheduledDate = $payload['shortfall_scheduled_date'] ?? null;

                        if ($scheduleMode === 'custom' && !empty($scheduledDate)) {
                            $generatedBackorder = $this->backorderService->createScheduledReorder(
                                $reference,
                                $shortfalls,
                                $actor,
                                14,
                                'arrival_shortfall',
                                \Carbon\Carbon::parse($scheduledDate)
                            );
                            $reference->update(['shortfall_action' => 'scheduled_reorder']);
                        } else {
                            $generatedBackorder = $this->backorderService->createImmediateBackorder(
                                $reference,
                                $shortfalls,
                                $actor,
                                'arrival_shortfall'
                            );
                            $reference->update(['shortfall_action' => 'auto_generated']);
                        }
                    }
                } elseif ($isClosingOrder && array_key_exists('generate_shortfall_order', $payload) && $payload['generate_shortfall_order'] === false) {
                    $reference->update(['shortfall_action' => 'closed_without_reorder']);
                }

                $transitionResult = $this->evaluateBatchAndTransition($task->fresh(), $actor, $remark);

                return [
                    'mode' => 'closed',
                    'task' => $task->fresh(),
                    'transitioned' => $transitionResult['transitioned'],
                    'new_status_id' => $transitionResult['new_status_id'],
                    'generated_backorder_id' => $generatedBackorder?->id,
                ];
            });
        }

        // Approval required path: stage proposed_changes and create pending action_step comment
        $explicitApproverId = !empty($payload['approver_user_id']) ? (int) $payload['approver_user_id'] : null;

        if ($explicitApproverId && $explicitApproverId === (int) $actor->id) {
            throw ValidationException::withMessages([
                'approver_user_id' => ['You cannot select yourself as the approver.'],
            ]);
        }

        return DB::transaction(function () use ($task, $actor, $rule, $remark, $proposedChanges, $qtyDiffs, $explicitApproverId) {
            $closingStatus = $this->resolveClosingStatus($task);

            $task->update([
                'skip_approval' => false,
                'proposed_changes' => !empty($proposedChanges) ? $proposedChanges : $task->proposed_changes,
                'closing_remark' => $remark ?: $task->closing_remark,
            ]);

            $comment = TaskComment::create([
                'todo_list_id' => $task->id,
                'user_id' => $actor->id,
                'comment' => $remark !== '' ? $remark : 'Requested approval to close task.',
                'comment_type' => 'action_step',
                'action_status' => 'pending',
                'action_data' => [
                    'type' => 'status_change',
                    'is_close_request' => true,
                    'old_status_id' => $task->todo_status_id,
                    'new_status_id' => $closingStatus->id,
                    'proposed_changes' => $proposedChanges,
                    'qty_diffs' => $qtyDiffs,
                    'remark' => $remark,
                    'approver_user_id' => $explicitApproverId,
                ],
            ]);

            $this->notifyRuleApprovers($task, $rule, $actor, $comment, $explicitApproverId);

            return [
                'mode' => 'pending_approval',
                'task' => $task->fresh(),
                'comment_id' => $comment->id,
                'qty_diffs' => $qtyDiffs,
            ];
        });
    }

    /**
     * Approve a pending rule-linked close request, apply staged edits, optionally schedule a 2-week reorder
     * for diff qty, close the Todo, and evaluate AND/OR batch completion.
     *
     * @param TaskComment $comment
     * @param User $approver
     * @param array<string, mixed> $options
     *   - remark?: string
     *   - recreate_diff_after_weeks?: bool
     *   - schedule_days?: int (default 14)
     *   - generate_shortfall_order?: bool
     * @return array<string, mixed>
     */
    public function approveClose(TaskComment $comment, User $approver, array $options = []): array
    {
        $task = $comment->todoList()->with(['creationRule', 'references'])->firstOrFail();

        if (!$comment->canUserRespond($approver->id)) {
            abort(403, 'You are not authorized to approve this task.');
        }

        $actionData = is_array($comment->action_data) ? $comment->action_data : [];
        $proposedChanges = $actionData['proposed_changes'] ?? $task->proposed_changes ?? [];
        $qtyDiffs = $actionData['qty_diffs'] ?? [];
        $approverRemark = trim((string) ($options['remark'] ?? ''));
        $finalRemark = $approverRemark !== '' ? $approverRemark : (string) ($task->closing_remark ?? $comment->comment ?? '');

        return DB::transaction(function () use ($task, $comment, $approver, $proposedChanges, $qtyDiffs, $finalRemark, $options) {
            $reference = $this->resolveReferenceModel($task);
            $resolverUser = $comment->user ?: $task->assignedUser ?: $approver;

            if ($reference instanceof Order && !empty($proposedChanges)) {
                $this->applyChangesToOrder($reference, $proposedChanges, $resolverUser, $approver, $task, $finalRemark);
            }

            $scheduledOrder = null;
            if ($reference instanceof Order && !empty($options['recreate_diff_after_weeks']) && !empty($qtyDiffs)) {
                $delayDays = max(1, (int) ($options['schedule_days'] ?? 14));
                $scheduledOrder = $this->backorderService->createScheduledReorder(
                    $reference,
                    $qtyDiffs,
                    $approver,
                    $delayDays,
                    'approval_qty_diff'
                );
                $reference->update(['shortfall_action' => 'scheduled_reorder']);
            }

            $comment->update(['action_status' => 'accepted']);

            $closingStatus = $this->resolveClosingStatus($task, $comment->created_at);
            $task->update([
                'todo_status_id' => $closingStatus->id,
                'closed_by_user_id' => $approver->id,
                'closed_at' => now(),
                'closing_remark' => $finalRemark,
            ]);

            $transitionResult = $this->evaluateBatchAndTransition($task->fresh(), $approver, $finalRemark);

            return [
                'mode' => 'approved_and_closed',
                'task' => $task->fresh(),
                'transitioned' => $transitionResult['transitioned'],
                'new_status_id' => $transitionResult['new_status_id'],
                'scheduled_order_id' => $scheduledOrder?->id,
            ];
        });
    }

    /**
     * Evaluate AND / OR batch completion for sibling Todos sharing `rule_batch_uuid`.
     * When satisfied, transitions the reference Order to `rule->target_status_id` and records Validator Remark.
     *
     * @return array{transitioned: bool, new_status_id: ?int}
     */
    public function evaluateBatchAndTransition(TodoList $task, User $validator, ?string $remark = null): array
    {
        $rule = $task->creationRule;
        if (!$rule || !$task->rule_batch_uuid) {
            return ['transitioned' => false, 'new_status_id' => null];
        }

        $siblings = TodoList::query()
            ->where('rule_batch_uuid', $task->rule_batch_uuid)
            ->with('status')
            ->get();

        if ($siblings->isEmpty()) {
            return ['transitioned' => false, 'new_status_id' => null];
        }

        $logic = strtolower((string) ($rule->completion_logic ?? TodoCreationRule::LOGIC_AND));

        $satisfied = match ($logic) {
            TodoCreationRule::LOGIC_OR => $siblings->contains(fn (TodoList $t) => $t->isClosed()),
            default => $siblings->every(fn (TodoList $t) => $t->isClosed()),
        };

        if (!$satisfied) {
            return ['transitioned' => false, 'new_status_id' => null];
        }

        // For OR logic, auto-close any remaining open sibling tasks in this batch
        if ($logic === TodoCreationRule::LOGIC_OR) {
            $closingStatus = $this->resolveClosingStatus($task);
            foreach ($siblings as $sibling) {
                if ((int) $sibling->id !== (int) $task->id && !$sibling->isClosed()) {
                    $sibling->update([
                        'todo_status_id' => $closingStatus->id,
                        'closed_by_user_id' => $validator->id,
                        'closed_at' => now(),
                        'closing_remark' => "Auto-closed (OR rule satisfied by Todo #{$task->id})",
                    ]);
                }
            }
        }

        // If this was a qty_variance rule, release the pending order line (& SPO) to 'ordered' once the batch succeeds
        if ($rule->trigger_type === TodoCreationRule::TRIGGER_QTY_VARIANCE) {
            $refRecord = $task->references()->first();
            $orderLineId = $refRecord?->metadata['context']['order_line_id'] ?? null;
            if ($orderLineId && ($pendingLine = OrderLine::with('supplierPurchaseOrder')->find((int) $orderLineId))) {
                if ($pendingLine->line_status === 'pending_approval') {
                    $pendingLine->update(['line_status' => 'ordered']);
                }
                if ($pendingLine->supplierPurchaseOrder && $pendingLine->supplierPurchaseOrder->status === 'pending_approval') {
                    $stillPending = $pendingLine->supplierPurchaseOrder->lines()
                        ->where('line_status', 'pending_approval')
                        ->exists();
                    if (!$stillPending) {
                        $pendingLine->supplierPurchaseOrder->update(['status' => 'ordered']);
                    }
                }
            }
        }

        if (!$rule->target_status_id) {
            return ['transitioned' => false, 'new_status_id' => null];
        }

        $reference = $this->resolveReferenceModel($task);
        if (!$reference) {
            return ['transitioned' => false, 'new_status_id' => null];
        }

        $targetStatusId = (int) $rule->target_status_id;
        $validatorRemark = trim((string) ($remark ?? $task->closing_remark ?? ''));

        // Generic model transition for non-Order modules (any model with a status_id column)
        if (!$reference instanceof Order) {
            if (!array_key_exists('status_id', $reference->getAttributes())) {
                return ['transitioned' => false, 'new_status_id' => null];
            }

            $oldStatusId = (int) $reference->status_id;
            if ($oldStatusId === $targetStatusId) {
                return ['transitioned' => false, 'new_status_id' => $targetStatusId];
            }

            $updates = ['status_id' => $targetStatusId];
            if (array_key_exists('validator_remark', $reference->getAttributes()) && $validatorRemark !== '') {
                $updates['validator_remark'] = $validatorRemark;
            }
            if (array_key_exists('validated_by_user_id', $reference->getAttributes())) {
                $updates['validated_by_user_id'] = $validator->id;
            }
            if (array_key_exists('validated_at', $reference->getAttributes())) {
                $updates['validated_at'] = now();
            }

            $reference->update($updates);

            $this->ruleEngine->triggerForModel(
                $reference->fresh(),
                'status_changed',
                ['old_status_id' => $oldStatusId, 'status_id' => $targetStatusId],
                $validator
            );

            return [
                'transitioned' => true,
                'new_status_id' => $targetStatusId,
            ];
        }

        $oldStatusId = (int) $reference->status_id;

        if ($oldStatusId === $targetStatusId) {
            return ['transitioned' => false, 'new_status_id' => $targetStatusId];
        }

        $reference->update([
            'status_id' => $targetStatusId,
            'validator_remark' => $validatorRemark !== '' ? $validatorRemark : $reference->validator_remark,
            'validated_by_user_id' => $validator->id,
            'validated_at' => now(),
        ]);

        OrderHistory::create([
            'order_id' => $reference->id,
            'user_id' => $validator->id,
            'status_id' => $targetStatusId,
            'content' => "Status changed from #{$oldStatusId} to #{$targetStatusId} via Todo Rule: {$rule->name}",
            'validator_remark' => $validatorRemark !== '' ? $validatorRemark : null,
            'todo_list_id' => $task->id,
        ]);

        // When order enters Ordered (Status 5), start the supplier lead_time_days countdown on all ApprovedOrders
        if ($targetStatusId === 5) {
            $orderedDate = now()->startOfDay();
            $approvedOrders = $reference->approvedOrders()->with('supplierProduct')->get();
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

        // Record product movements when entering Ordered (5), Arrived (6), or Closed (7)
        $movementType = match ($targetStatusId) {
            5 => ProductMovement::TYPE_ORDERED,
            6 => ProductMovement::TYPE_ARRIVED,
            7 => ProductMovement::TYPE_CLOSED,
            default => null,
        };
        if ($movementType) {
            $this->movementService->recordOrderMovement($reference->fresh('lines'), $movementType, $validator, $validatorRemark);
        }

        // Store validator remark metadata on the TodoReference as well
        $refRecord = $task->references()->first();
        if ($refRecord) {
            $meta = is_array($refRecord->metadata) ? $refRecord->metadata : [];
            $meta['validator_remark'] = $validatorRemark;
            $meta['validated_by_user_id'] = $validator->id;
            $meta['transitioned_to_status_id'] = $targetStatusId;
            $refRecord->update(['metadata' => $meta]);
        }

        // Chain downstream state_change rules
        $this->ruleEngine->triggerForModel(
            $reference->fresh(),
            TodoCreationRule::TRIGGER_STATE_CHANGE,
            [
                'from_status_id' => $oldStatusId,
                'to_status_id' => $targetStatusId,
                'status_id' => $targetStatusId,
            ],
            $validator
        );

        return ['transitioned' => true, 'new_status_id' => $targetStatusId];
    }

    protected function assertEditableFieldsAllowed(?TodoCreationRule $rule, array $proposedChanges): void
    {
        $allowed = is_array($rule?->editable_fields) ? $rule->editable_fields : [];

        $headerFields = array_keys($proposedChanges['header'] ?? []);
        foreach ($headerFields as $field) {
            if (!in_array($field, $allowed, true)) {
                throw ValidationException::withMessages([
                    "proposed_changes.header.{$field}" => "Field '{$field}' is not editable under this Todo rule.",
                ]);
            }
        }

        foreach (($proposedChanges['lines'] ?? []) as $lineId => $fields) {
            if (!is_array($fields)) {
                continue;
            }
            foreach (array_keys($fields) as $field) {
                if (!in_array($field, $allowed, true)) {
                    throw ValidationException::withMessages([
                        "proposed_changes.lines.{$lineId}.{$field}" => "Field '{$field}' is not editable under this Todo rule.",
                    ]);
                }
            }
        }
    }

    /**
     * Compute positive reductions when approved_qty < (confirmed_qty ?? requested_qty).
     *
     * @return array<int, int> [order_line_id => diff_qty]
     */
    protected function computeProposedQtyDiffs(Order $order, array $proposedChanges): array
    {
        $diffs = [];
        $lines = $order->lines()->get()->keyBy('id');

        foreach (($proposedChanges['lines'] ?? []) as $lineId => $fields) {
            $line = $lines->get((int) $lineId);
            if (!$line || !is_array($fields)) {
                continue;
            }

            if (array_key_exists('approved_qty', $fields) && $fields['approved_qty'] !== null && $fields['approved_qty'] !== '') {
                $baseline = (int) ($line->confirmed_qty ?? $line->requested_qty);
                $proposed = (int) $fields['approved_qty'];
                if ($proposed < $baseline) {
                    $diffs[$line->id] = $baseline - $proposed;
                }
            }
        }

        return $diffs;
    }

    /**
     * @return array<int, int> [order_line_id => shortfall_qty]
     */
    protected function computeArrivalShortfalls(Order $order): array
    {
        $shortfalls = [];
        foreach ($order->lines as $line) {
            $diff = $line->shortfallQty();
            if ($diff > 0) {
                $shortfalls[$line->id] = $diff;
            }
        }
        return $shortfalls;
    }

    protected function applyChangesToOrder(
        Order $order,
        array $proposedChanges,
        User $changer,
        ?User $approver,
        TodoList $task,
        ?string $remark = null
    ): void {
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
                                'changed_by_user_id' => $changer->id,
                                'approved_by_user_id' => $approver?->id,
                                'todo_list_id' => $task->id,
                                'remark' => $remark,
                            ]);
                        }
                    } else {
                        $line->{$field} = $value;
                    }
                }

                $line->syncEffectiveQty();
                $line->save();
            }

            // Keep order header total qty synced
            $order->update([
                'qty' => (int) $order->lines()->sum('qty'),
            ]);
        }
    }

    protected function resolveReferenceModel(TodoList $task): ?\Illuminate\Database\Eloquent\Model
    {
        $ref = $task->relationLoaded('references')
            ? $task->references->first()
            : $task->references()->first();

        if (!$ref || !class_exists($ref->reference_type)) {
            return null;
        }

        return $ref->reference_type::find($ref->reference_id);
    }

    protected function resolveClosingStatus(TodoList $task, $submittedAt = null): TodoStatus
    {
        $timestamp = $submittedAt ?: now();
        $isLate = $task->due_date && $timestamp->gt($task->due_date);

        if ($isLate) {
            $failStatus = TodoStatus::where('status', 'like', '%fail%')->first();
            if ($failStatus) {
                return $failStatus;
            }
        }

        $success = TodoStatus::where('status', 'like', '%success%')
            ->orWhere('status', 'like', '%complete%')
            ->orWhere('status', 'like', '%done%')
            ->first();

        return $success ?: TodoStatus::firstOrCreate(
            ['status' => 'completed'],
            ['description' => 'Completed task status', 'color_code' => 'green']
        );
    }

    protected function notifyRuleApprovers(
        TodoList $task,
        ?TodoCreationRule $rule,
        User $actor,
        TaskComment $comment,
        ?int $explicitApproverId = null
    ): void {
        if ($explicitApproverId) {
            $selected = User::find($explicitApproverId);
            $approvers = $selected ? collect([$selected]) : collect();
        } else {
            $approvers = ($rule && $rule->approver_scope_type && !empty($rule->approver_scope_ids))
                ? $this->scopeResolver->resolveUsers($rule->approver_scope_type, $rule->approver_scope_ids)
                : collect($task->createdByUser ? [$task->createdByUser] : []);
        }

        $title = "Approval Needed: Task #{$task->id}";
        $message = "{$actor->name} submitted close approval for \"" . Str::limit((string) $task->task, 70) . "\"";

        foreach ($approvers as $approver) {
            if ((int) $approver->id === (int) $actor->id) {
                continue;
            }
            TaskNotification::create([
                'type' => 'approval_request',
                'title' => $title,
                'message' => $message,
                'user_id' => $approver->id,
                'task_comment_id' => $comment->id,
                'todo_list_id' => $task->id,
                'data' => [
                    'rule_id' => $rule?->id,
                    'requested_by_user_id' => $actor->id,
                ],
            ]);
        }
    }
}
