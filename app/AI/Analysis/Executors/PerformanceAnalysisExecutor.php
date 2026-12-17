<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class PerformanceAnalysisExecutor implements AnalysisExecutorInterface
{
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        $query = DB::table('daily_report_records as r')
            ->join('branches as b', 'b.id', '=', 'r.branch_id')
            ->whereDate('r.report_date', '>=', $from)
            ->whereDate('r.report_date', '<=', $to);

        if ($scope['branch_id'] !== null) {
            $query->where('r.branch_id', $scope['branch_id']);
        }

        $rows = (clone $query)
            ->groupBy('b.id', 'b.name')
            ->selectRaw('
                b.name as branch_name,
                COUNT(r.id) as total_entries,
                ROUND(AVG(r.number), 2) as avg_score,
                ROUND(SUM(r.number), 2) as total_score
            ')
            ->orderByDesc('avg_score')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'branch_name' => (string) $r->branch_name,
                'total_entries' => (int) $r->total_entries,
                'avg_score' => round((float) $r->avg_score, 2),
                'total_score' => round((float) $r->total_score, 2),
            ])
            ->all();

        $overallAvg = count($rows) > 0
            ? round(array_sum(array_column($rows, 'avg_score')) / count($rows), 2)
            : 0.0;

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'branches_count' => count($rows),
                'total_entries' => array_sum(array_column($rows, 'total_entries')),
                'overall_avg_score' => $overallAvg,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'branch_name',
                'value_key' => 'avg_score',
                'series_label' => 'Average Score',
            ],
        );
    }
}
