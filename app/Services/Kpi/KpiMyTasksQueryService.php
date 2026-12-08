<?php

namespace App\Services\Kpi;

use App\Models\Kpi\KpiTaskInstance;
use App\Models\TodoList;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

class KpiMyTasksQueryService
{
    public function __construct(
        protected KpiTaskInstanceGenerator $generator
    ) {}

    /**
     * Retrieve open KPI task instances and must-do summary for a target user & month.
     * Shared by both web (/kpi/tasks) and mobile (/api/v1/mobile/tasks) endpoints.
     */
    public function getTasksPayload(
        User $authUser,
        ?string $requestedMonth = null,
        ?int $targetUserId = null,
        bool $isSuperAdmin = false,
        ?int $page = null,
        ?int $perPage = null
    ): array {
        $selectedMonth = $this->resolveSelectedMonth($requestedMonth);
        $resolvedUserId = $targetUserId ?? (int) $authUser->id;

        // Generate current-month instances only when viewing own tasks
        if ($resolvedUserId === (int) $authUser->id && $selectedMonth === now()->format('Y-m')) {
            $this->generator->generateForUser($authUser);
        }

        $monthStart = Carbon::createFromFormat('Y-m', $selectedMonth)->startOfMonth();
        $monthEnd = $monthStart->copy()->endOfMonth();

        $instances = KpiTaskInstance::query()
            ->with([
                'template.group',
                'assignment.firstApprover',
                'assignment.finalApprover',
                'submissions' => fn ($query) => $query->latest('sequence')->latest('id'),
                'todoList.status',
            ])
            ->withCount('submissions')
            ->where('user_id', $resolvedUserId)
            ->where(function ($query) use ($monthStart, $monthEnd) {
                $query
                    ->where(function ($daily) use ($monthStart, $monthEnd) {
                        $daily
                            ->where('period_type', 'daily')
                            ->whereBetween('task_date', [$monthStart->toDateString(), $monthEnd->toDateString()]);
                    })
                    ->orWhere(function ($weekly) use ($monthStart, $monthEnd) {
                        $weekly
                            ->where('period_type', 'weekly')
                            ->whereDate('period_start', '<=', $monthEnd->toDateString())
                            ->whereDate('period_end', '>=', $monthStart->toDateString());
                    })
                    ->orWhere(function ($monthly) use ($monthStart, $monthEnd) {
                        $monthly
                            ->where('period_type', 'monthly')
                            ->whereDate('period_start', $monthStart->toDateString())
                            ->whereDate('period_end', $monthEnd->toDateString());
                    })
                    ->orWhere(function ($onDemand) use ($monthStart, $monthEnd) {
                        $onDemand
                            ->whereIn('period_type', ['on_demand', 'todo_on_demand'])
                            ->where(function ($onDemandDate) use ($monthStart, $monthEnd) {
                                $onDemandDate
                                    ->whereBetween('task_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
                                    ->orWhereBetween('period_start', [$monthStart->toDateString(), $monthEnd->toDateString()])
                                    ->orWhereBetween('period_end', [$monthStart->toDateString(), $monthEnd->toDateString()]);
                            });
                    });
            })
            ->orderBy('due_at')
            ->orderBy('period_index')
            ->get();

        // Batch-load linked TodoList records for on-demand instances without todo_list_id (eliminates N+1)
        $orphanOnDemandIds = $instances
            ->filter(fn (KpiTaskInstance $inst) => !$inst->todo_list_id && $this->isOnDemandInstance($inst))
            ->pluck('id')
            ->all();

        $linkedTodosByInstanceId = !empty($orphanOnDemandIds)
            ? TodoList::with('status')->whereIn('kpi_task_instance_id', $orphanOnDemandIds)->get()->keyBy('kpi_task_instance_id')
            : collect();

        // Batch-check if any sibling instance for the same todo_list_id is already submitted/finalized
        $todoListIds = $instances->pluck('todo_list_id')->filter()->unique()->values()->all();
        $lockedTodoListIds = !empty($todoListIds)
            ? KpiTaskInstance::query()
                ->whereIn('todo_list_id', $todoListIds)
                ->whereIn('status', ['waiting_first_approval', 'waiting_final_approval', 'passed', 'failed_late', 'failed_missed'])
                ->pluck('todo_list_id')
                ->unique()
                ->flip()
            : collect();

        $canModify = (int) $authUser->id === $resolvedUserId;
        $now = now();
        $todayStart = $now->copy()->startOfDay();
        $todayEnd = $now->copy()->endOfDay();
        $todayStr = $todayStart->toDateString();

        $openTasks = $instances
            ->filter(fn (KpiTaskInstance $inst) => !$this->isFinalized($inst))
            ->map(function (KpiTaskInstance $instance) use (
                $linkedTodosByInstanceId,
                $lockedTodoListIds,
                $canModify,
                $isSuperAdmin,
                $now,
                $todayStart,
                $todayEnd,
                $todayStr
            ) {
                $todoClosed = $this->isTodoTaskClosed($instance, $linkedTodosByInstanceId);
                $todoAlreadySubmitted = $instance->todo_list_id !== null && $lockedTodoListIds->has($instance->todo_list_id);
                $isOverdue = $instance->due_at ? Carbon::parse($instance->due_at)->lt($now) : false;
                $isWaitingApproval = Str::startsWith((string) $instance->status, 'waiting_')
                    || in_array((string) $instance->status, ['submitted', 'pending_approval'], true);
                $isRejected = $instance->status === 'rejected';
                $isOnDemand = $this->isOnDemandInstance($instance);
                $windowClosed = $this->submissionWindowClosed($instance);
                $latestSubmission = $instance->submissions->first();
                $submittedAt = $instance->submitted_at ?? $latestSubmission?->submitted_at;
                $isSubmittedToday = $isWaitingApproval && $submittedAt
                    ? Carbon::parse($submittedAt)->betweenIncluded($todayStart, $todayEnd)
                    : false;

                $isDueToday = false;
                if ($instance->due_at) {
                    $isDueToday = Carbon::parse($instance->due_at)->betweenIncluded($todayStart, $todayEnd);
                } elseif (($instance->task_date?->toDateString() ?? $instance->period_start?->toDateString()) === $todayStr) {
                    $isDueToday = true;
                }

                $template = $instance->template;
                $requiredImageCount = $instance->required_image_count !== null
                    ? (int) $instance->required_image_count
                    : null;
                $minImages = $requiredImageCount ?? (int) ($template?->min_images ?? 0);
                $maxImages = $requiredImageCount ?? ($template?->max_images !== null ? (int) $template->max_images : null);

                $canSubmitInitial = $canModify
                    && $todoClosed
                    && !$todoAlreadySubmitted
                    && !($template?->requires_table)
                    && (!$windowClosed || $isOnDemand)
                    && in_array($instance->status, ['pending', 'rejected'], true);

                $canResubmitWaiting = $canModify
                    && $todoClosed
                    && !($template?->requires_table)
                    && (!$windowClosed || $isOnDemand)
                    && $isWaitingApproval;

                $canSubmit = $canSubmitInitial || $canResubmitWaiting;

                $canDirectSubmitNoEvidence = $canSubmitInitial
                    && $template
                    && !$template->requires_images
                    && !$template->requires_table;

                $canResubmitOverdue = $isSuperAdmin
                    && $todoClosed
                    && $isOverdue
                    && in_array($instance->status, ['pending', 'rejected'], true)
                    && $template
                    && !$template->requires_table;

                $category = match (true) {
                    $isWaitingApproval => 'waiting',
                    $instance->period_type === 'daily' => 'daily',
                    $instance->period_type === 'weekly' => 'weekly',
                    $instance->period_type === 'monthly' => 'monthly',
                    default => 'on_demand',
                };

                $isMustDo = !$isWaitingApproval && ($isOverdue || $isRejected || $isDueToday);

                return [
                    'id' => $instance->id,
                    'title' => $template?->title ?? 'Untitled Task',
                    'period_type' => $instance->period_type,
                    'category' => $category,
                    'status' => (string) $instance->status,
                    'task_date' => $instance->task_date?->toDateString(),
                    'period_start' => $instance->period_start?->toDateString(),
                    'period_end' => $instance->period_end?->toDateString(),
                    'due_at' => $instance->due_at?->toIso8601String(),
                    'due_label' => $instance->due_at ? $instance->due_at->format('M j, H:i') : 'No cutoff',
                    'submission_window_label' => $this->submissionWindowEndsAt($instance)?->format('Y-m-d H:i') ?? 'N/A',
                    'window_closed' => $windowClosed,
                    'is_overdue' => $isOverdue && !$isWaitingApproval,
                    'is_rejected' => $isRejected,
                    'is_due_today' => $isDueToday && !$isWaitingApproval,
                    'is_waiting_approval' => $isWaitingApproval,
                    'is_submitted_today' => $isSubmittedToday,
                    'submitted_at' => $submittedAt ? Carbon::parse($submittedAt)->toIso8601String() : null,
                    'is_must_do' => $isMustDo,
                    'is_on_demand' => $isOnDemand,
                    'todo_closed' => $todoClosed,
                    'todo_task_text' => $instance->todoList?->task ?? $linkedTodosByInstanceId->get($instance->id)?->task,
                    'submissions_count' => (int) ($instance->submissions_count ?? 0),
                    'required_image_count' => $requiredImageCount,
                    'failure_reason' => $instance->failure_reason,
                    'latest_rejection_reason' => $latestSubmission?->rejection_reason,
                    'can_submit' => $canSubmit,
                    'can_direct_submit_no_evidence' => $canDirectSubmitNoEvidence,
                    'can_resubmit_overdue' => $canResubmitOverdue,
                    'template' => $template ? [
                        'id' => $template->id,
                        'title' => $template->title,
                        'description' => $template->description,
                        'guideline' => $template->guideline,
                        'frequency' => $template->frequency,
                        'requires_images' => (bool) $template->requires_images,
                        'requires_table' => (bool) $template->requires_table,
                        'min_images' => $minImages,
                        'max_images' => $maxImages,
                        'image_remark_required' => (bool) $template->image_remark_required,
                        'group_name' => $template->group?->name ?? 'No KPI Group',
                    ] : null,
                    'approvers' => [
                        'first' => $instance->assignment?->firstApprover?->name,
                        'final' => $instance->assignment?->finalApprover?->name,
                    ],
                ];
            })
            ->values();

        $mustDoSummary = [
            'total' => $openTasks->where('is_must_do', true)->count(),
            'overdue' => $openTasks->where('is_overdue', true)->count(),
            'rejected' => $openTasks->where('is_rejected', true)->count(),
            'due_today' => $openTasks->where('is_due_today', true)->count(),
            'waiting' => $openTasks->where('is_waiting_approval', true)->count(),
        ];

        $total = $openTasks->count();
        $pagination = null;
        $data = $openTasks->all();

        if ($page !== null || $perPage !== null) {
            $resolvedPerPage = max(1, min(100, (int) ($perPage ?? 20)));
            $resolvedPage = max(1, (int) ($page ?? 1));
            $lastPage = max(1, (int) ceil($total / $resolvedPerPage));
            $data = $openTasks->forPage($resolvedPage, $resolvedPerPage)->values()->all();
            $pagination = [
                'current_page' => $resolvedPage,
                'per_page' => $resolvedPerPage,
                'total' => $total,
                'last_page' => $lastPage,
                'has_more' => $resolvedPage < $lastPage,
            ];
        }

        $monthlyProgress = $this->buildMonthlyProgress(
            $resolvedUserId,
            $instances,
            $monthStart,
            $monthEnd,
            $now
        );

        return [
            'selected_month' => $selectedMonth,
            'month_options' => $this->monthOptions(),
            'can_modify' => $canModify,
            'data' => $data,
            'must_do_summary' => $mustDoSummary,
            'monthly_progress' => $monthlyProgress,
            'pagination' => $pagination,
        ];
    }

    /**
     * Build current-month KPI status chart metrics:
     * - Group pass rate (passed_groups / total_groups) using KpiMonthlyAuditService rules
     * - Daily tasks passed/total from month start to current date
     * - Weekly tasks passed/total from month start to current week end
     * - Monthly tasks passed/total for the selected month
     */
    protected function buildMonthlyProgress(
        int $userId,
        Collection $instances,
        Carbon $monthStart,
        Carbon $monthEnd,
        Carbon $now
    ): array {
        $passedGroups = 0;
        $totalGroups = 0;
        $overallGroupDetails = [];

        try {
            $audit = app(KpiMonthlyAuditService::class)->buildAuditMatrix(
                $userId,
                $monthStart->copy()->startOfDay(),
                $monthEnd->copy()->endOfDay()
            );
            $groupSummaries = $audit['group_summaries'] ?? collect();
            $totalGroups = $groupSummaries->count();
            $passedGroups = $groupSummaries
                ->filter(fn ($g) => ($g['passes_rule'] ?? false) === true)
                ->count();
            $overallGroupDetails = $groupSummaries
                ->map(function ($g) {
                    $p = (int) ($g['passed'] ?? $g['summary']['passed_count'] ?? 0);
                    $t = (int) ($g['must_do'] ?? $g['summary']['must_do_count'] ?? 0);
                    $pct = $t > 0 ? (int) round(($p / $t) * 100) : (($g['passes_rule'] ?? false) ? 100 : 0);
                    return [
                        'group_name' => (string) ($g['group_name'] ?? $g['name'] ?? 'General'),
                        'passed' => $p,
                        'total' => $t,
                        'percentage' => $pct,
                        'passes_rule' => (bool) ($g['passes_rule'] ?? false),
                    ];
                })
                ->values()
                ->all();
        } catch (\Throwable $e) {
            // Safe fallback if audit matrix cannot be evaluated
        }

        $todayStr = $now->copy()->gt($monthEnd)
            ? $monthEnd->toDateString()
            : $now->toDateString();

        $weekEndCap = $now->copy()->endOfWeek();
        if ($weekEndCap->gt($monthEnd)) {
            $weekEndCap = $monthEnd->copy();
        }
        $monthStartStr = $monthStart->toDateString();
        $weekEndStr = $weekEndCap->toDateString();

        $eligible = $instances->filter(fn (KpiTaskInstance $inst) => $inst->status !== 'excluded');

        // Daily: month start -> current date
        $dailyTasks = $eligible->filter(function (KpiTaskInstance $inst) use ($monthStartStr, $todayStr) {
            if ($inst->period_type !== 'daily') {
                return false;
            }
            $dateStr = $inst->task_date?->toDateString()
                ?? $inst->due_at?->toDateString();
            return $dateStr !== null && $dateStr >= $monthStartStr && $dateStr <= $todayStr;
        });

        // Weekly: month start -> current week end
        $weeklyTasks = $eligible->filter(function (KpiTaskInstance $inst) use ($monthStartStr, $weekEndStr) {
            if ($inst->period_type !== 'weekly') {
                return false;
            }
            $pStart = $inst->period_start?->toDateString() ?? $inst->task_date?->toDateString();
            $pEnd = $inst->period_end?->toDateString() ?? $inst->due_at?->toDateString() ?? $pStart;
            if ($pStart === null || $pEnd === null) {
                return false;
            }
            return $pStart <= $weekEndStr && $pEnd >= $monthStartStr;
        });

        // Monthly: current month
        $monthlyTasks = $eligible->filter(fn (KpiTaskInstance $inst) => $inst->period_type === 'monthly');

        $summarizeByGroup = function (Collection $bucket): array {
            return $bucket
                ->groupBy(fn (KpiTaskInstance $inst) => $inst->template?->group?->name ?: 'General')
                ->map(function (Collection $groupItems, string $groupName) {
                    $total = $groupItems->count();
                    $passed = $groupItems->where('status', 'passed')->count();
                    return [
                        'group_name' => $groupName,
                        'passed' => $passed,
                        'total' => $total,
                        'percentage' => $total > 0 ? (int) round(($passed / $total) * 100) : 0,
                    ];
                })
                ->sortBy('group_name')
                ->values()
                ->all();
        };

        $summarizeByTemplate = function (Collection $bucket): array {
            return $bucket
                ->groupBy(fn (KpiTaskInstance $inst) => (string) ($inst->task_template_id ?: ($inst->template?->title ?: 'general')))
                ->map(function (Collection $tplItems) {
                    $first = $tplItems->first();
                    $total = $tplItems->count();
                    $passed = $tplItems->where('status', 'passed')->count();
                    return [
                        'template_title' => (string) ($first?->template?->title ?: 'Untitled KPI'),
                        'group_name' => (string) ($first?->template?->group?->name ?: 'General'),
                        'passed' => $passed,
                        'total' => $total,
                        'percentage' => $total > 0 ? (int) round(($passed / $total) * 100) : 0,
                    ];
                })
                ->sortBy('template_title')
                ->values()
                ->all();
        };

        return [
            'month_label' => $monthStart->format('F Y'),
            'passed_groups' => $passedGroups,
            'total_groups' => $totalGroups,
            'passed_percentage' => $totalGroups > 0
                ? (int) round(($passedGroups / $totalGroups) * 100)
                : 0,
            'groups' => $overallGroupDetails,
            'daily' => [
                'passed' => $dailyTasks->where('status', 'passed')->count(),
                'total' => $dailyTasks->count(),
                'groups' => $summarizeByGroup($dailyTasks),
                'templates' => $summarizeByTemplate($dailyTasks),
            ],
            'weekly' => [
                'passed' => $weeklyTasks->where('status', 'passed')->count(),
                'total' => $weeklyTasks->count(),
                'groups' => $summarizeByGroup($weeklyTasks),
                'templates' => $summarizeByTemplate($weeklyTasks),
            ],
            'monthly' => [
                'passed' => $monthlyTasks->where('status', 'passed')->count(),
                'total' => $monthlyTasks->count(),
                'groups' => $summarizeByGroup($monthlyTasks),
                'templates' => $summarizeByTemplate($monthlyTasks),
            ],
        ];
    }

    public function resolveSelectedMonth(?string $requestedMonth): string
    {
        $month = (string) ($requestedMonth ?: now()->format('Y-m'));

        return in_array($month, $this->allowedMonthValues(), true)
            ? $month
            : now()->format('Y-m');
    }

    public function allowedMonthValues(): array
    {
        return [
            now()->format('Y-m'),
            now()->copy()->subMonth()->format('Y-m'),
        ];
    }

    public function monthOptions(): array
    {
        $current = now()->startOfMonth();
        $previous = now()->copy()->subMonth()->startOfMonth();

        return [
            ['value' => $current->format('Y-m'), 'label' => $current->format('F Y')],
            ['value' => $previous->format('Y-m'), 'label' => $previous->format('F Y')],
        ];
    }

    public function isTodoTaskClosed(KpiTaskInstance $instance, ?Collection $linkedTodosByInstanceId = null): bool
    {
        $todoTask = $instance->relationLoaded('todoList')
            ? $instance->todoList
            : ($instance->todo_list_id ? TodoList::with('status')->find($instance->todo_list_id) : null);

        if (!$todoTask && $instance->id && $this->isOnDemandInstance($instance)) {
            $todoTask = $linkedTodosByInstanceId
                ? $linkedTodosByInstanceId->get($instance->id)
                : TodoList::with('status')->where('kpi_task_instance_id', $instance->id)->first();
        }

        if (!$todoTask) {
            return true;
        }

        return $todoTask->isClosed();
    }

    public function isOnDemandInstance(KpiTaskInstance $instance): bool
    {
        return in_array($instance->period_type, ['on_demand', 'todo_on_demand'], true);
    }

    public function isFinalized(KpiTaskInstance $instance): bool
    {
        return in_array($instance->status, ['passed', 'failed_late', 'failed_missed', 'excluded'], true);
    }

    public function submissionWindowClosed(KpiTaskInstance $instance): bool
    {
        $windowEnd = $this->submissionWindowEndsAt($instance);

        return $windowEnd ? now()->gt($windowEnd) : false;
    }

    public function submissionWindowEndsAt(KpiTaskInstance $instance): ?Carbon
    {
        if ($this->isPreviousMonthInstance($instance)) {
            return now()->copy()->endOfMonth();
        }

        return match ($instance->period_type) {
            'daily' => $instance->task_date ? Carbon::parse($instance->task_date)->endOfDay() : null,
            default => $instance->period_end ? Carbon::parse($instance->period_end)->endOfDay() : null,
        };
    }

    public function isPreviousMonthInstance(KpiTaskInstance $instance): bool
    {
        $anchor = match ($instance->period_type) {
            'daily' => $instance->task_date,
            default => $instance->period_end ?? $instance->period_start,
        };

        if (!$anchor) {
            return false;
        }

        $previousMonth = now()->copy()->subMonth()->startOfMonth();

        return Carbon::parse($anchor)->format('Y-m') === $previousMonth->format('Y-m');
    }
}
