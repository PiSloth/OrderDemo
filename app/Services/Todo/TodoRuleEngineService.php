<?php

namespace App\Services\Todo;

use App\Models\Order;
use App\Models\TodoCreationRule;
use App\Models\TodoList;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class TodoRuleEngineService
{
    public function __construct(
        protected TodoScopeResolver $scopeResolver,
        protected TodoTaskService $taskService,
        protected TodoReferenceService $referenceService,
    ) {}

    /**
     * Evaluate all active TodoCreationRules for a model event and spawn referenced Todos.
     *
     * @param Model $model
     * @param string $triggerType created|state_change|manual
     * @param array<string, mixed> $context e.g. ['status_id' => 1, 'from_status_id' => 1, 'to_status_id' => 2]
     * @param User|null $actor
     * @return Collection<int, TodoList>
     */
    public function triggerForModel(
        Model $model,
        string $triggerType,
        array $context = [],
        ?User $actor = null
    ): Collection {
        // Never fire rules for scheduled future orders until they are activated
        if ($model instanceof Order && $model->is_scheduled) {
            return collect();
        }

        $actor = $actor ?: Auth::user();
        $modelClass = get_class($model);
        $departmentId = $model->department_id ?? $actor?->department_id;

        $rules = TodoCreationRule::query()
            ->where('is_active', true)
            ->where('model_type', $modelClass)
            ->where('trigger_type', $triggerType)
            ->where(function ($q) use ($departmentId) {
                $q->whereNull('department_id');
                if ($departmentId) {
                    $q->orWhere('department_id', $departmentId);
                }
            })
            ->with(['dueTime', 'category'])
            ->get();

        $createdTasks = collect();

        foreach ($rules as $rule) {
            if (!$rule->matchesTrigger($triggerType, $context)) {
                continue;
            }

            $spawned = $this->executeRule($rule, $model, $context, $actor);
            $createdTasks = $createdTasks->merge($spawned);
        }

        return $createdTasks;
    }

    /**
     * Execute a single rule for a model, creating one Todo per resolved assignee sharing a batch UUID.
     *
     * @return Collection<int, TodoList>
     */
    public function executeRule(
        TodoCreationRule $rule,
        Model $model,
        array $context = [],
        ?User $actor = null
    ): Collection {
        $actor = $actor ?: Auth::user();
        $assignees = $this->scopeResolver->resolveUsers(
            $rule->assignee_scope_type,
            $rule->assignee_scope_ids
        );

        if ($assignees->isEmpty()) {
            return collect();
        }

        return DB::transaction(function () use ($rule, $model, $context, $actor, $assignees) {
            $batchUuid = (string) Str::uuid();
            $tasks = collect();
            $title = $this->renderTitle($rule, $model);

            foreach ($assignees as $assignee) {
                $task = $this->taskService->createTask([
                    'todo_due_time_id' => $rule->todo_due_time_id,
                    'task' => $title,
                    'assigned_user_id' => $assignee->id,
                    'requested_by_department_id' => $model->department_id ?? $rule->department_id ?? $actor?->department_id,
                    'requested_by_branch_id' => $model->branch_id ?? $actor?->branch_id,
                ], $actor);

                $task->update([
                    'todo_creation_rule_id' => $rule->id,
                    'rule_batch_uuid' => $batchUuid,
                    'skip_approval' => (bool) $rule->allow_skip_approval,
                ]);

                $this->referenceService->linkTaskToReference(
                    $task,
                    get_class($model),
                    $model->getKey(),
                    "Triggered by rule: {$rule->name}",
                    Str::snake(class_basename($model)),
                    'workflow_rule',
                    [
                        'rule_id' => $rule->id,
                        'rule_name' => $rule->name,
                        'batch_uuid' => $batchUuid,
                        'trigger_type' => $rule->trigger_type,
                        'context' => $context,
                    ]
                );

                $tasks->push($task->fresh());
            }

            return $tasks;
        });
    }

    protected function renderTitle(TodoCreationRule $rule, Model $model): string
    {
        $orderNumber = $model instanceof Order && $model->order_number
            ? $model->order_number
            : ('#' . $model->getKey());

        $template = trim((string) ($rule->task_title_template ?? ''));
        if ($template === '') {
            return "{$rule->name} — {$orderNumber}";
        }

        return str_replace(
            ['{id}', '{order_number}', '{model}', '{rule}'],
            [(string) $model->getKey(), $orderNumber, class_basename($model), $rule->name],
            $template
        );
    }
}
