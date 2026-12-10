<?php

namespace App\Services\Todo;

use App\Models\TaskComment;
use App\Models\TodoList;
use App\Models\TodoReference;
use App\Models\TodoStatus;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;

/**
 * Global service for any module detail page (Order, Repair, Inventory, etc.)
 * to resolve the active Todo task, full TaskDetailModal payload, and rule-action metadata.
 */
class TodoModuleContextService
{
    public function __construct(
        protected TodoScopeResolver $scopeResolver,
        protected TodoReferenceRouteRegistry $routeRegistry,
    ) {}

    /**
     * Standard eager-load relations required by GlobalTodoModal / TaskDetailModal.
     *
     * @return array<int, string>
     */
    public static function modalRelations(): array
    {
        return [
            'dueTime.category',
            'dueTime.priority',
            'status',
            'assignedUser.department',
            'assignedUser.officePosition',
            'createdByUser.department',
            'createdByUser.officePosition',
            'closedByUser:id,name',
            'department',
            'requestedByBranch',
            'comments.user.department',
            'references',
            'creationRule.targetStatus:id,name',
        ];
    }

    /**
     * Resolve the active Todo context for any Eloquent model.
     *
     * @return array{
     *   activeTodo: ?array<string, mixed>,
     *   activeTodoTask: ?TodoList,
     *   todoStatuses: \Illuminate\Support\Collection
     * }
     */
    public function resolveForModel(Model $model, ?User $user, ?int $requestedTodoId = null): array
    {
        $relations = self::modalRelations();

        /** @var TodoList|null $activeTask */
        $activeTask = null;

        if ($requestedTodoId) {
            $activeTask = TodoList::with($relations)->find($requestedTodoId);
        } elseif ($user) {
            $todoIds = TodoReference::query()
                ->where('reference_type', get_class($model))
                ->where('reference_id', $model->getKey())
                ->pluck('todo_list_id')
                ->unique()
                ->values()
                ->all();

            if (!empty($todoIds)) {
                $candidates = TodoList::with($relations)
                    ->whereIn('id', $todoIds)
                    ->whereNull('closed_at')
                    ->get();

                // Prefer a task where current user can approve a pending request, else where user is a resolver
                $activeTask = $candidates->first(function (TodoList $t) use ($user) {
                    $pending = $t->comments
                        ->where('comment_type', 'action_step')
                        ->where('action_status', 'pending')
                        ->sortByDesc('id')
                        ->first();
                    return $pending && $pending->canUserRespond((int) $user->id);
                }) ?: $candidates->first(fn (TodoList $t) => $t->isResolver($user));
            }
        }

        if ($activeTask) {
            $activeTask->setAttribute('reference_detail_url', $this->routeRegistry->resolveDetailUrl($activeTask));
        }

        return [
            'activeTodo' => $activeTask ? $this->buildActiveTodoPayload($activeTask, $user) : null,
            'activeTodoTask' => $activeTask,
            'todoStatuses' => TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']),
        ];
    }

    /**
     * Resolve active Todo context directly by ?todo_id= (used on Approvals, Purchases, and SPO Receive pages).
     *
     * @return array{activeTodo: ?array<string, mixed>, activeTodoTask: ?TodoList}
     */
    public function resolveByTodoId(?int $todoId, ?User $user): array
    {
        if (!$todoId) {
            return ['activeTodo' => null, 'activeTodoTask' => null];
        }

        $task = TodoList::with(self::modalRelations())->find($todoId);
        if (!$task) {
            return ['activeTodo' => null, 'activeTodoTask' => null];
        }

        $task->setAttribute('reference_detail_url', $this->routeRegistry->resolveDetailUrl($task));

        return [
            'activeTodo' => $this->buildActiveTodoPayload($task, $user),
            'activeTodoTask' => $task,
        ];
    }

    /**
     * Build the standardized rule-action payload for a TodoList task.
     *
     * @return array<string, mixed>
     */
    public function buildActiveTodoPayload(TodoList $task, ?User $user): array
    {
        $rule = $task->creationRule;
        $batchTotal = 1;
        $batchClosed = $task->isClosed() ? 1 : 0;

        if ($task->rule_batch_uuid) {
            $siblings = TodoList::where('rule_batch_uuid', $task->rule_batch_uuid)->with('status')->get();
            $batchTotal = $siblings->count();
            $batchClosed = $siblings->filter(fn (TodoList $t) => $t->isClosed())->count();
        }

        /** @var TaskComment|null $pendingComment */
        $pendingComment = $task->comments
            ->where('comment_type', 'action_step')
            ->where('action_status', 'pending')
            ->sortByDesc('id')
            ->first();

        $defaultApprovers = ($rule && $rule->approver_scope_type && !empty($rule->approver_scope_ids))
            ? $this->scopeResolver->resolveUsers($rule->approver_scope_type, $rule->approver_scope_ids)
            : collect($task->createdByUser ? [$task->createdByUser] : []);

        return [
            'id' => $task->id,
            'task' => $task->task,
            'due_date' => $task->due_date?->toIso8601String(),
            'is_closed' => $task->isClosed(),
            'status' => $task->status?->status,
            'assigned_user' => $task->assignedUser?->only(['id', 'name']),
            'default_approvers' => $defaultApprovers
                ->map(fn ($u) => ['id' => $u->id, 'name' => $u->name])
                ->values()
                ->all(),
            'rule' => $rule ? [
                'id' => $rule->id,
                'name' => $rule->name,
                'completion_logic' => $rule->completion_logic,
                'target_status_id' => $rule->target_status_id,
                'target_status_name' => $rule->targetStatus?->name,
                'editable_fields' => $rule->editable_fields ?? [],
                'allow_skip_approval' => (bool) $rule->allow_skip_approval,
            ] : null,
            'batch' => [
                'uuid' => $task->rule_batch_uuid,
                'total' => $batchTotal,
                'closed' => $batchClosed,
            ],
            'skip_approval' => $task->skip_approval,
            'proposed_changes' => $task->proposed_changes,
            'closing_remark' => $task->closing_remark,
            'is_resolver' => $user ? $task->isResolver($user) : false,
            'pending_approval' => $pendingComment ? [
                'comment_id' => $pendingComment->id,
                'requested_by' => $pendingComment->user?->only(['id', 'name']),
                'comment' => $pendingComment->comment,
                'proposed_changes' => $pendingComment->action_data['proposed_changes'] ?? $task->proposed_changes,
                'qty_diffs' => $pendingComment->action_data['qty_diffs'] ?? [],
                'created_at' => $pendingComment->created_at?->toIso8601String(),
            ] : null,
            'can_approve' => ($pendingComment && $user) ? $pendingComment->canUserRespond((int) $user->id) : false,
        ];
    }
}
