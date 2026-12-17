<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class InventoryAnalysisExecutor implements AnalysisExecutorInterface
{
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult {
        $limit = min((int) ($parameters['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);
        $onlyLowStock = filter_var($parameters['only_low_stock'] ?? false, FILTER_VALIDATE_BOOL);

        $query = DB::table('psi_stocks as ps')
            ->join('branch_psi_products as bpp', 'bpp.id', '=', 'ps.branch_psi_product_id')
            ->join('branches as b', 'b.id', '=', 'bpp.branch_id')
            ->leftJoin('reorder_points as rp', 'rp.psi_stock_id', '=', 'ps.id')
            ->where(function ($q) {
                $q->whereNull('bpp.is_suspended')->orWhere('bpp.is_suspended', false);
            });

        if ($scope['branch_id'] !== null) {
            $query->where('bpp.branch_id', $scope['branch_id']);
        }

        if ($onlyLowStock) {
            $query->whereNotNull('rp.reorder_point')
                ->whereColumn('ps.inventory_balance', '<=', 'rp.reorder_point');
        }

        $rows = (clone $query)
            ->groupBy('b.id', 'b.name')
            ->selectRaw('
                b.name as branch_name,
                COUNT(ps.id) as total_skus,
                COALESCE(SUM(ps.inventory_balance), 0) as total_stock_qty,
                SUM(CASE WHEN rp.reorder_point IS NOT NULL AND ps.inventory_balance <= rp.reorder_point THEN 1 ELSE 0 END) as below_reorder_count
            ')
            ->orderByDesc('below_reorder_count')
            ->orderByDesc('total_stock_qty')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'branch_name' => (string) $r->branch_name,
                'total_skus' => (int) $r->total_skus,
                'total_stock_qty' => (int) $r->total_stock_qty,
                'below_reorder_count' => (int) $r->below_reorder_count,
            ])
            ->all();

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'branches_count' => count($rows),
                'total_skus' => array_sum(array_column($rows, 'total_skus')),
                'total_stock_qty' => array_sum(array_column($rows, 'total_stock_qty')),
                'below_reorder_count' => array_sum(array_column($rows, 'below_reorder_count')),
            ],
            rows: $rows,
            period: ['snapshot_at' => now()->toDateString()],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'branch_name',
                'value_key' => 'total_stock_qty',
                'series_label' => 'Stock Quantity',
            ],
        );
    }
}
