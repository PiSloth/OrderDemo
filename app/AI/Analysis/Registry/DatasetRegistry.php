<?php

namespace App\AI\Analysis\Registry;

use App\AI\Analysis\DTOs\DatasetDefinition;
use App\AI\Services\AISettingsService;

class DatasetRegistry
{
    /** @var array<string, DatasetDefinition> */
    protected array $datasets = [];

    public function __construct(
        protected AISettingsService $settingsService,
    ) {
        $this->registerPresetDatasets();
    }

    protected function registerPresetDatasets(): void
    {
        $this->register(new DatasetDefinition(
            id: 'sales_analysis',
            name: 'Sales Analysis',
            description: 'Jewelry & retail invoice sales, revenue, gold weight (g), items sold, and branch/staff sales performance.',
            sourceTables: ['sales', 'sale_items', 'products', 'product_categories', 'branches', 'staff'],
            dimensions: ['branch', 'staff', 'date', 'gold_type', 'category'],
            metrics: ['total_revenue', 'total_invoices', 'total_weight_g', 'total_items', 'avg_invoice_value', 'growth_pct'],
            allowedFilters: ['date_from', 'date_to', 'branch_id', 'limit'],
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            analysisIds: ['sales_by_branch', 'sales_by_staff', 'sales_trend', 'sales_growth'],
            scopeMode: 'branch',
        ));

        $this->register(new DatasetDefinition(
            id: 'purchase_analysis',
            name: 'Purchase & Order Analysis',
            description: 'Supplier purchase orders (SPO), active order queue, stuck grams by state, and supplier error rates.',
            sourceTables: ['supplier_purchase_orders', 'suppliers', 'orders', 'order_lines', 'approved_orders', 'product_arrivals'],
            dimensions: ['supplier', 'status', 'month'],
            metrics: ['spo_count', 'total_qty', 'total_grams', 'order_count', 'grams_stuck', 'error_rate_pct'],
            allowedFilters: ['date_from', 'date_to', 'branch_id', 'department_id', 'limit'],
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isPurchaser', 'isOrderApprover', 'isSupplierDataApprover', 'isInventory'],
            analysisIds: ['purchase_by_supplier', 'order_queue_summary'],
            scopeMode: 'branch',
        ));

        $this->register(new DatasetDefinition(
            id: 'inventory_analysis',
            name: 'Inventory & Stock Analysis',
            description: 'Branch PSI inventory quantities, stock balances, and reorder point status.',
            sourceTables: ['psi_stocks', 'branch_psi_products', 'psi_products', 'reorder_points', 'branches'],
            dimensions: ['branch', 'product', 'stock_status'],
            metrics: ['stock_qty', 'reorder_point', 'below_reorder_count', 'total_skus'],
            allowedFilters: ['branch_id', 'only_low_stock', 'limit'],
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isInventory', 'isBranchSupervisor'],
            analysisIds: ['inventory_stock_status'],
            scopeMode: 'branch',
        ));

        $this->register(new DatasetDefinition(
            id: 'kpi_analysis',
            name: 'KPI Analysis',
            description: 'Employee KPI period scores, completion rate, on-time rate, and KPI group performance.',
            sourceTables: ['employee_kpi_period_scores', 'kpi_task_instances', 'kpi_groups', 'users', 'departments', 'branches'],
            dimensions: ['employee', 'department', 'branch', 'kpi_group', 'period'],
            metrics: ['completion_rate', 'on_time_rate', 'score_rate', 'passed_count', 'late_count', 'absent_count'],
            allowedFilters: ['date_from', 'date_to', 'branch_id', 'department_id', 'limit'],
            requiredPermissions: ['authenticated'],
            analysisIds: ['kpi_employee_summary'],
            scopeMode: 'self_or_global',
        ));

        $this->register(new DatasetDefinition(
            id: 'performance_analysis',
            name: 'Branch Performance Analysis',
            description: 'Branch daily report scores, target achievement, and operational performance trends.',
            sourceTables: ['daily_report_records', 'daily_reports', 'branch_targets', 'branches'],
            dimensions: ['branch', 'report_type', 'date'],
            metrics: ['avg_score', 'total_entries', 'target_value'],
            allowedFilters: ['date_from', 'date_to', 'branch_id', 'limit'],
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor'],
            analysisIds: ['branch_performance_score'],
            scopeMode: 'branch',
        ));

        $this->register(new DatasetDefinition(
            id: 'stt_drive_documents',
            name: 'STT Drive AI Documents',
            description: 'AI-enabled STT Drive uploaded files (PDF/DOCX/TXT) and Live Word SOPs used for AI chat Q&A, policy guidance, and document analysis.',
            sourceTables: ['company_documents', 'company_document_revisions', 'company_document_chunks', 'company_word_documents'],
            dimensions: ['document', 'department', 'folder', 'version'],
            metrics: ['indexed_chunks', 'word_count', 'relevance_score'],
            allowedFilters: ['document_uuid', 'department_id', 'category_id'],
            requiredPermissions: ['authenticated'],
            analysisIds: ['document_rag_search'],
            scopeMode: 'permission_scoped',
        ));
    }

    public function register(DatasetDefinition $dataset): void
    {
        $this->datasets[$dataset->id] = $dataset;
    }

    /**
     * @return array<string, DatasetDefinition>
     */
    public function all(): array
    {
        return $this->datasets;
    }

    /**
     * Return only datasets currently enabled by admin settings.
     *
     * @return array<string, DatasetDefinition>
     */
    public function enabled(): array
    {
        $enabledIds = $this->enabledIds();

        return array_filter(
            $this->datasets,
            static fn (DatasetDefinition $d): bool => in_array($d->id, $enabledIds, true)
        );
    }

    public function isEnabled(string $datasetId): bool
    {
        return isset($this->datasets[$datasetId])
            && in_array($datasetId, $this->enabledIds(), true);
    }

    public function get(string $datasetId): ?DatasetDefinition
    {
        return $this->datasets[$datasetId] ?? null;
    }

    /**
     * @return array<int, string>
     */
    public function enabledIds(): array
    {
        $configured = $this->settingsService->get('enabled_datasets', null);
        if (is_array($configured)) {
            return array_values(array_intersect(array_keys($this->datasets), $configured));
        }

        return array_keys($this->datasets);
    }
}
