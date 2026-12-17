<?php

namespace App\AI\Analysis\Executors;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\AI\Analysis\Exceptions\AnalysisException;
use App\Models\SupplierPurchaseOrder;
use App\Models\User;
use App\Services\Order\OrderAnalysisService;

class PurchaseAnalysisExecutor implements AnalysisExecutorInterface
{
    public function __construct(
        protected OrderAnalysisService $orderAnalysisService,
    ) {}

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
            'purchase_by_supplier' => $this->purchaseBySupplier($analysis, $from, $to, $limit, $scope),
            'order_queue_summary' => $this->orderQueueSummary($analysis, $from, $to, $limit, $scope),
            default => throw new AnalysisException(AnalysisException::CODE_NOT_FOUND, "Unsupported purchase analysis [{$analysis->id}].", 404),
        };
    }

    protected function purchaseBySupplier(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        int $limit,
        array $scope
    ): AnalysisResult {
        $query = SupplierPurchaseOrder::query()
            ->leftJoin('suppliers', 'supplier_purchase_orders.supplier_id', '=', 'suppliers.id')
            ->whereDate('supplier_purchase_orders.created_at', '>=', $from)
            ->whereDate('supplier_purchase_orders.created_at', '<=', $to);

        $rows = (clone $query)
            ->selectRaw("COALESCE(suppliers.name, 'Unknown Supplier') as supplier_name, COUNT(supplier_purchase_orders.id) as spo_count, COALESCE(SUM(supplier_purchase_orders.total_qty), 0) as total_qty, COALESCE(SUM(supplier_purchase_orders.total_grams), 0) as total_grams")
            ->groupByRaw("COALESCE(suppliers.name, 'Unknown Supplier')")
            ->orderByDesc('total_grams')
            ->limit($limit)
            ->get()
            ->map(static fn ($r): array => [
                'supplier_name' => (string) $r->supplier_name,
                'spo_count' => (int) $r->spo_count,
                'total_qty' => (int) $r->total_qty,
                'total_grams' => round((float) $r->total_grams, 3),
            ])
            ->all();

        $totalSpos = array_sum(array_column($rows, 'spo_count'));
        $totalGrams = round(array_sum(array_column($rows, 'total_grams')), 3);
        $totalQty = array_sum(array_column($rows, 'total_qty'));

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'supplier_count' => count($rows),
                'total_spos' => $totalSpos,
                'total_qty' => $totalQty,
                'total_grams' => $totalGrams,
            ],
            rows: $rows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'supplier_name',
                'value_key' => 'total_grams',
                'series_label' => 'Total Grams Ordered',
            ],
        );
    }

    protected function orderQueueSummary(
        AnalysisDefinition $analysis,
        string $from,
        string $to,
        int $limit,
        array $scope
    ): AnalysisResult {
        // Reuse existing OrderAnalysisService directly — zero duplicated calculation logic.
        $filters = array_filter([
            'date_from' => $from,
            'date_to' => $to . ' 23:59:59',
            'branch_id' => $scope['branch_id'],
            'department_id' => $scope['department_id'],
        ], static fn ($v) => $v !== null && $v !== '');

        $analysisPayload = $this->orderAnalysisService->getAnalysis($filters);
        $queueRows = array_slice((array) ($analysisPayload['queue_by_state'] ?? []), 0, $limit);

        return new AnalysisResult(
            datasetId: $analysis->datasetId,
            analysisId: $analysis->id,
            title: $analysis->name,
            summaryMetrics: [
                'total_grams_stuck' => (float) ($analysisPayload['total_grams_stuck'] ?? 0),
                'scheduled_orders_count' => (int) ($analysisPayload['scheduled_count'] ?? 0),
                'states_count' => count($queueRows),
            ],
            rows: $queueRows,
            period: ['date_from' => $from, 'date_to' => $to],
            scopeApplied: $scope,
            chart: [
                'type' => 'bar',
                'label_key' => 'status_name',
                'value_key' => 'grams_stuck',
                'series_label' => 'Grams Stuck by State',
            ],
            metadata: [
                'service_source' => OrderAnalysisService::class,
            ],
        );
    }
}
