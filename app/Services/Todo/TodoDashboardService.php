<?php

namespace App\Services\Todo;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\TaskComment;
use App\Models\TodoCategory;
use App\Models\TodoDueTime;
use App\Models\TodoList;
use App\Models\TodoPriority;
use App\Models\TodoStatus;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class TodoDashboardService
{
    /**
     * Build the Stage 1 Smart Todo Dashboard payload for the authenticated user.
     * All deadline calculations use the application's configured timezone.
     */
    public function getDashboardPayload(
        User $user,
        ?Carbon $referenceNow = null,
        string $scope = 'personal'
    ): array {
        $resolvedScope = $scope === 'department' && $user->department_id ? 'department' : 'personal';
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = ($referenceNow ? $referenceNow->copy() : now())->timezone($tz);
        $todayStart = $now->copy()->startOfDay();
        $todayEnd = $now->copy()->endOfDay();
        $tomorrowStart = $todayStart->copy()->addDay();
        $tomorrowEnd = $tomorrowStart->copy()->endOfDay();
        $next3End = $todayStart->copy()->addDays(3)->endOfDay();
        $next7End = $todayStart->copy()->addDays(7)->endOfDay();

        $closedStatusIds = $this->getClosedStatusIds();
        $cancelledStatusIds = $this->getCancelledStatusIds();
        $excludedOpenStatusIds = array_values(array_unique(array_merge($closedStatusIds, $cancelledStatusIds)));

        $hasKpiAssignments = Schema::hasTable('kpi_task_assignments');
        $hasKpiInstances = Schema::hasTable('kpi_task_instances');

        $userKpiTemplateIds = $hasKpiAssignments
            ? KpiTaskAssignment::query()
                ->where('user_id', $user->id)
                ->where('is_active', true)
                ->pluck('task_template_id')
                ->filter()
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->values()
                ->all()
            : [];

        // Base user scope:
        // - 'department': all tasks requested by, assigned to, or created by the user's department.
        // - 'personal': tasks assigned to the user, created by the user when unassigned,
        //   or indirectly related via a KPI template that the user is also assigned to.
        $userScope = function (Builder $query) use ($user, $userKpiTemplateIds, $hasKpiInstances, $resolvedScope) {
            if ($resolvedScope === 'department' && $user->department_id) {
                $deptId = (int) $user->department_id;
                $query->where(function (Builder $q) use ($deptId) {
                    $q->where('requested_by_department_id', $deptId)
                        ->orWhereHas('assignedUser', function (Builder $au) use ($deptId) {
                            $au->where('department_id', $deptId);
                        })
                        ->orWhereHas('createdByUser', function (Builder $cu) use ($deptId) {
                            $cu->where('department_id', $deptId);
                        });
                });

                return;
            }

            $query->where(function (Builder $q) use ($user, $userKpiTemplateIds, $hasKpiInstances) {
                $q->where('assigned_user_id', $user->id)
                    ->orWhere(function (Builder $unassigned) use ($user) {
                        $unassigned->whereNull('assigned_user_id')
                            ->where('created_by_user_id', $user->id);
                    });

                if (!empty($userKpiTemplateIds)) {
                    $q->orWhereHas('dueTime', function (Builder $dt) use ($userKpiTemplateIds) {
                        $dt->whereIn('kpi_task_template_id', $userKpiTemplateIds);
                    });
                }

                if ($hasKpiInstances) {
                    $q->orWhereHas('kpiTaskInstance', function (Builder $ki) use ($user, $userKpiTemplateIds) {
                        $ki->where('user_id', $user->id);
                        if (!empty($userKpiTemplateIds)) {
                            $ki->orWhereIn('task_template_id', $userKpiTemplateIds);
                        }
                    })->orWhereHas('kpiTaskInstances', function (Builder $kis) use ($user, $userKpiTemplateIds) {
                        $kis->where('user_id', $user->id);
                        if (!empty($userKpiTemplateIds)) {
                            $kis->orWhereIn('task_template_id', $userKpiTemplateIds);
                        }
                    });
                }
            });
        };

        // 1. SQL-aggregated overview counts (avoids loading all historical completed rows)
        $completedTodayCount = TodoList::query()
            ->tap($userScope)
            ->whereNotNull('closed_at')
            ->whereBetween('closed_at', [$todayStart, $todayEnd])
            ->when(!empty($cancelledStatusIds), fn (Builder $q) => $q->where(function (Builder $sub) use ($cancelledStatusIds) {
                $sub->whereNull('todo_status_id')->orWhereNotIn('todo_status_id', $cancelledStatusIds);
            }))
            ->count();

        $openBaseQuery = TodoList::query()
            ->tap($userScope)
            ->whereNull('closed_at')
            ->when(!empty($excludedOpenStatusIds), fn (Builder $q) => $q->where(function (Builder $sub) use ($excludedOpenStatusIds) {
                $sub->whereNull('todo_status_id')->orWhereNotIn('todo_status_id', $excludedOpenStatusIds);
            }));

        $remainingCount = (clone $openBaseQuery)->count();
        $overdueCount = (clone $openBaseQuery)
            ->whereNotNull('due_date')
            ->where('due_date', '<', $now)
            ->count();

        $dueTodayCount = (clone $openBaseQuery)
            ->whereNotNull('due_date')
            ->where('due_date', '>=', $now)
            ->where('due_date', '<=', $todayEnd)
            ->count();

        $totalTodayEligible = $completedTodayCount + $remainingCount;
        $completionPercentage = $totalTodayEligible > 0
            ? (int) round(($completedTodayCount / $totalTodayEligible) * 100)
            : 0;

        $taskRelations = [
            'status:id,status,color_code',
            'priority:id,level,rank,color_code',
            'dueTime.category:id,name,department_id',
            'dueTime.priority:id,level,rank,color_code',
            'dueTime.kpiTemplate',
            'kpiTaskInstance.template',
            'kpiTaskInstances.template',
            'assignedUser:id,name',
            'createdByUser:id,name',
            'department:id,name',
            'requestedByBranch:id,name',
            'comments' => fn ($q) => $q
                ->where('comment_type', 'action_step')
                ->where('action_status', 'pending'),
        ];

        // 2. Load open tasks (bounded & eager-loaded, no N+1)
        $openTasks = (clone $openBaseQuery)
            ->with($taskRelations)
            ->withCount('comments')
            ->orderByRaw('CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC')
            ->orderBy('due_date', 'asc')
            ->limit(250)
            ->get();

        // Also include tasks completed today so users can see & undo them in Today's List
        $completedTodayTasks = TodoList::query()
            ->tap($userScope)
            ->with($taskRelations)
            ->withCount('comments')
            ->whereNotNull('closed_at')
            ->whereBetween('closed_at', [$todayStart, $todayEnd])
            ->when(!empty($cancelledStatusIds), fn (Builder $q) => $q->where(function (Builder $sub) use ($cancelledStatusIds) {
                $sub->whereNull('todo_status_id')->orWhereNotIn('todo_status_id', $cancelledStatusIds);
            }))
            ->orderByDesc('closed_at')
            ->limit(50)
            ->get();

        $formattedOpen = $openTasks->map(fn (TodoList $task) => $this->formatTask($task, $now, $todayStart, $todayEnd, $tz, $user));
        $formattedCompletedToday = $completedTodayTasks->map(fn (TodoList $task) => $this->formatTask($task, $now, $todayStart, $todayEnd, $tz, $user));

        // 3. Attention Required: Overdue, Critical, or Due Today
        $attentionRequired = $formattedOpen
            ->filter(fn (array $t) => $t['is_overdue'] || $t['is_due_today'] || $t['priority_level'] === 'critical')
            ->sortBy([
                fn (array $a, array $b) => ($b['is_overdue'] ? 1 : 0) <=> ($a['is_overdue'] ? 1 : 0),
                fn (array $a, array $b) => $a['priority_rank'] <=> $b['priority_rank'],
                fn (array $a, array $b) => ($a['due_date'] ?? '9999') <=> ($b['due_date'] ?? '9999'),
            ])
            ->values()
            ->all();

        // 4. Today's Task List: overdue + due today + undated open tasks + completed today
        $todayTasks = $formattedOpen
            ->filter(fn (array $t) => $t['is_overdue'] || $t['is_due_today'] || $t['due_date'] === null)
            ->concat($formattedCompletedToday)
            ->values()
            ->all();

        // 5. Upcoming Deadlines (strictly after today)
        $tomorrow = [];
        $next3Days = [];
        $next7Days = [];
        $later = [];

        foreach ($formattedOpen as $item) {
            if (!$item['due_date']) {
                continue;
            }
            $due = Carbon::parse($item['due_date'])->timezone($tz);
            if ($due->lte($todayEnd)) {
                continue;
            }
            if ($due->betweenIncluded($tomorrowStart, $tomorrowEnd)) {
                $tomorrow[] = $item;
            } elseif ($due->lte($next3End)) {
                $next3Days[] = $item;
            } elseif ($due->lte($next7End)) {
                $next7Days[] = $item;
            } else {
                $later[] = $item;
            }
        }

        // 6. Greeting & status badge
        $hour = (int) $now->format('G');
        $greeting = match (true) {
            $hour < 12 => 'Good morning!',
            $hour < 17 => 'Good afternoon!',
            default => 'Good evening!',
        };

        $overviewStatus = $overdueCount > 0 ? 'Attention needed' : 'On track';

        return [
            'scope' => $resolvedScope,
            'overview' => [
                'greeting' => $greeting,
                'user_name' => $user->name,
                'date_label' => $now->format('l, M j'),
                'timezone' => $tz,
                'remaining' => $remainingCount,
                'completed_today' => $completedTodayCount,
                'overdue' => $overdueCount,
                'due_today' => $dueTodayCount,
                'total_today' => $totalTodayEligible,
                'completion_percentage' => $completionPercentage,
                'status_label' => $overviewStatus,
            ],
            'approval_needed' => $this->getPendingApprovalsForUser($user, $tz),
            'attention_required' => $attentionRequired,
            'today_tasks' => $todayTasks,
            'upcoming' => [
                'tomorrow' => $tomorrow,
                'next_3_days' => $next3Days,
                'next_7_days' => $next7Days,
                'later' => $later,
                'counts' => [
                    'tomorrow' => count($tomorrow),
                    'next_3_days' => count($next3Days),
                    'next_7_days' => count($next7Days),
                    'later' => count($later),
                    'total' => count($tomorrow) + count($next3Days) + count($next7Days) + count($later),
                ],
            ],
            'options' => [
                'branches' => Branch::orderBy('name')->get(['id', 'name']),
                'departments' => Department::orderBy('name')->get(['id', 'name']),
                'categories' => TodoCategory::orderBy('name')->get(['id', 'name', 'department_id']),
                'priorities' => TodoPriority::orderBy('rank')->get(['id', 'level', 'rank', 'color_code']),
                'statuses' => TodoStatus::get(['id', 'status', 'color_code']),
                'due_times' => TodoDueTime::with(['category:id,name,department_id', 'priority:id,level,rank'])
                    ->get()
                    ->map(fn (TodoDueTime $dt) => [
                        'id' => $dt->id,
                        'todo_category_id' => $dt->todo_category_id,
                        'todo_priority_id' => $dt->todo_priority_id,
                        'department_id' => $dt->category?->department_id,
                        'category_name' => $dt->category?->name ?? 'General',
                        'priority_level' => $dt->priority?->level ?? 'Medium',
                        'duration' => $dt->duration,
                        'description' => $dt->description,
                        'generate_kpi_instance' => (bool) $dt->generate_kpi_instance,
                        'label' => ($dt->priority?->level ?? 'Standard') . ' · ' . $dt->duration . 'h',
                    ])
                    ->values()
                    ->all(),
                'users' => User::query()
                    ->where('suspended', false)
                    ->orderBy('name')
                    ->get(['id', 'name', 'department_id', 'branch_id']),
                'user_branch_id' => $user->branch_id,
                'user_department_id' => $user->department_id,
            ],
        ];
    }

    /**
     * Format a single TodoList model into a consistent, frontend-ready structure.
     */
    public function formatTask(
        TodoList $task,
        Carbon $now,
        Carbon $todayStart,
        Carbon $todayEnd,
        string $tz,
        ?User $viewer = null
    ): array {
        $isCompleted = $task->closed_at !== null || $task->isClosed();
        $due = $task->due_date ? $task->due_date->copy()->timezone($tz) : null;

        $isOverdue = !$isCompleted && $due !== null && $due->lt($now);
        $isDueToday = !$isCompleted && $due !== null && $due->gte($now) && $due->lte($todayEnd);

        $daysOverdue = $isOverdue
            ? max(1, (int) $due->copy()->startOfDay()->diffInDays($todayStart))
            : 0;

        $daysRemaining = (!$isCompleted && $due !== null && $due->gt($todayEnd))
            ? (int) $todayStart->diffInDays($due->copy()->startOfDay())
            : 0;

        // Resolve priority: direct override first, then dueTime priority, else Medium
        $priorityModel = $task->priority ?? $task->dueTime?->priority;
        $priorityLabel = $priorityModel?->level ?? 'Medium';
        $priorityLevel = $this->normalizePriorityLevel($priorityLabel);
        $priorityRank = match ($priorityLevel) {
            'critical' => 1,
            'high' => 2,
            'medium' => 3,
            default => 4,
        };

        // Distinguish missing estimate (null) from explicit 0
        $estimatedMinutes = $task->estimated_minutes;
        if ($estimatedMinutes === null && $task->dueTime && $task->dueTime->duration > 0) {
            $estimatedMinutes = (int) round($task->dueTime->duration * 60);
        }

        $dueLabel = 'No deadline';
        if ($due) {
            if ($isOverdue) {
                $dueLabel = $daysOverdue === 1 ? '1 day late' : "{$daysOverdue} days late";
            } elseif ($isDueToday) {
                $dueLabel = 'Today, ' . $due->format('g:i A');
            } elseif ($due->isSameDay($todayStart->copy()->addDay())) {
                $dueLabel = 'Tomorrow, ' . $due->format('g:i A');
            } else {
                $dueLabel = $due->format('M j, g:i A');
            }
        }

        // Resolve related KPI task instance & template evidence requirements
        $kpiInstance = null;
        if ($task->relationLoaded('kpiTaskInstances') && $task->kpiTaskInstances->isNotEmpty()) {
            $kpiInstance = $viewer
                ? ($task->kpiTaskInstances->firstWhere('user_id', $viewer->id) ?? $task->kpiTaskInstances->first())
                : $task->kpiTaskInstances->first();
        } elseif ($task->relationLoaded('kpiTaskInstance') && $task->kpiTaskInstance) {
            $kpiInstance = $task->kpiTaskInstance;
        }

        $kpiTemplate = $kpiInstance?->template ?? ($task->relationLoaded('dueTime') ? $task->dueTime?->kpiTemplate : null);
        $requiresImages = (bool) ($kpiTemplate?->requires_images ?? false);
        $requiredImageCount = $requiresImages
            ? max(1, (int) ($kpiInstance?->required_image_count ?? $kpiTemplate?->min_images ?? 1))
            : 0;
        $imageRemarkRequired = (bool) ($kpiTemplate?->image_remark_required ?? false);

        // Check if a close/status_change or due_date_change action_step request is already pending
        $hasPendingCloseRequest = false;
        $hasPendingDueDateRequest = false;
        if ($task->relationLoaded('comments')) {
            $hasPendingCloseRequest = $task->comments->contains(function ($c) {
                return $c->comment_type === 'action_step'
                    && $c->action_status === 'pending'
                    && (($c->action_data['type'] ?? null) === 'status_change');
            });
            $hasPendingDueDateRequest = $task->comments->contains(function ($c) {
                return $c->comment_type === 'action_step'
                    && $c->action_status === 'pending'
                    && (($c->action_data['type'] ?? null) === 'due_date_change');
            });
        }

        // Self-requested tasks or SuperUser can close directly; otherwise send close request to requester
        $isSelfRequested = $viewer && (int) $task->created_by_user_id === (int) $viewer->id;
        $isSuperUser = $viewer && method_exists($viewer, 'isSuperUser') && $viewer->isSuperUser();
        $canDirectClose = (bool) ($isSelfRequested || $isSuperUser);

        return [
            'id' => $task->id,
            'title' => $task->task,
            'description' => $task->description,
            'status' => $task->status?->status ?? ($isCompleted ? 'Completed' : 'Open'),
            'is_completed' => $isCompleted,
            'closed_at' => $task->closed_at?->timezone($tz)->toIso8601String(),
            'priority' => ucfirst($priorityLevel),
            'priority_level' => $priorityLevel,
            'priority_rank' => $priorityRank,
            'priority_id' => $priorityModel?->id,
            'category_name' => $task->dueTime?->category?->name ?? 'General',
            'department_name' => $task->department?->name,
            'branch_name' => $task->requestedByBranch?->name,
            'due_time_id' => $task->todo_due_time_id,
            'due_time_hours' => $task->dueTime?->duration,
            'comments_count' => (int) ($task->comments_count ?? 0),
            'has_kpi_link' => $kpiInstance !== null || $task->kpi_task_instance_id !== null,
            'kpi_task_instance_id' => $kpiInstance?->id ?? $task->kpi_task_instance_id,
            'kpi_template_title' => $kpiTemplate?->title,
            'requires_images' => $requiresImages,
            'required_image_count' => $requiredImageCount,
            'image_remark_required' => $imageRemarkRequired,
            'has_pending_close_request' => $hasPendingCloseRequest,
            'has_pending_due_date_request' => $hasPendingDueDateRequest,
            'can_direct_close' => $canDirectClose,
            'due_date' => $due?->toIso8601String(),
            'due_label' => $dueLabel,
            'is_overdue' => $isOverdue,
            'is_due_today' => $isDueToday,
            'days_overdue' => $daysOverdue,
            'days_remaining' => $daysRemaining,
            'estimated_minutes' => $estimatedMinutes,
            'actual_minutes' => $task->actual_minutes,
            'is_blocked' => (bool) $task->is_blocked,
            'blocked_reason' => $task->blocked_reason,
            'assignee_name' => $task->assignedUser?->name,
            'requester_name' => $task->createdByUser?->name,
        ];
    }

    /**
     * Resolve IDs of TodoStatus records representing completed/closed states.
     */
    protected function getClosedStatusIds(): array
    {
        return TodoStatus::all()
            ->filter(function (TodoStatus $s) {
                $name = strtolower((string) $s->status);
                foreach (['complete', 'success', 'done', 'finish', 'close'] as $keyword) {
                    if (str_contains($name, $keyword)) {
                        return true;
                    }
                }
                return false;
            })
            ->pluck('id')
            ->all();
    }

    /**
     * Resolve IDs of TodoStatus records representing cancelled states.
     */
    protected function getCancelledStatusIds(): array
    {
        return TodoStatus::all()
            ->filter(function (TodoStatus $s) {
                $name = strtolower((string) $s->status);
                return str_contains($name, 'cancel');
            })
            ->pluck('id')
            ->all();
    }

    protected function normalizePriorityLevel(string $raw): string
    {
        $v = strtolower(trim($raw));
        if (str_contains($v, 'crit') || str_contains($v, 'urgent') || $v === 'p1') {
            return 'critical';
        }
        if (str_contains($v, 'high') || $v === 'p2') {
            return 'high';
        }
        if (str_contains($v, 'low') || $v === 'p4') {
            return 'low';
        }
        return 'medium';
    }

    /**
     * Fetch pending Todo action-step requests (close, due date change, status/resolver change)
     * that require approval from the current user (or their same department).
     */
    protected function getPendingApprovalsForUser(User $user, string $tz): array
    {
        $userDeptId = $user->department_id;
        $hasKpiTables = Schema::hasTable('kpi_task_instances') && Schema::hasTable('kpi_task_submissions');

        $withRelations = [
            'user:id,name',
            'todoList:id,task,closed_at,created_by_user_id,assigned_user_id,requested_by_department_id,kpi_task_instance_id',
            'todoList.createdByUser:id,name,department_id',
            'todoList.department:id,name',
        ];

        if ($hasKpiTables) {
            $withRelations[] = 'todoList.kpiTaskInstance.latestSubmission.images';
            $withRelations[] = 'todoList.kpiTaskInstances.latestSubmission.images';
        }

        $pendingComments = TaskComment::query()
            ->with($withRelations)
            ->where('comment_type', 'action_step')
            ->where('action_status', 'pending')
            ->where('user_id', '!=', $user->id)
            ->whereHas('todoList', function ($q) use ($user, $userDeptId) {
                $q->whereNull('closed_at')
                    ->where(function ($deptQuery) use ($user, $userDeptId) {
                        $deptQuery->where('created_by_user_id', $user->id);

                        if ($userDeptId) {
                            $deptQuery->orWhere('requested_by_department_id', $userDeptId)
                                ->orWhereHas('createdByUser', function ($creatorQuery) use ($userDeptId) {
                                    $creatorQuery->where('department_id', $userDeptId);
                                });
                        }
                    });
            })
            ->orderBy('created_at', 'desc')
            ->limit(30)
            ->get()
            ->filter(fn (TaskComment $c) => $c->canUserRespond((int) $user->id))
            ->values();

        $hostPrefix = request() ? request()->getSchemeAndHttpHost() : null;

        return $pendingComments->map(function (TaskComment $comment) use ($tz, $hostPrefix) {
            $task = $comment->todoList;
            $actionType = $comment->action_data['type'] ?? 'request';
            $requestLabel = match ($actionType) {
                'status_change' => 'Close Request',
                'due_date_change' => 'Due Date Change',
                'resolver_change' => 'Resolver Change',
                default => 'Pending Request',
            };

            return [
                'comment_id' => $comment->id,
                'todo_list_id' => $comment->todo_list_id,
                'task_title' => $task?->task ?? "Task #{$comment->todo_list_id}",
                'request_type' => $actionType,
                'request_label' => $requestLabel,
                'request_message' => $comment->comment,
                'requested_by_name' => $comment->user?->name ?? 'Resolver',
                'department_name' => $task?->department?->name,
                'new_due_date' => $comment->action_data['new_due_date'] ?? null,
                'created_at_label' => $comment->created_at
                    ? $comment->created_at->timezone($tz)->format('M j, g:i A')
                    : '',
                'evidence_images' => self::resolveEvidenceImagesForTodo($task, $comment, $hostPrefix),
            ];
        })->all();
    }

    /**
     * Resolve uploaded KPI evidence images associated with a Todo task or action-step comment.
     *
     * @return array<int, array{id: int, image_url: string, title: string|null}>
     */
    public static function resolveEvidenceImagesForTodo(
        ?TodoList $task,
        ?TaskComment $comment = null,
        ?string $hostPrefix = null
    ): array {
        if (!Schema::hasTable('kpi_task_submissions') || !Schema::hasTable('kpi_task_submission_images')) {
            return [];
        }

        $rawImages = collect();

        $submissionId = $comment?->action_data['kpi_submission_id'] ?? null;
        if ($submissionId) {
            $submission = KpiTaskSubmission::with('images')->find((int) $submissionId);
            if ($submission && $submission->images->isNotEmpty()) {
                $rawImages = $rawImages->concat($submission->images);
            }
        }

        if ($rawImages->isEmpty() && $task) {
            $directSubmission = $task->kpiTaskInstance?->latestSubmission;
            if ($directSubmission && $directSubmission->images->isNotEmpty()) {
                $rawImages = $rawImages->concat($directSubmission->images);
            }

            foreach ($task->kpiTaskInstances ?? [] as $instance) {
                $sub = $instance->latestSubmission;
                if ($sub && $sub->images->isNotEmpty()) {
                    $rawImages = $rawImages->concat($sub->images);
                }
            }
        }

        if ($rawImages->isEmpty()) {
            return [];
        }

        $seenPaths = [];
        $result = [];

        foreach ($rawImages as $img) {
            $path = trim((string) ($img->image_path ?? ''));
            if ($path === '' || isset($seenPaths[$path])) {
                continue;
            }
            $seenPaths[$path] = true;

            $url = Storage::disk('public')->url($path);
            if ($hostPrefix) {
                $parsedPath = parse_url($url, PHP_URL_PATH) ?: ('/storage/' . ltrim($path, '/'));
                $url = rtrim($hostPrefix, '/') . '/' . ltrim($parsedPath, '/');
            }

            $result[] = [
                'id' => (int) $img->id,
                'image_url' => $url,
                'title' => $img->title,
            ];
        }

        return $result;
    }
}
