<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class SaleKpiAnalysisExecutor implements AnalysisExecutorInterface
{
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        return match ($analysis->id) {
            'sale_kpi_daily_trend' => $this->dailyTrend($analysis, $parameters, $scope),
            'sale_kpi_by_weekday' => $this->byWeekday($analysis, $parameters, $scope),
            default => $this->targetVsActualByBranch($analysis, $parameters, $scope),
        };
    }

    /**
     * Jewellery shop Target vs Actual (Gram & Pcs) grouped by branch, matching KpiSaleKpiController logic.
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function targetVsActualByBranch(
        AnalysisDefinition $analysis,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = Carbon::parse((string) $parameters['date_from'])->startOfDay();
        $to = Carbon::parse((string) $parameters['date_to'])->endOfDay();
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        $branchQuery = DB::table('branches')
            ->where('is_jewelry_shop', true)
            ->orderBy('name');

        if ($scope['branch_id'] !== null) {
            $branchQuery->where('id', (int) $scope['branch_id']);
        }

        $branches = $branchQuery->get(['id', 'name']);
        $branchIds = $branches->pluck('id')->map(static fn ($id): int => (int) $id)->all();

        if (empty($branchIds)) {
            return new AnalysisResult(
                datasetId: $analysis->datasetId,
                analysisId: $analysis->id,
                title: $analysis->name,
                summaryMetrics: [
                    'branches_count' => 0,
                    'total_target_gram' => 0.0,
                    'total_actual_gram' => 0.0,
                    'gram_achievement_pct' => 0.0,
                    'total_target_pcs' => 0,
                    'total_actual_pcs' => 0,
                    'pcs_achievement_pct' => 0.0,
                ],
                rows: [],
                period: ['date_from' => $from->toDateString(), 'date_to' => $to->toDateString()],
                scopeApplied: $scope,
            );
        }

        // Build year/month/day segments matching KpiSaleKpiController::queryTargetActualPeriod
        $segments = [];
        $cursor = $from->copy()->startOfMonth();
        while ($cursor->lte($to)) {
            $year = (int) $cursor->year;
            $month = (int) $cursor->month;
            $startDay = ($year === (int) $from->year && $month === (int) $from->month) ? (int) $from->day : 1;
            $endDay = ($year === (int) $to->year && $month === (int) $to->month) ? (int) $to->day : (int) $cursor->daysInMonth;
            $segments[] = compact('year', 'month', 'startDay', 'endDay');
            $cursor->addMonth();
        }

        $targetsByBranch = DB::table('branch_targets')
            ->whereIn('branch_id', $branchIds)
            ->where(function ($q) use ($segments) {
                foreach ($segments as $i => $seg) {
                    $method = $i === 0 ? 'where' : 'orWhere';
                    $q->{$method}(function ($sq) use ($seg) {
                        $sq->where('year', $seg['year'])
                            ->where('month', $seg['month'])
                            ->whereBetween('day', [$seg['startDay'], $seg['endDay']]);
                    });
                }
            })
            ->groupBy('branch_id')
            ->selectRaw('branch_id, COALESCE(SUM(target_gram), 0) as target_gram, COALESCE(SUM(target_pcs), 0) as target_pcs')
            ->get()
            ->keyBy('branch_id');

        $actualsByBranch = DB::table('daily_report_records as r')
            ->join('daily_reports as dr', 'dr.id', '=', 'r.daily_report_id')
            ->whereIn('r.branch_id', $branchIds)
            ->whereBetween('r.report_date', [$from->toDateString(), $to->toDateString()])
            ->where(function ($q) {
                $q->where('dr.is_sale_gram', true)
                    ->orWhere('dr.is_sale_quantity', true);
            })
            ->groupBy('r.branch_id')
            ->selectRaw('
                r.branch_id,
                COALESCE(SUM(CASE WHEN dr.is_sale_gram = 1 THEN r.number ELSE 0 END), 0) as actual_gram,
                COALESCE(SUM(CASE WHEN dr.is_sale_quantity = 1 THEN r.number ELSE 0 END), 0) as actual_pcs
            ')
            ->get()
            ->keyBy('branch_id');

        $rows = [];
        foreach ($branches as $branch) {
            $bId = (int) $branch->id;
            $targetGram = round((float) ($targetsByBranch[$bId]->target_gram ?? 0), 2);
            $actualGram = round((float) ($actualsByBranch[$bId]->actual_gram ?? 0), 2);
            $targetPcs = (int) round((float) ($targetsByBranch[$bId]->target_pcs ?? 0));
            $actualPcs = (int) round((float) ($actualsByBranch[$bId]->actual_pcs ?? 0));

            $rows[] = [
                'branch_name' => ucwords(strtolower((string) $branch->name)),
                'target_gram' => $targetGram,
                'actual_gram' => $actualGram,
                'remaining_gram' => round(max(0.0, $targetGram - $actualGram), 2),
                'gram_achievement_pct' => $targetGram > 0 ? round(($actualGram / $targetGram) * 100, 2) : 0.0,
                'target_pcs' => $targetPcs,
                'actual_pcs' => $actualPcs,
                'pcs_achievement_pct' => $targetPcs > 0 ? round(($actualPcs / $targetPcs) * 100, 2) : 0.0,
            ];
        }

        usort($rows, static fn (array $a, array $b): int => $b['actual_gram'] <=> $a['actual_gram']);
        $rows = array_slice($rows, 0, $limit);

        $totalTargetGram = round(array_sum(array_column($rows, 'target_gram')), 2);
        $totalActualGram = round(array_sum(array_column($rows, 'actual_gram')), 2);
        $totalTargetPcs = array_sum(array_column($rows, 'target_pcs'));
        $totalActualPcs = array_sum(array_column($rows, 'actual_pcs'));

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'branches_count' => count($rows),
                'total_target_gram' => $totalTargetGram,
                'total_actual_gram' => $totalActualGram,
                'gram_achievement_pct' => $totalTargetGram > 0 ? round(($totalActualGram / $totalTargetGram) * 100, 2) : 0.0,
                'total_target_pcs' => $totalTargetPcs,
                'total_actual_pcs' => $totalActualPcs,
                'pcs_achievement_pct' => $totalTargetPcs > 0 ? round(($totalActualPcs / $totalTargetPcs) * 100, 2) : 0.0,
            ],
            rows: $rows,
            period: ['date_from' => $from->toDateString(), 'date_to' => $to->toDateString()],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'branch_name',
                'value_key' => 'gram_achievement_pct',
                'series_label' => 'Gram Achievement (%)',
            ],
        );
    }

    /**
     * Daily Sale KPI actual gram & pcs trend across jewellery shop branches.
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function dailyTrend(
        AnalysisDefinition $analysis,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        $query = DB::table('daily_report_records as r')
            ->join('daily_reports as dr', 'dr.id', '=', 'r.daily_report_id')
            ->join('branches as b', 'b.id', '=', 'r.branch_id')
            ->where('b.is_jewelry_shop', true)
            ->whereBetween('r.report_date', [$from, $to])
            ->where(function ($q) {
                $q->where('dr.is_sale_gram', true)
                    ->orWhere('dr.is_sale_quantity', true);
            });

        if ($scope['branch_id'] !== null) {
            $query->where('r.branch_id', (int) $scope['branch_id']);
        }

        $rows = $query
            ->groupBy('r.report_date')
            ->selectRaw('
                r.report_date as report_date,
                COALESCE(SUM(CASE WHEN dr.is_sale_gram = 1 THEN r.number ELSE 0 END), 0) as actual_gram,
                COALESCE(SUM(CASE WHEN dr.is_sale_quantity = 1 THEN r.number ELSE 0 END), 0) as actual_pcs
            ')
            ->orderBy('r.report_date', 'asc')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'report_date' => (string) $r->report_date,
                'actual_gram' => round((float) $r->actual_gram, 2),
                'actual_pcs' => (int) round((float) $r->actual_pcs),
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'days_count' => count($rows),
                'total_actual_gram' => round(array_sum(array_column($rows, 'actual_gram')), 2),
                'total_actual_pcs' => array_sum(array_column($rows, 'actual_pcs')),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'line',
                'label_key' => 'report_date',
                'value_key' => 'actual_gram',
                'series_label' => 'Actual Sale Gram',
            ],
        );
    }

    /**
     * Jewellery shop Sale KPI actual gram & pcs grouped by day of week (Monday through Sunday).
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function byWeekday(
        AnalysisDefinition $analysis,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $from = (string) $parameters['date_from'];
        $to = (string) $parameters['date_to'];
        $dayNames = [0 => 'Monday', 1 => 'Tuesday', 2 => 'Wednesday', 3 => 'Thursday', 4 => 'Friday', 5 => 'Saturday', 6 => 'Sunday'];

        $query = DB::table('daily_report_records as r')
            ->join('daily_reports as dr', 'dr.id', '=', 'r.daily_report_id')
            ->join('branches as b', 'b.id', '=', 'r.branch_id')
            ->where('b.is_jewelry_shop', true)
            ->whereBetween('r.report_date', [$from, $to])
            ->where(function ($q) {
                $q->where('dr.is_sale_gram', true)
                    ->orWhere('dr.is_sale_quantity', true);
            });

        if ($scope['branch_id'] !== null) {
            $query->where('r.branch_id', (int) $scope['branch_id']);
        }

        $rows = $query
            ->selectRaw('
                WEEKDAY(r.report_date) as weekday_idx,
                COUNT(DISTINCT r.report_date) as active_days,
                COALESCE(SUM(CASE WHEN dr.is_sale_gram = 1 THEN r.number ELSE 0 END), 0) as actual_gram,
                COALESCE(SUM(CASE WHEN dr.is_sale_quantity = 1 THEN r.number ELSE 0 END), 0) as actual_pcs
            ')
            ->groupByRaw('WEEKDAY(r.report_date)')
            ->orderByDesc('actual_gram')
            ->get()
            ->map(static function ($r) use ($dayNames): array {
                $idx = (int) $r->weekday_idx;
                $days = max(1, (int) $r->active_days);
                $gram = round((float) $r->actual_gram, 2);
                $pcs = (int) round((float) $r->actual_pcs);

                return [
                    'weekday' => $dayNames[$idx] ?? 'Unknown',
                    'actual_gram' => $gram,
                    'avg_daily_gram' => round($gram / $days, 2),
                    'actual_pcs' => $pcs,
                    'active_days' => $days,
                ];
            })
            ->all();

        $bestDay = $rows[0]['weekday'] ?? 'N/A';

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'best_selling_day' => $bestDay,
                'total_actual_gram' => round(array_sum(array_column($rows, 'actual_gram')), 2),
                'total_actual_pcs' => array_sum(array_column($rows, 'actual_pcs')),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'weekday',
                'value_key' => 'actual_gram',
                'series_label' => 'Actual Sale Gram by Weekday',
            ],
        );
    }
}
