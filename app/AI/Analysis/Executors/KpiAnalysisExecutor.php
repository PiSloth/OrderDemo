<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class KpiAnalysisExecutor implements AnalysisExecutorInterface
{
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        if ($analysis->id === 'kpi_task_status_summary') {
            return $this->taskStatusSummary($analysis, $parameters, $scope);
        }

        return $this->employeeSummary($analysis, $parameters, $scope);
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function employeeSummary(
        AnalysisDefinition $analysis,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        $query = DB::table('employee_kpi_period_scores as s')
            ->join('users as u', 'u.id', '=', 's.user_id')
            ->leftJoin('departments as d', 'd.id', '=', 'u.department_id')
            ->whereDate('s.period_end', '>=', $from)
            ->whereDate('s.period_start', '<=', $to);

        if ($scope['level'] === 'self' && $scope['user_id'] !== null) {
            $query->where('s.user_id', $scope['user_id']);
        } else {
            if ($scope['branch_id'] !== null) {
                $query->where('u.branch_id', $scope['branch_id']);
            }
            if ($scope['department_id'] !== null) {
                $query->where('u.department_id', $scope['department_id']);
            }
        }

        $rows = (clone $query)
            ->groupBy('u.id', 'u.name', 'd.name')
            ->selectRaw('
                u.name as employee_name,
                COALESCE(d.name, "Unassigned") as department_name,
                COALESCE(SUM(s.must_do_count), 0) as must_do_count,
                COALESCE(SUM(s.passed_count), 0) as passed_count,
                COALESCE(SUM(s.late_count), 0) as late_count,
                ROUND(AVG(s.completion_rate), 2) as completion_rate,
                ROUND(AVG(s.on_time_rate), 2) as on_time_rate,
                ROUND(AVG(s.score_rate), 2) as score_rate
            ')
            ->orderByDesc('score_rate')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'employee_name' => (string) $r->employee_name,
                'department_name' => (string) $r->department_name,
                'must_do_count' => (int) $r->must_do_count,
                'passed_count' => (int) $r->passed_count,
                'late_count' => (int) $r->late_count,
                'completion_rate' => round((float) $r->completion_rate, 2),
                'on_time_rate' => round((float) $r->on_time_rate, 2),
                'score_rate' => round((float) $r->score_rate, 2),
            ])
            ->all();

        $avgScore = count($rows) > 0
            ? round(array_sum(array_column($rows, 'score_rate')) / count($rows), 2)
            : 0.0;
        $avgCompletion = count($rows) > 0
            ? round(array_sum(array_column($rows, 'completion_rate')) / count($rows), 2)
            : 0.0;

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'employees_evaluated' => count($rows),
                'avg_score_rate' => $avgScore,
                'avg_completion_rate' => $avgCompletion,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'employee_name',
                'value_key' => 'score_rate',
                'series_label' => 'KPI Score (%)',
            ],
        );
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function taskStatusSummary(
        AnalysisDefinition $analysis,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        $query = DB::table('kpi_task_instances as k')
            ->join('users as u', 'u.id', '=', 'k.user_id')
            ->whereDate('k.task_date', '>=', $from)
            ->whereDate('k.task_date', '<=', $to);

        if ($scope['level'] === 'self' && $scope['user_id'] !== null) {
            $query->where('k.user_id', (int) $scope['user_id']);
        } else {
            if ($scope['branch_id'] !== null) {
                $query->where('u.branch_id', (int) $scope['branch_id']);
            }
            if ($scope['department_id'] !== null) {
                $query->where('u.department_id', (int) $scope['department_id']);
            }
        }

        $rows = $query
            ->groupBy('k.status')
            ->selectRaw('
                COALESCE(k.status, "unknown") as status,
                COUNT(*) as instance_count,
                SUM(CASE WHEN k.is_on_time = 1 THEN 1 ELSE 0 END) as on_time_count,
                SUM(CASE WHEN k.final_outcome = "passed" THEN 1 ELSE 0 END) as passed_count,
                SUM(CASE WHEN k.final_outcome = "failed" THEN 1 ELSE 0 END) as failed_count
            ')
            ->orderByDesc('instance_count')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'status' => (string) $r->status,
                'instance_count' => (int) $r->instance_count,
                'on_time_count' => (int) $r->on_time_count,
                'passed_count' => (int) $r->passed_count,
                'failed_count' => (int) $r->failed_count,
            ])
            ->all();

        $totalInstances = array_sum(array_column($rows, 'instance_count'));
        $passedCount = array_sum(array_column($rows, 'passed_count'));
        $onTimeCount = array_sum(array_column($rows, 'on_time_count'));

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_instances' => $totalInstances,
                'passed_count' => $passedCount,
                'on_time_count' => $onTimeCount,
                'pass_rate_pct' => $totalInstances > 0 ? round(($passedCount / $totalInstances) * 100, 2) : 0.0,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'status',
                'value_key' => 'instance_count',
                'series_label' => 'KPI Tasks',
            ],
        );
    }
}
