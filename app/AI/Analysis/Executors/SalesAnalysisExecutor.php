<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\AI\Analysis\Exceptions\AnalysisException;
use App\Models\Sale;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;

class SalesAnalysisExecutor implements AnalysisExecutorInterface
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

        return match ($analysis->id) {
            'sales_by_branch' => $this->salesByBranch($analysis, $from, $to, $limit, $scope),
            'sales_by_staff' => $this->salesByStaff($analysis, $from, $to, $limit, $scope),
            'sales_trend' => $this->salesTrend($analysis, $from, $to, $limit, $scope),
            'sales_growth' => $this->salesGrowth($analysis, $from, $to, $scope),
            'sales_by_weekday' => $this->salesByWeekday($analysis, $from, $to, $scope),
            default => throw new AnalysisException(AnalysisException::CODE_NOT_FOUND, "Unsupported sales analysis [{$analysis->id}].", 404),
        };
    }

    /**
     * @param  array{level: string, branch_id: int|null, user_id: int|null, department_id: int|null}  $scope
     */
    protected function scopedQuery(string $from, string $to, array $scope): Builder
    {
        $query = Sale::query()
            ->whereDate('sale_at', '>=', $from)
            ->whereDate('sale_at', '<=', $to);

        if ($scope['branch_id'] !== null) {
            $query->where('sales.branch_id', $scope['branch_id']);
        }

        return $query;
    }

    protected function salesByBranch(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        int $limit,
        array $scope
    ): AnalysisResult {
        $base = $this->scopedQuery($from, $to, $scope);

        $rows = (clone $base)
            ->leftJoin('branches', 'sales.branch_id', '=', 'branches.id')
            ->selectRaw("COALESCE(branches.name, sales.branch_name_raw, 'Unknown') as branch_name, COUNT(sales.id) as total_invoices, COALESCE(SUM(sales.invoice_total), 0) as total_revenue, COALESCE(SUM(sales.invoice_total_weight_g), 0) as total_weight_g")
            ->groupByRaw("COALESCE(branches.name, sales.branch_name_raw, 'Unknown')")
            ->orderByDesc('total_revenue')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'branch_name' => (string) $r->branch_name,
                'total_invoices' => (int) $r->total_invoices,
                'total_revenue' => round((float) $r->total_revenue, 2),
                'total_weight_g' => round((float) $r->total_weight_g, 3),
                'avg_invoice_value' => $r->total_invoices > 0 ? round((float) $r->total_revenue / (int) $r->total_invoices, 2) : 0.0,
            ])
            ->all();

        $totalRevenue = round((float) (clone $base)->sum('invoice_total'), 2);
        $totalInvoices = (int) (clone $base)->count();
        $totalWeight = round((float) (clone $base)->sum('invoice_total_weight_g'), 3);

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_revenue' => $totalRevenue,
                'total_invoices' => $totalInvoices,
                'total_weight_g' => $totalWeight,
                'avg_invoice_value' => $totalInvoices > 0 ? round($totalRevenue / $totalInvoices, 2) : 0.0,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'branch_name',
                'value_key' => 'total_revenue',
                'series_label' => 'Revenue',
            ],
        );
    }

    protected function salesByStaff(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        int $limit,
        array $scope
    ): AnalysisResult {
        $base = $this->scopedQuery($from, $to, $scope);

        $rows = (clone $base)
            ->leftJoin('staff', 'sales.duty_staff_id', '=', 'staff.id')
            ->selectRaw("COALESCE(staff.name, 'Unassigned') as staff_name, COUNT(sales.id) as total_invoices, COALESCE(SUM(sales.invoice_total), 0) as total_revenue, COALESCE(SUM(sales.invoice_total_weight_g), 0) as total_weight_g")
            ->groupByRaw("COALESCE(staff.name, 'Unassigned')")
            ->orderByDesc('total_revenue')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'staff_name' => (string) $r->staff_name,
                'total_invoices' => (int) $r->total_invoices,
                'total_revenue' => round((float) $r->total_revenue, 2),
                'total_weight_g' => round((float) $r->total_weight_g, 3),
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_revenue' => round((float) (clone $base)->sum('invoice_total'), 2),
                'total_invoices' => (int) (clone $base)->count(),
                'staff_count' => count($rows),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'staff_name',
                'value_key' => 'total_revenue',
                'series_label' => 'Revenue',
            ],
        );
    }

    protected function salesTrend(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        int $limit,
        array $scope
    ): AnalysisResult {
        $base = $this->scopedQuery($from, $to, $scope);

        $rows = (clone $base)
            ->selectRaw('DATE(sale_at) as sale_date, COUNT(*) as total_invoices, COALESCE(SUM(invoice_total), 0) as total_revenue, COALESCE(SUM(invoice_total_weight_g), 0) as total_weight_g')
            ->groupByRaw('DATE(sale_at)')
            ->orderBy('sale_date')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'sale_date' => (string) $r->sale_date,
                'total_invoices' => (int) $r->total_invoices,
                'total_revenue' => round((float) $r->total_revenue, 2),
                'total_weight_g' => round((float) $r->total_weight_g, 3),
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_revenue' => round((float) (clone $base)->sum('invoice_total'), 2),
                'total_invoices' => (int) (clone $base)->count(),
                'active_days' => count($rows),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'line',
                'label_key' => 'sale_date',
                'value_key' => 'total_revenue',
                'series_label' => 'Daily Revenue',
            ],
        );
    }

    protected function salesGrowth(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        array $scope
    ): AnalysisResult {
        $start = Carbon::parse($from)->startOfDay();
        $end = Carbon::parse($to)->endOfDay();
        $days = max(1, (int) $start->diffInDays($end) + 1);

        $prevEnd = $start->copy()->subDay()->toDateString();
        $prevStart = $start->copy()->subDays($days)->toDateString();

        $currQuery = $this->scopedQuery($from, $to, $scope);
        $prevQuery = $this->scopedQuery($prevStart, $prevEnd, $scope);

        $currRev = round((float) (clone $currQuery)->sum('invoice_total'), 2);
        $prevRev = round((float) (clone $prevQuery)->sum('invoice_total'), 2);
        $currInv = (int) (clone $currQuery)->count();
        $prevInv = (int) (clone $prevQuery)->count();
        $currWeight = round((float) (clone $currQuery)->sum('invoice_total_weight_g'), 3);
        $prevWeight = round((float) (clone $prevQuery)->sum('invoice_total_weight_g'), 3);

        $revGrowth = $prevRev > 0 ? round((($currRev - $prevRev) / $prevRev) * 100, 2) : null;
        $invGrowth = $prevInv > 0 ? round((($currInv - $prevInv) / $prevInv) * 100, 2) : null;

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'current_revenue' => $currRev,
                'previous_revenue' => $prevRev,
                'revenue_growth_pct' => $revGrowth,
                'current_invoices' => $currInv,
                'previous_invoices' => $prevInv,
                'invoice_growth_pct' => $invGrowth,
            ],
            rows: [
                [
                    'period_label' => "Previous ({$prevStart} to {$prevEnd})",
                    'total_revenue' => $prevRev,
                    'total_invoices' => $prevInv,
                    'total_weight_g' => $prevWeight,
                ],
                [
                    'period_label' => "Current ({$from} to {$to})",
                    'total_revenue' => $currRev,
                    'total_invoices' => $currInv,
                    'total_weight_g' => $currWeight,
                ],
            ],
            period: [
                'date_from' => $from,
                'date_to' => $to,
                'comparison_from' => $prevStart,
                'comparison_to' => $prevEnd,
            ],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'period_label',
                'value_key' => 'total_revenue',
                'series_label' => 'Revenue Comparison',
            ],
        );
    }

    /**
     * Sales aggregated by day of week (Monday through Sunday).
     *
     * @param  array{level: string, branch_id: int|null, user_id: int|null, department_id: int|null}  $scope
     */
    protected function salesByWeekday(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        array $scope
    ): AnalysisResult {
        $dayNames = [0 => 'Monday', 1 => 'Tuesday', 2 => 'Wednesday', 3 => 'Thursday', 4 => 'Friday', 5 => 'Saturday', 6 => 'Sunday'];

        $rows = $this->scopedQuery($from, $to, $scope)
            ->selectRaw('WEEKDAY(sale_at) as weekday_idx, COUNT(id) as total_invoices, COALESCE(SUM(invoice_total), 0) as total_revenue, COALESCE(SUM(invoice_total_weight_g), 0) as total_weight_g, COUNT(DISTINCT DATE(sale_at)) as active_days')
            ->groupByRaw('WEEKDAY(sale_at)')
            ->orderByDesc('total_revenue')
            ->get()
            ->map(static function ($r) use ($dayNames): array {
                $idx = (int) $r->weekday_idx;
                $days = max(1, (int) $r->active_days);
                $rev = round((float) $r->total_revenue, 2);

                return [
                    'weekday' => $dayNames[$idx] ?? 'Unknown',
                    'total_invoices' => (int) $r->total_invoices,
                    'total_revenue' => $rev,
                    'avg_daily_revenue' => round($rev / $days, 2),
                    'total_weight_g' => round((float) $r->total_weight_g, 2),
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
                'total_revenue' => round(array_sum(array_column($rows, 'total_revenue')), 2),
                'total_invoices' => array_sum(array_column($rows, 'total_invoices')),
                'total_weight_g' => round(array_sum(array_column($rows, 'total_weight_g')), 2),
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'weekday',
                'value_key' => 'total_revenue',
                'series_label' => 'Revenue by Weekday',
            ],
        );
    }
}
