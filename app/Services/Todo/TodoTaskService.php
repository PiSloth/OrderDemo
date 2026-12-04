<?php

namespace App\Services\Todo;

use App\Helpers\WorkingHoursHelper;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\TodoList;
use App\Models\TodoDueTime;
use App\Models\TodoStatus;
use App\Models\User;
use App\Models\TaskNotification;
use Carbon\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

class TodoTaskService
{
    /**
     * Create a new Todo task programmatically from any module or controller.
     *
     * @param array $data
     * @param User|null $creator
     * @return TodoList
     */
    public function createTask(array $data, ?User $creator = null): TodoList
    {
        $creator = $creator ?: Auth::user();
        $creatorId = $creator ? $creator->id : null;
        $dueTimeId = $data['selected_due_time_id'] ?? $data['todo_due_time_id'] ?? null;
        if (!$dueTimeId) {
            $dueTimeId = TodoDueTime::first()?->id;
        }
        $dueDate = $data['due_date'] ?? null;

        $dueTimeObj = $dueTimeId ? TodoDueTime::with('category')->find($dueTimeId) : null;

        // Resolve requested_by_department_id with fallbacks to ensure non-null
        $departmentId = $data['requested_by_department_id']
            ?? $data['requestedByDepartmentId']
            ?? ($dueTimeObj?->category?->department_id)
            ?? ($creator?->department_id)
            ?? (!empty($data['assigned_user_id']) ? User::find($data['assigned_user_id'])?->department_id : null)
            ?? \App\Models\Department::first()?->id;

        // Resolve requested_by_branch_id with fallbacks to ensure non-null
        $branchId = $data['requested_by_branch_id']
            ?? $data['requestedByBranchId']
            ?? ($creator?->branch_id)
            ?? \App\Models\Branch::first()?->id;

        if (!$dueDate && $dueTimeObj && $dueTimeObj->duration) {
            $dueDate = WorkingHoursHelper::calculateDueDate($dueTimeObj->duration)->format('Y-m-d H:i:s');
        }

        $newStatus = TodoStatus::where('status', 'new')->first();
        if (!$newStatus) {
            $newStatus = TodoStatus::create([
                'status' => 'new',
                'description' => 'New task status',
                'color_code' => 'blue',
            ]);
        }

        $task = TodoList::create([
            'todo_due_time_id' => $dueTimeId,
            'todo_status_id' => $newStatus->id,
            'task' => $data['task'],
            'due_date' => $dueDate,
            'assigned_user_id' => !empty($data['assigned_user_id']) ? $data['assigned_user_id'] : null,
            'created_by_user_id' => $creatorId,
            'requested_by_department_id' => $departmentId,
            'requested_by_branch_id' => $branchId,
        ]);

        // Send notification to assignee if assigned to another user
        if ($task->assigned_user_id && $task->assigned_user_id !== $creatorId) {
            try {
                $notifTitle = "New Task Assigned: #{$task->id}";
                $notifMessage = ($creator ? $creator->name : 'System') . " assigned you a new task: " . \Illuminate\Support\Str::limit($task->task, 60);

                TaskNotification::create([
                    'type' => 'assigned',
                    'title' => $notifTitle,
                    'message' => $notifMessage,
                    'user_id' => $task->assigned_user_id,
                    'todo_list_id' => $task->id,
                    'is_read' => false,
                ]);

                // Also dispatch remote Expo push notification if assignee has a registered token
                $assignee = User::find($task->assigned_user_id);
                app(\App\Services\Mobile\ExpoPushService::class)->sendToUser(
                    $assignee,
                    $notifTitle,
                    $notifMessage,
                    ['todo_list_id' => $task->id, 'type' => 'new_task'],
                    'todo-new-tasks'
                );
            } catch (\Throwable $e) {
                Log::error('Failed to send task assignment notification', ['error' => $e->getMessage()]);
            }
        }

        return $task;
    }

    /**
     * Notify all other active users in the same department when a Todo task is closed.
     *
     * @param TodoList $task
     * @param User|null $closedBy
     * @param array<int> $excludeUserIds
     * @param int|null $taskCommentId
     * @return int Number of notifications created
     */
    public function notifyDepartmentOnTaskClosed(
        TodoList $task,
        ?User $closedBy,
        array $excludeUserIds = [],
        ?int $taskCommentId = null
    ): int {
        $departmentId = $closedBy?->department_id ?: $task->requested_by_department_id;
        if (!$departmentId) {
            return 0;
        }

        $excludedIds = array_values(array_unique(array_filter(array_merge(
            $closedBy ? [(int) $closedBy->id] : [],
            array_map('intval', $excludeUserIds)
        ))));

        try {
            $recipients = User::query()
                ->where('department_id', $departmentId)
                ->when(!empty($excludedIds), fn ($query) => $query->whereNotIn('id', $excludedIds))
                ->where(function ($query) {
                    $query->whereNull('suspended')->orWhere('suspended', false);
                })
                ->get();

            if ($recipients->isEmpty()) {
                return 0;
            }

            $closerName = $closedBy?->name ?? 'Someone';
            $notifTitle = "Task Closed: #{$task->id}";
            $notifMessage = "{$closerName} closed task \"" . \Illuminate\Support\Str::limit((string) $task->task, 80) . "\".";
            $pushService = app(\App\Services\Mobile\ExpoPushService::class);
            $count = 0;

            foreach ($recipients as $recipient) {
                TaskNotification::create([
                    'type' => 'task_closed',
                    'title' => $notifTitle,
                    'message' => $notifMessage,
                    'user_id' => $recipient->id,
                    'task_comment_id' => $taskCommentId,
                    'todo_list_id' => $task->id,
                    'data' => [
                        'closed_by_user_id' => $closedBy?->id,
                        'closed_by_name' => $closerName,
                        'department_id' => $departmentId,
                    ],
                ]);
                $count++;

                $pushService->sendToUser(
                    $recipient,
                    $notifTitle,
                    $notifMessage,
                    ['todo_list_id' => $task->id, 'type' => 'task_closed'],
                    'todo-new-tasks'
                );
            }

            return $count;
        } catch (\Throwable $e) {
            Log::error('Failed to send department task-closed notifications', [
                'todo_list_id' => $task->id,
                'department_id' => $departmentId,
                'error' => $e->getMessage(),
            ]);

            return 0;
        }
    }

    /**
     * Resolve the related resolver user IDs for a Todo task.
     *
     * If the Todo task is joined with a KPI template, returns all active users
     * assigned to the same KPI template(s) (along with any linked KPI instance
     * users / due-time KPI assignees / assigned_user_id).
     * Otherwise, returns only the task's assigned_user_id.
     *
     * @param TodoList $task
     * @return array<int>
     */
    public function resolveRelatedResolverIds(TodoList $task): array
    {
        $kpiTemplateIds = [];

        if ($task->dueTime?->kpi_task_template_id) {
            $kpiTemplateIds[] = (int) $task->dueTime->kpi_task_template_id;
        }

        if (Schema::hasTable('kpi_task_instances')) {
            if ($task->kpiTaskInstance?->task_template_id) {
                $kpiTemplateIds[] = (int) $task->kpiTaskInstance->task_template_id;
            }

            $instanceTemplateIds = KpiTaskInstance::query()
                ->where('todo_list_id', $task->id)
                ->whereNotNull('task_template_id')
                ->pluck('task_template_id')
                ->all();

            foreach ($instanceTemplateIds as $tid) {
                $kpiTemplateIds[] = (int) $tid;
            }
        }

        $kpiTemplateIds = array_values(array_unique(array_filter($kpiTemplateIds)));

        if (!empty($kpiTemplateIds)) {
            $resolverIds = [];

            if (Schema::hasTable('kpi_task_assignments')) {
                $assignedTemplateUsers = KpiTaskAssignment::query()
                    ->whereIn('task_template_id', $kpiTemplateIds)
                    ->where('is_active', true)
                    ->pluck('user_id')
                    ->all();

                $resolverIds = array_merge($resolverIds, $assignedTemplateUsers);
            }

            if (Schema::hasTable('kpi_task_instances')) {
                if ($task->kpiTaskInstance?->user_id) {
                    $resolverIds[] = (int) $task->kpiTaskInstance->user_id;
                }

                $instanceUserIds = KpiTaskInstance::query()
                    ->where('todo_list_id', $task->id)
                    ->whereNotNull('user_id')
                    ->pluck('user_id')
                    ->all();

                $resolverIds = array_merge($resolverIds, $instanceUserIds);
            }

            if (!empty($task->dueTime?->kpi_assigned_user_ids) && is_array($task->dueTime->kpi_assigned_user_ids)) {
                $resolverIds = array_merge($resolverIds, $task->dueTime->kpi_assigned_user_ids);
            }

            if ($task->dueTime?->kpi_assigned_user_id) {
                $resolverIds[] = (int) $task->dueTime->kpi_assigned_user_id;
            }

            if ($task->assigned_user_id) {
                $resolverIds[] = (int) $task->assigned_user_id;
            }

            return array_values(array_unique(array_filter(array_map('intval', $resolverIds))));
        }

        return $task->assigned_user_id ? [(int) $task->assigned_user_id] : [];
    }

    /**
     * Resolve recipient user IDs for accept, reject, or comment actions on a Todo task.
     *
     * - When a resolver submits an action-step request (close / due date / status / resolver change),
     *   notifies the requester AND all users in the requester's same department.
     * - When a resolver sends a normal comment, notifies back to the requester account.
     * - When anyone else (requester or another user) performs the action, notifies
     *   related KPI template resolvers (if joined with a KPI template) or only the
     *   assigned resolver otherwise.
     *
     * @param TodoList $task
     * @param User|null $actor
     * @param bool $isActionStepRequest
     * @return array<int>
     */
    public function resolveInteractionRecipientIds(
        TodoList $task,
        ?User $actor,
        bool $isActionStepRequest = false
    ): array {
        $actorId = $actor ? (int) $actor->id : null;
        $resolverIds = $this->resolveRelatedResolverIds($task);
        $isActorResolver = $actorId !== null && in_array($actorId, $resolverIds, true);

        if ($isActorResolver && (int) $task->created_by_user_id !== $actorId) {
            $recipientIds = $task->created_by_user_id ? [(int) $task->created_by_user_id] : [];

            if ($isActionStepRequest) {
                $deptIds = array_values(array_unique(array_filter([
                    $task->createdByUser?->department_id,
                    $task->requested_by_department_id,
                ])));

                if (!empty($deptIds)) {
                    $deptUserIds = User::query()
                        ->whereIn('department_id', $deptIds)
                        ->pluck('id')
                        ->all();
                    $recipientIds = array_merge($recipientIds, $deptUserIds);
                }
            }
        } else {
            $recipientIds = $resolverIds;
        }

        if ($actorId !== null) {
            $recipientIds = array_values(array_diff($recipientIds, [$actorId]));
        }

        return array_values(array_unique(array_filter(array_map('intval', $recipientIds))));
    }

    /**
     * Dispatch in-app TaskNotification + Expo push notification for accept, reject, or comment actions.
     *
     * @param TodoList $task
     * @param User|null $actor
     * @param string $type
     * @param string $title
     * @param string $message
     * @param int|null $taskCommentId
     * @param array<string, mixed> $data
     * @param bool $isActionStepRequest
     * @return array<int> Notified user IDs
     */
    public function notifyOnTaskInteraction(
        TodoList $task,
        ?User $actor,
        string $type,
        string $title,
        string $message,
        ?int $taskCommentId = null,
        array $data = [],
        bool $isActionStepRequest = false
    ): array {
        $recipientIds = $this->resolveInteractionRecipientIds($task, $actor, $isActionStepRequest);
        if (empty($recipientIds)) {
            return [];
        }

        try {
            $recipients = User::query()
                ->whereIn('id', $recipientIds)
                ->where(function ($query) {
                    $query->whereNull('suspended')->orWhere('suspended', false);
                })
                ->get();

            if ($recipients->isEmpty()) {
                return [];
            }

            $pushService = app(\App\Services\Mobile\ExpoPushService::class);
            $notifiedIds = [];

            foreach ($recipients as $recipient) {
                $payload = [
                    'type' => $type,
                    'title' => $title,
                    'message' => $message,
                    'user_id' => $recipient->id,
                    'task_comment_id' => $taskCommentId,
                    'todo_list_id' => $task->id,
                ];

                if (!empty($data)) {
                    $payload['data'] = $data;
                }

                TaskNotification::create($payload);
                $notifiedIds[] = (int) $recipient->id;

                $pushService->sendToUser(
                    $recipient,
                    $title,
                    $message,
                    ['todo_list_id' => $task->id, 'type' => $type],
                    'todo-new-tasks'
                );
            }

            return $notifiedIds;
        } catch (\Throwable $e) {
            Log::error('Failed to send task interaction notifications', [
                'todo_list_id' => $task->id,
                'type' => $type,
                'error' => $e->getMessage(),
            ]);

            return [];
        }
    }
}
