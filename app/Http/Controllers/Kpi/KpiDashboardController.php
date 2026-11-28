<?php

namespace App\Http\Controllers\Kpi;

use App\Http\Controllers\Controller;
use App\Models\Kpi\KpiTaskApprovalStep;
use App\Models\Kpi\KpiTaskInstance;
use App\Services\Kpi\KpiMonthlyAuditService;
use App\Services\Kpi\KpiRuleEvaluationService;
use App\Services\Kpi\KpiTaskInstanceGenerator;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class KpiDashboardController extends Controller
{
    public function index(
        Request $request,
        KpiTaskInstanceGenerator $generator,
        KpiRuleEvaluationService $ruleEvaluator,
        KpiMonthlyAuditService $auditService
    ): Response {
        $user = Auth::user();
        if ($user) {
            $generator->generateForUser($user);
        }

        $period = $request->query('period', 'month');
        if (!in_array($period, ['week', 'month'], true)) {
            $period = 'month';
        }

        $monthStart = now()->startOfMonth();
        $monthEnd = now()->endOfMonth();
        $today = now()->toDateString();

        $currentMonthInstances = $this->queryInstancesInRange($monthStart, $monthEnd, $auditService, $user->id);

        $todayTasks = KpiTaskInstance::query()
            ->with(['group', 'template'])
            ->where('user_id', $user->id)
            ->where('period_type', 'daily')
            ->whereDate('task_date', $today)
            ->orderBy('due_at')
            ->get()
            ->map(fn (KpiTaskInstance $task) => [
                'id' => $task->id,
                'title' => $task->template?->title ?? 'Untitled Task',
                'group_name' => $task->group?->name ?? 'No KPI Group',
                'due_time' => $task->due_at ? $task->due_at->format('H:i') : 'No cutoff',
                'status' => (string) $task->status,
            ])
            ->values()
            ->all();

        $allPendingApprovals = KpiTaskApprovalStep::query()
            ->with([
                'submission.instance.template.group',
                'submission.instance.user',
                'submission.approvalSteps',
            ])
            ->where('approver_user_id', $user->id)
            ->where('status', 'pending')
            ->get()
            ->filter(fn (KpiTaskApprovalStep $step) => $this->isActionableApprovalStep($step))
            ->sortBy('created_at')
            ->values();

        $pendingApprovalsCount = $allPendingApprovals->count();

        $pendingApprovals = $allPendingApprovals
            ->take(5)
            ->map(fn (KpiTaskApprovalStep $step) => [
                'id' => $step->id,
                'title' => $step->submission?->instance?->template?->title ?? 'Untitled Task',
                'employee_name' => $step->submission?->instance?->user?->name ?? '-',
                'step_order' => $step->step_order,
                'submitted_at' => $step->submission?->submitted_at?->format('Y-m-d H:i') ?? '-',
            ])
            ->values()
            ->all();

        $metrics = $this->calculateMetrics($currentMonthInstances);

        $summaryCards = [
            [
                'key' => 'pass_rate',
                'label' => 'Month Pass Rate',
                'value' => number_format($metrics['pass_rate'], 2) . '%',
                'numeric' => $metrics['pass_rate'],
                'hint' => $metrics['passed_count'] . ' passed of ' . $metrics['must_do_count'] . ' must-do tasks',
            ],
            [
                'key' => 'completion_rate',
                'label' => 'Month Completion',
                'value' => number_format($metrics['completion_rate'], 2) . '%',
                'numeric' => $metrics['completion_rate'],
                'hint' => $metrics['completed_count'] . ' completed of ' . $metrics['must_do_count'],
            ],
            [
                'key' => 'on_time_rate',
                'label' => 'Month On-Time',
                'value' => number_format($metrics['on_time_rate'], 2) . '%',
                'numeric' => $metrics['on_time_rate'],
                'hint' => $metrics['on_time_count'] . ' on-time submissions this month',
            ],
            [
                'key' => 'pending_approvals',
                'label' => 'Pending Approvals',
                'value' => (string) $pendingApprovalsCount,
                'numeric' => $pendingApprovalsCount,
                'hint' => 'Queue items waiting for your review',
            ],
        ];

        $groupStats = $currentMonthInstances
            ->where('status', '!=', 'excluded')
            ->groupBy('kpi_group_id')
            ->map(function (Collection $instances) use ($ruleEvaluator) {
                $group = $instances->first()?->group;
                $groupMetrics = $this->calculateMetrics($instances);
                $ruleEvaluation = $group
                    ? $ruleEvaluator->evaluateGroup($group, $groupMetrics)
                    : null;

                return [
                    'group_id' => $group?->id ?? 0,
                    'group_name' => $group?->name ?? 'No KPI Group',
                    'must_do_count' => $groupMetrics['must_do_count'],
                    'passed_count' => $groupMetrics['passed_count'],
                    'failed_count' => $groupMetrics['failed_count'],
                    'completion_rate' => $groupMetrics['completion_rate'],
                    'pass_rate' => $groupMetrics['pass_rate'],
                    'rule_type' => $ruleEvaluation['rule_type'] ?? null,
                    'target_display' => $ruleEvaluation['target_display'] ?? '-',
                    'actual_display' => $ruleEvaluation['actual_display'] ?? '-',
                    'passes_rule' => $ruleEvaluation['passes_rule'] ?? null,
                    'rule_summary' => $ruleEvaluation['summary'] ?? '-',
                ];
            })
            ->sortByDesc('pass_rate')
            ->values()
            ->all();

        [$periodStart, $periodEnd, $periodLabel] = $this->periodBounds($period);

        $departmentLeaderboard = $this->buildLeaderboard(
            departmentId: $user->department_id,
            currentUserId: $user->id,
            periodStart: $periodStart,
            periodEnd: $periodEnd,
            auditService: $auditService
        );

        $canViewCompanyLeaderboard = Gate::allows('kpiViewCompanyLeaderboard');
        $companyLeaderboard = $canViewCompanyLeaderboard
            ? $this->buildLeaderboard(
                departmentId: null,
                currentUserId: $user->id,
                periodStart: $periodStart,
                periodEnd: $periodEnd,
                auditService: $auditService
            )
            : [];

        $myDepartmentRank = collect($departmentLeaderboard)->firstWhere('is_current_user', true);
        $myCompanyRank = $canViewCompanyLeaderboard
            ? collect($companyLeaderboard)->firstWhere('is_current_user', true)
            : null;

        return Inertia::render('Kpi/Dashboard', [
            'period' => $period,
            'periodLabel' => $periodLabel,
            'monthLabel' => now()->format('F Y'),
            'currentUser' => [
                'id' => $user->id,
                'name' => $user->name,
                'department_name' => $user->department?->name ?? 'No Department',
            ],
            'summaryCards' => $summaryCards,
            'groupStats' => $groupStats,
            'todayTasks' => $todayTasks,
            'pendingApprovals' => $pendingApprovals,
            'pendingApprovalsTotal' => $pendingApprovalsCount,
            'canViewCompanyLeaderboard' => $canViewCompanyLeaderboard,
            'departmentLeaderboard' => $departmentLeaderboard,
            'companyLeaderboard' => $companyLeaderboard,
            'myDepartmentRank' => $myDepartmentRank,
            'myCompanyRank' => $myCompanyRank,
        ]);
    }

    protected function queryInstancesInRange(
        Carbon $rangeStart,
        Carbon $rangeEnd,
        KpiMonthlyAuditService $auditService,
        ?int $userId = null,
        ?int $departmentId = null
    ): Collection {
        $startStr = $rangeStart->toDateString();
        $endStr = $rangeEnd->toDateString();

        return KpiTaskInstance::query()
            ->with(['group', 'template', 'user.department', 'user.position'])
            ->when($userId !== null, fn (Builder $q) => $q->where('user_id', $userId))
            ->when($userId === null, function (Builder $q) use ($departmentId) {
                $q->whereHas('user', function (Builder $userQuery) use ($departmentId) {
                    $userQuery
                        ->where('suspended', false)
                        ->when($departmentId, fn (Builder $deptQ) => $deptQ->where('department_id', $departmentId));
                });
            })
            ->where(function (Builder $query) use ($startStr, $endStr) {
                $query
                    ->where(function (Builder $sub) use ($startStr, $endStr) {
                        $sub->whereDate('period_start', '<=', $endStr)
                            ->whereDate('period_end', '>=', $startStr);
                    })
                    ->orWhereBetween('task_date', [$startStr, $endStr])
                    ->orWhereBetween('due_at', [$startStr . ' 00:00:00', $endStr . ' 23:59:59']);
            })
            ->get()
            ->filter(fn (KpiTaskInstance $inst) => $auditService->instanceBelongsToMonth($inst, $rangeStart, $rangeEnd))
            ->values();
    }

    protected function buildLeaderboard(
        ?int $departmentId,
        int $currentUserId,
        Carbon $periodStart,
        Carbon $periodEnd,
        KpiMonthlyAuditService $auditService
    ): array {
        $instances = $this->queryInstancesInRange($periodStart, $periodEnd, $auditService, null, $departmentId)
            ->where('status', '!=', 'excluded');

        return $instances
            ->groupBy('user_id')
            ->map(function (Collection $userInstances) use ($currentUserId) {
                $user = $userInstances->first()?->user;
                $metrics = $this->calculateMetrics($userInstances);

                return [
                    'user_id' => $user?->id,
                    'name' => $user?->name ?? 'Unknown',
                    'profile_photo_url' => $user?->profile_photo_url ?? asset('images/admin-icon.png'),
                    'department' => $user?->department?->name ?? '-',
                    'position' => $user?->position?->name ?? null,
                    'completion_rate' => $metrics['completion_rate'],
                    'on_time_rate' => $metrics['on_time_rate'],
                    'pass_rate' => $metrics['pass_rate'],
                    'must_do_count' => $metrics['must_do_count'],
                    'passed_count' => $metrics['passed_count'],
                    'failed_count' => $metrics['failed_count'],
                    'is_current_user' => $user?->id === $currentUserId,
                ];
            })
            ->filter(fn (array $entry) => $entry['must_do_count'] > 0)
            ->sort(function (array $left, array $right) {
                return [$right['completion_rate'], $right['on_time_rate'], $right['pass_rate'], $right['passed_count']]
                    <=> [$left['completion_rate'], $left['on_time_rate'], $left['pass_rate'], $left['passed_count']];
            })
            ->values()
            ->map(function (array $entry, int $index) {
                $entry['rank'] = $index + 1;

                return $entry;
            })
            ->all();
    }

    protected function calculateMetrics(Collection $instances): array
    {
        $eligibleInstances = $instances->where('status', '!=', 'excluded')->values();
        $mustDoCount = $eligibleInstances->count();
        $passedCount = $eligibleInstances->where('status', 'passed')->count();
        $completedCount = $eligibleInstances->whereIn('status', ['passed', 'failed_late'])->count();
        $failedCount = $eligibleInstances->whereIn('status', ['failed_late', 'failed_missed'])->count();
        $onTimeCount = $eligibleInstances->where('is_on_time', true)->count();

        return [
            'must_do_count' => $mustDoCount,
            'passed_count' => $passedCount,
            'completed_count' => $completedCount,
            'failed_count' => $failedCount,
            'on_time_count' => $onTimeCount,
            'total_spend_cost' => 0,
            'completion_rate' => $this->calculateRate($completedCount, $mustDoCount),
            'pass_rate' => $this->calculateRate($passedCount, $mustDoCount),
            'on_time_rate' => $this->calculateRate($onTimeCount, $mustDoCount),
        ];
    }

    protected function calculateRate(int $numerator, int $denominator): float
    {
        if ($denominator === 0) {
            return 0;
        }

        return round(($numerator / $denominator) * 100, 2);
    }

    protected function periodBounds(string $period): array
    {
        if ($period === 'week') {
            return [
                now()->startOfWeek(),
                now()->endOfWeek(),
                'This Week',
            ];
        }

        return [
            now()->startOfMonth(),
            now()->endOfMonth(),
            'This Month',
        ];
    }

    protected function isActionableApprovalStep(KpiTaskApprovalStep $step): bool
    {
        $submission = $step->submission;

        if (!$submission || $submission->status === 'rejected') {
            return false;
        }

        return $submission->approvalSteps
            ->where('step_order', '<', $step->step_order)
            ->every(fn (KpiTaskApprovalStep $previousStep) => $previousStep->status === 'approved');
    }
}
