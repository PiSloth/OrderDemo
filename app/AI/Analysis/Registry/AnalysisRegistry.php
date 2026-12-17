<?php

namespace App\AI\Analysis\Registry;

use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\Executors\InventoryAnalysisExecutor;
use App\AI\Analysis\Executors\KpiAnalysisExecutor;
use App\AI\Analysis\Executors\PerformanceAnalysisExecutor;
use App\AI\Analysis\Executors\PurchaseAnalysisExecutor;
use App\AI\Analysis\Executors\SalesAnalysisExecutor;
use App\AI\Services\AISettingsService;

class AnalysisRegistry
{
    /** @var array<string, AnalysisDefinition> */
    protected array $analyses = [];

    public function __construct(
        protected DatasetRegistry $datasetRegistry,
        protected AISettingsService $settingsService,
    ) {
        $this->registerPresetAnalyses();
    }

    protected function registerPresetAnalyses(): void
    {
        $this->register(new AnalysisDefinition(
            id: 'sales_by_branch',
            datasetId: 'sales_analysis',
            name: 'Sales by Branch',
            description: 'Total sales revenue, invoice count, and gold weight (g) grouped by branch for a date range.',
            requiredParameters: [],
            allowedDimensions: ['branch'],
            allowedMetrics: ['total_revenue', 'total_invoices', 'total_weight_g', 'avg_invoice_value'],
            defaultDateRangeDays: 30,
            maxResultSize: 50,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SalesAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'sales_by_staff',
            datasetId: 'sales_analysis',
            name: 'Sales by Staff',
            description: 'Sales revenue, invoice count, and gold weight (g) grouped by duty staff.',
            requiredParameters: [],
            allowedDimensions: ['staff'],
            allowedMetrics: ['total_revenue', 'total_invoices', 'total_weight_g'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SalesAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'sales_trend',
            datasetId: 'sales_analysis',
            name: 'Sales Trend',
            description: 'Daily sales revenue, invoice count, and gold weight trend over time.',
            requiredParameters: [],
            allowedDimensions: ['date'],
            allowedMetrics: ['total_revenue', 'total_invoices', 'total_weight_g'],
            defaultDateRangeDays: 30,
            maxResultSize: 90,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SalesAnalysisExecutor::class,
            defaultChartType: 'line',
        ));

        $this->register(new AnalysisDefinition(
            id: 'sales_growth',
            datasetId: 'sales_analysis',
            name: 'Sales Growth Comparison',
            description: 'Compares sales revenue, invoices, and weight in the selected period against the immediately preceding period.',
            requiredParameters: [],
            allowedDimensions: ['period'],
            allowedMetrics: ['total_revenue', 'total_invoices', 'total_weight_g', 'growth_pct'],
            defaultDateRangeDays: 30,
            maxResultSize: 20,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SalesAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'purchase_by_supplier',
            datasetId: 'purchase_analysis',
            name: 'Purchase by Supplier',
            description: 'Supplier Purchase Orders (SPO) count, total quantity, and total grams grouped by supplier.',
            requiredParameters: [],
            allowedDimensions: ['supplier'],
            allowedMetrics: ['spo_count', 'total_qty', 'total_grams'],
            defaultDateRangeDays: 90,
            maxResultSize: 30,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isPurchaser', 'isOrderApprover', 'isSupplierDataApprover'],
            executorClass: PurchaseAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'order_queue_summary',
            datasetId: 'purchase_analysis',
            name: 'Order Queue & Stuck Grams Summary',
            description: 'Active order queue count and grams stuck per workflow state (reusing OrderAnalysisService).',
            requiredParameters: [],
            allowedDimensions: ['status'],
            allowedMetrics: ['order_count', 'line_count', 'grams_stuck'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isPurchaser', 'isOrderApprover', 'isInventory'],
            executorClass: PurchaseAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'inventory_stock_status',
            datasetId: 'inventory_analysis',
            name: 'Inventory Stock & Reorder Status',
            description: 'Branch PSI inventory quantities compared against reorder points, highlighting low-stock items.',
            requiredParameters: [],
            allowedDimensions: ['branch', 'product'],
            allowedMetrics: ['stock_qty', 'reorder_point', 'below_reorder_count'],
            defaultDateRangeDays: 30,
            maxResultSize: 50,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isInventory', 'isBranchSupervisor'],
            executorClass: InventoryAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'kpi_employee_summary',
            datasetId: 'kpi_analysis',
            name: 'KPI Employee Performance Summary',
            description: 'Employee KPI score rate, completion rate, and on-time rate (scoped to self unless authorized for company leaderboard).',
            requiredParameters: [],
            allowedDimensions: ['employee', 'kpi_group'],
            allowedMetrics: ['score_rate', 'completion_rate', 'on_time_rate'],
            defaultDateRangeDays: 30,
            maxResultSize: 50,
            requiredPermissions: ['authenticated'],
            executorClass: KpiAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'branch_performance_score',
            datasetId: 'performance_analysis',
            name: 'Branch Performance Score',
            description: 'Branch daily report records and average performance scores grouped by branch.',
            requiredParameters: [],
            allowedDimensions: ['branch'],
            allowedMetrics: ['avg_score', 'total_entries'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor'],
            executorClass: PerformanceAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));
    }

    public function register(AnalysisDefinition $analysis): void
    {
        $this->analyses[$analysis->id] = $analysis;
    }

    /**
     * @return array<string, AnalysisDefinition>
     */
    public function all(): array
    {
        return $this->analyses;
    }

    /**
     * Return only analyses whose parent dataset AND analysis ID are enabled in admin settings.
     *
     * @return array<string, AnalysisDefinition>
     */
    public function enabled(): array
    {
        $enabledAnalyses = $this->enabledIds();

        return array_filter(
            $this->analyses,
            fn (AnalysisDefinition $a): bool => $this->datasetRegistry->isEnabled($a->datasetId)
                && in_array($a->id, $enabledAnalyses, true)
        );
    }

    public function isEnabled(string $analysisId): bool
    {
        $analysis = $this->analyses[$analysisId] ?? null;
        if (! $analysis) {
            return false;
        }

        return $this->datasetRegistry->isEnabled($analysis->datasetId)
            && in_array($analysisId, $this->enabledIds(), true);
    }

    public function get(string $analysisId): ?AnalysisDefinition
    {
        return $this->analyses[$analysisId] ?? null;
    }

    /**
     * @return array<int, string>
     */
    public function enabledIds(): array
    {
        $configured = $this->settingsService->get('enabled_analyses', null);
        if (is_array($configured)) {
            return array_values(array_intersect(array_keys($this->analyses), $configured));
        }

        return array_keys($this->analyses);
    }
}
