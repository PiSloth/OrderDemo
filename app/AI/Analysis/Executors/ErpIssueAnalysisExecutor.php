<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class ErpIssueAnalysisExecutor implements AnalysisExecutorInterface
{
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        return match ($analysis->id) {
            'erp_issue_sla_by_department' => $this->slaByDepartment($analysis, $user, $parameters, $scope),
            'erp_issue_by_category' => $this->byCategory($analysis, $user, $parameters, $scope),
            'erp_issue_by_assignee' => $this->byAssignee($analysis, $user, $parameters, $scope),
            'erp_issue_recent_list' => $this->recentList($analysis, $user, $parameters, $scope),
            default => $this->statusSummary($analysis, $user, $parameters, $scope),
        };
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function statusSummary(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);
        $nowSql = now()->toDateTimeString();

        $query = $this->baseQuery($user, $from, $to, $scope);

        $rows = $query
            ->leftJoin('issue_statuses as st', 'st.id', '=', 'i.issue_status_id')
            ->groupBy('i.issue_status_id', 'st.name', 'st.code')
            ->selectRaw('
                COALESCE(st.name, "Unknown") as status_name,
                COUNT(*) as total_issues,
                SUM(CASE WHEN i.closed_date IS NULL THEN 1 ELSE 0 END) as open_issues,
                SUM(CASE WHEN i.closed_date IS NOT NULL THEN 1 ELSE 0 END) as closed_issues,
                SUM(CASE WHEN i.closed_date IS NULL AND i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END) as overdue_issues,
                SUM(CASE WHEN i.is_sla_failed = 1 THEN 1 ELSE 0 END) as sla_failed_issues
            ', [$nowSql])
            ->orderByDesc('total_issues')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'status_name' => (string) $r->status_name,
                'total_issues' => (int) $r->total_issues,
                'open_issues' => (int) $r->open_issues,
                'closed_issues' => (int) $r->closed_issues,
                'overdue_issues' => (int) $r->overdue_issues,
                'sla_failed_issues' => (int) $r->sla_failed_issues,
            ])
            ->all();

        $total = array_sum(array_column($rows, 'total_issues'));
        $open = array_sum(array_column($rows, 'open_issues'));
        $overdue = array_sum(array_column($rows, 'overdue_issues'));
        $slaFailed = array_sum(array_column($rows, 'sla_failed_issues'));

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_issues' => $total,
                'open_issues' => $open,
                'overdue_issues' => $overdue,
                'sla_failed_issues' => $slaFailed,
                'sla_compliance_pct' => $total > 0 ? round((($total - $slaFailed) / $total) * 100, 2) : 100.0,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'status_name',
                'value_key' => 'total_issues',
                'series_label' => 'ERP Issues',
            ],
        );
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function slaByDepartment(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);
        $nowSql = now()->toDateTimeString();

        $query = $this->baseQuery($user, $from, $to, $scope);

        $rows = $query
            ->leftJoin('departments as d', 'd.id', '=', 'i.resolution_department_id')
            ->groupBy('i.resolution_department_id', 'd.name')
            ->selectRaw('
                COALESCE(d.name, "Unassigned") as department_name,
                COUNT(*) as total_issues,
                SUM(CASE WHEN i.closed_date IS NULL THEN 1 ELSE 0 END) as open_issues,
                SUM(CASE WHEN i.closed_date IS NULL AND i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END) as overdue_issues,
                SUM(CASE WHEN i.is_sla_failed = 1 THEN 1 ELSE 0 END) as sla_failed_issues,
                COALESCE(SUM(i.fail_points), 0) as total_fail_points,
                ROUND(AVG(CASE WHEN i.closed_date IS NOT NULL THEN TIMESTAMPDIFF(HOUR, COALESCE(i.started_at, i.issue_at), i.closed_date) / 24.0 END), 2) as avg_resolution_days
            ', [$nowSql])
            ->orderByDesc('sla_failed_issues')
            ->orderByDesc('open_issues')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'department_name' => (string) $r->department_name,
                'total_issues' => (int) $r->total_issues,
                'open_issues' => (int) $r->open_issues,
                'overdue_issues' => (int) $r->overdue_issues,
                'sla_failed_issues' => (int) $r->sla_failed_issues,
                'total_fail_points' => (int) $r->total_fail_points,
                'avg_resolution_days' => $r->avg_resolution_days !== null ? round((float) $r->avg_resolution_days, 2) : 0.0,
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'departments_count' => count($rows),
                'total_issues' => array_sum(array_column($rows, 'total_issues')),
                'open_issues' => array_sum(array_column($rows, 'open_issues')),
                'sla_failed_issues' => array_sum(array_column($rows, 'sla_failed_issues')),
                'total_fail_points' => array_sum(array_column($rows, 'total_fail_points')),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'department_name',
                'value_key' => 'total_issues',
                'series_label' => 'ERP Issues',
            ],
        );
    }

    /**
     * ERP issues grouped by category / ERP module (e.g. Sale Module, Inventory Module).
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function byCategory(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);
        $nowSql = now()->toDateTimeString();

        $rows = $this->baseQuery($user, $from, $to, $scope)
            ->groupBy('i.issue_category_id', 'ic.name')
            ->selectRaw('
                COALESCE(ic.name, "Uncategorized") as category_name,
                COUNT(*) as total_issues,
                SUM(CASE WHEN i.closed_date IS NULL THEN 1 ELSE 0 END) as open_issues,
                SUM(CASE WHEN i.closed_date IS NOT NULL THEN 1 ELSE 0 END) as closed_issues,
                SUM(CASE WHEN i.closed_date IS NULL AND i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END) as overdue_issues,
                SUM(CASE WHEN i.is_sla_failed = 1 THEN 1 ELSE 0 END) as sla_failed_issues,
                ROUND(AVG(CASE WHEN i.closed_date IS NOT NULL THEN TIMESTAMPDIFF(HOUR, COALESCE(i.started_at, i.issue_at), i.closed_date) / 24.0 END), 2) as avg_resolution_days
            ', [$nowSql])
            ->orderByDesc('total_issues')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'category_name' => (string) $r->category_name,
                'total_issues' => (int) $r->total_issues,
                'open_issues' => (int) $r->open_issues,
                'closed_issues' => (int) $r->closed_issues,
                'overdue_issues' => (int) $r->overdue_issues,
                'sla_failed_issues' => (int) $r->sla_failed_issues,
                'avg_resolution_days' => $r->avg_resolution_days !== null ? round((float) $r->avg_resolution_days, 2) : 0.0,
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'categories_count' => count($rows),
                'top_category' => $rows[0]['category_name'] ?? 'N/A',
                'total_issues' => array_sum(array_column($rows, 'total_issues')),
                'open_issues' => array_sum(array_column($rows, 'open_issues')),
                'sla_failed_issues' => array_sum(array_column($rows, 'sla_failed_issues')),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'category_name',
                'value_key' => 'total_issues',
                'series_label' => 'Issues by Category',
            ],
        );
    }

    /**
     * ERP issues grouped by assigned resolver (workload, closed count, SLA rate, avg resolution days).
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function byAssignee(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);
        $nowSql = now()->toDateTimeString();

        $rows = $this->baseQuery($user, $from, $to, $scope)
            ->leftJoin('users as u', 'u.id', '=', 'i.assigned_user_id')
            ->leftJoin('departments as d', 'd.id', '=', 'u.department_id')
            ->groupBy('i.assigned_user_id', 'u.name', 'd.name')
            ->selectRaw('
                COALESCE(u.name, "Unassigned") as assignee_name,
                COALESCE(d.name, "Unassigned") as department_name,
                COUNT(*) as total_issues,
                SUM(CASE WHEN i.closed_date IS NOT NULL THEN 1 ELSE 0 END) as closed_issues,
                SUM(CASE WHEN i.closed_date IS NULL THEN 1 ELSE 0 END) as open_issues,
                SUM(CASE WHEN i.closed_date IS NULL AND i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END) as overdue_issues,
                SUM(CASE WHEN i.is_sla_failed = 1 THEN 1 ELSE 0 END) as sla_failed_issues,
                ROUND(AVG(CASE WHEN i.closed_date IS NOT NULL THEN TIMESTAMPDIFF(HOUR, COALESCE(i.started_at, i.issue_at), i.closed_date) / 24.0 END), 2) as avg_resolution_days
            ', [$nowSql])
            ->orderByDesc('total_issues')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'assignee_name' => (string) $r->assignee_name,
                'department_name' => (string) $r->department_name,
                'total_issues' => (int) $r->total_issues,
                'closed_issues' => (int) $r->closed_issues,
                'open_issues' => (int) $r->open_issues,
                'overdue_issues' => (int) $r->overdue_issues,
                'sla_failed_issues' => (int) $r->sla_failed_issues,
                'avg_resolution_days' => $r->avg_resolution_days !== null ? round((float) $r->avg_resolution_days, 2) : 0.0,
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'assignees_count' => count($rows),
                'total_issues' => array_sum(array_column($rows, 'total_issues')),
                'closed_issues' => array_sum(array_column($rows, 'closed_issues')),
                'open_issues' => array_sum(array_column($rows, 'open_issues')),
                'sla_failed_issues' => array_sum(array_column($rows, 'sla_failed_issues')),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'assignee_name',
                'value_key' => 'total_issues',
                'series_label' => 'Issues by Assignee',
            ],
        );
    }

    /**
     * Recent ERP issue titles with category, priority, status, assignee, and SLA status for pattern analysis.
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function recentList(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        $rows = $this->baseQuery($user, $from, $to, $scope)
            ->leftJoin('issue_priorities as ip', 'ip.id', '=', 'i.issue_priority_id')
            ->leftJoin('issue_statuses as st', 'st.id', '=', 'i.issue_status_id')
            ->leftJoin('users as u', 'u.id', '=', 'i.assigned_user_id')
            ->leftJoin('departments as d', 'd.id', '=', 'i.resolution_department_id')
            ->select([
                'i.id',
                'i.title',
                DB::raw('COALESCE(ic.name, "Uncategorized") as category_name'),
                DB::raw('COALESCE(ip.name, "-") as priority_name'),
                DB::raw('COALESCE(st.name, "Unknown") as status_name'),
                DB::raw('COALESCE(u.name, "Unassigned") as assignee_name'),
                DB::raw('COALESCE(d.name, "Unassigned") as department_name'),
                'i.is_sla_failed',
                'i.issue_at',
                'i.closed_date',
            ])
            ->orderByDesc('i.issue_at')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'id' => (int) $r->id,
                'title' => (string) $r->title,
                'category_name' => (string) $r->category_name,
                'priority_name' => (string) $r->priority_name,
                'status_name' => (string) $r->status_name,
                'assignee_name' => (string) $r->assignee_name,
                'department_name' => (string) $r->department_name,
                'is_sla_failed' => (bool) $r->is_sla_failed,
                'issue_at' => (string) $r->issue_at,
                'closed_date' => $r->closed_date ? (string) $r->closed_date : null,
            ])
            ->all();

        $closedCount = count(array_filter($rows, static fn (array $r): bool => $r['closed_date'] !== null));
        $slaFailedCount = count(array_filter($rows, static fn (array $r): bool => $r['is_sla_failed']));

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'returned_issues' => count($rows),
                'closed_issues' => $closedCount,
                'open_issues' => count($rows) - $closedCount,
                'sla_failed_issues' => $slaFailedCount,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
        );
    }

    /**
     * @param  array<string, mixed>  $scope
     */
    protected function baseQuery(User $user, string $from, string $to, array $scope): Builder
    {
        $query = DB::table('issues as i')
            ->join('issue_categories as ic', 'ic.id', '=', 'i.issue_category_id')
            ->whereNull('i.deleted_at')
            ->where('ic.is_erp', true)
            ->whereDate('i.issue_at', '>=', $from)
            ->whereDate('i.issue_at', '<=', $to);

        $isItStaff = method_exists($user, 'isFromItDepartment') && $user->isFromItDepartment();

        if ($scope['level'] === 'self' && ! $isItStaff && $scope['user_id'] !== null) {
            $userId = (int) $scope['user_id'];
            $deptId = $scope['department_id'] ? (int) $scope['department_id'] : null;

            $query->where(function (Builder $q) use ($userId, $deptId) {
                $q->where('i.assigned_user_id', $userId)
                    ->orWhere('i.created_by', $userId);
                if ($deptId) {
                    $q->orWhere('i.resolution_department_id', $deptId);
                }
            });
        } elseif ($scope['department_id'] !== null) {
            $query->where('i.resolution_department_id', (int) $scope['department_id']);
        }

        return $query;
    }
}
