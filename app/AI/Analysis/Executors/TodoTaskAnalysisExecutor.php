<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class TodoTaskAnalysisExecutor implements AnalysisExecutorInterface
{
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        return match ($analysis->id) {
            'todo_task_workload_by_user' => $this->workloadByUser($analysis, $user, $parameters, $scope),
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
            ->leftJoin('todo_statuses as ts', 'ts.id', '=', 't.todo_status_id')
            ->groupBy('t.todo_status_id', 'ts.status')
            ->selectRaw('
                COALESCE(ts.status, "Unknown") as status_name,
                COUNT(*) as total_tasks,
                SUM(CASE WHEN t.closed_at IS NULL AND COALESCE(t.todo_status_id, 0) != 4 THEN 1 ELSE 0 END) as open_tasks,
                SUM(CASE WHEN t.closed_at IS NOT NULL OR t.todo_status_id = 4 THEN 1 ELSE 0 END) as completed_tasks,
                SUM(CASE WHEN t.closed_at IS NULL AND COALESCE(t.todo_status_id, 0) != 4 AND t.due_date IS NOT NULL AND t.due_date < ? THEN 1 ELSE 0 END) as overdue_tasks,
                SUM(CASE WHEN t.is_blocked = 1 AND t.closed_at IS NULL THEN 1 ELSE 0 END) as blocked_tasks
            ', [$nowSql])
            ->orderByDesc('total_tasks')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'status_name' => (string) $r->status_name,
                'total_tasks' => (int) $r->total_tasks,
                'open_tasks' => (int) $r->open_tasks,
                'completed_tasks' => (int) $r->completed_tasks,
                'overdue_tasks' => (int) $r->overdue_tasks,
                'blocked_tasks' => (int) $r->blocked_tasks,
            ])
            ->all();

        $totalTasks = array_sum(array_column($rows, 'total_tasks'));
        $completedTasks = array_sum(array_column($rows, 'completed_tasks'));
        $overdueTasks = array_sum(array_column($rows, 'overdue_tasks'));
        $blockedTasks = array_sum(array_column($rows, 'blocked_tasks'));

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_tasks' => $totalTasks,
                'completed_tasks' => $completedTasks,
                'overdue_tasks' => $overdueTasks,
                'blocked_tasks' => $blockedTasks,
                'completion_rate_pct' => $totalTasks > 0 ? round(($completedTasks / $totalTasks) * 100, 2) : 0.0,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'status_name',
                'value_key' => 'total_tasks',
                'series_label' => 'Tasks',
            ],
        );
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function workloadByUser(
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
            ->leftJoin('users as u', 'u.id', '=', 't.assigned_user_id')
            ->leftJoin('departments as d', 'd.id', '=', 'u.department_id')
            ->groupBy('t.assigned_user_id', 'u.name', 'd.name')
            ->selectRaw('
                COALESCE(u.name, "Unassigned") as assignee_name,
                COALESCE(d.name, "Unassigned") as department_name,
                COUNT(*) as total_tasks,
                SUM(CASE WHEN t.closed_at IS NULL AND COALESCE(t.todo_status_id, 0) != 4 THEN 1 ELSE 0 END) as open_tasks,
                SUM(CASE WHEN t.closed_at IS NOT NULL OR t.todo_status_id = 4 THEN 1 ELSE 0 END) as completed_tasks,
                SUM(CASE WHEN t.closed_at IS NULL AND COALESCE(t.todo_status_id, 0) != 4 AND t.due_date IS NOT NULL AND t.due_date < ? THEN 1 ELSE 0 END) as overdue_tasks,
                SUM(CASE WHEN t.is_blocked = 1 AND t.closed_at IS NULL THEN 1 ELSE 0 END) as blocked_tasks
            ', [$nowSql])
            ->orderByDesc('open_tasks')
            ->orderByDesc('total_tasks')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'assignee_name' => (string) $r->assignee_name,
                'department_name' => (string) $r->department_name,
                'total_tasks' => (int) $r->total_tasks,
                'open_tasks' => (int) $r->open_tasks,
                'completed_tasks' => (int) $r->completed_tasks,
                'overdue_tasks' => (int) $r->overdue_tasks,
                'blocked_tasks' => (int) $r->blocked_tasks,
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'assignees_count' => count($rows),
                'total_tasks' => array_sum(array_column($rows, 'total_tasks')),
                'open_tasks' => array_sum(array_column($rows, 'open_tasks')),
                'overdue_tasks' => array_sum(array_column($rows, 'overdue_tasks')),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'assignee_name',
                'value_key' => 'open_tasks',
                'series_label' => 'Open Tasks',
            ],
        );
    }

    /**
     * @param  array<string, mixed>  $scope
     */
    protected function baseQuery(User $user, string $from, string $to, array $scope): Builder
    {
        $query = DB::table('todo_lists as t')
            ->whereNull('t.deleted_at')
            ->whereDate('t.created_at', '>=', $from)
            ->whereDate('t.created_at', '<=', $to);

        if ($scope['level'] === 'self' && $scope['user_id'] !== null) {
            $userId = (int) $scope['user_id'];
            $deptId = $scope['department_id'] ? (int) $scope['department_id'] : null;

            $query->where(function (Builder $q) use ($userId, $deptId) {
                $q->where('t.assigned_user_id', $userId)
                    ->orWhere('t.created_by_user_id', $userId);
                if ($deptId) {
                    $q->orWhere('t.requested_by_department_id', $deptId);
                }
            });
        } else {
            if ($scope['branch_id'] !== null) {
                $query->where('t.requested_by_branch_id', (int) $scope['branch_id']);
            }
            if ($scope['department_id'] !== null) {
                $query->where('t.requested_by_department_id', (int) $scope['department_id']);
            }
        }

        return $query;
    }
}
