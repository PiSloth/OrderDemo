<?php

namespace App\AI\Analysis\Registry;

use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\Executors\ErpIssueAnalysisExecutor;
use App\AI\Analysis\Executors\InventoryAnalysisExecutor;
use App\AI\Analysis\Executors\KpiAnalysisExecutor;
use App\AI\Analysis\Executors\PerformanceAnalysisExecutor;
use App\AI\Analysis\Executors\PurchaseAnalysisExecutor;
use App\AI\Analysis\Executors\SaleKpiAnalysisExecutor;
use App\AI\Analysis\Executors\SalesAnalysisExecutor;
use App\AI\Analysis\Executors\TodoTaskAnalysisExecutor;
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
            id: 'sales_by_weekday',
            datasetId: 'sales_analysis',
            name: 'Sales by Day of Week (Mon–Sun)',
            description: 'Ranks Monday through Sunday by sales revenue, invoice count, average daily revenue, and gold weight (g) across branches.',
            requiredParameters: [],
            allowedDimensions: ['weekday'],
            allowedMetrics: ['total_revenue', 'avg_daily_revenue', 'total_invoices', 'total_weight_g'],
            defaultDateRangeDays: 90,
            maxResultSize: 7,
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
            id: 'kpi_task_status_summary',
            datasetId: 'kpi_analysis',
            name: 'KPI Task Status Breakdown',
            description: 'KPI task instance counts grouped by workflow status, including on-time, passed, and failed counts.',
            requiredParameters: [],
            allowedDimensions: ['status'],
            allowedMetrics: ['instance_count', 'on_time_count', 'passed_count', 'failed_count'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['authenticated'],
            executorClass: KpiAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'todo_task_status_summary',
            datasetId: 'todo_task_analysis',
            name: 'Todo Task Status Summary',
            description: 'Todo tasks grouped by status with open, completed, overdue, and blocked counts plus completion rate.',
            requiredParameters: [],
            allowedDimensions: ['status'],
            allowedMetrics: ['total_tasks', 'open_tasks', 'completed_tasks', 'overdue_tasks', 'blocked_tasks'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['authenticated'],
            executorClass: TodoTaskAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'todo_task_workload_by_user',
            datasetId: 'todo_task_analysis',
            name: 'Todo Task Workload by Assignee',
            description: 'Todo task distribution by assigned employee showing open, completed, overdue, and blocked tasks.',
            requiredParameters: [],
            allowedDimensions: ['assignee', 'department'],
            allowedMetrics: ['total_tasks', 'open_tasks', 'completed_tasks', 'overdue_tasks', 'blocked_tasks'],
            defaultDateRangeDays: 30,
            maxResultSize: 50,
            requiredPermissions: ['authenticated'],
            executorClass: TodoTaskAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'erp_issue_status_summary',
            datasetId: 'erp_issue_analysis',
            name: 'ERP Issue Status Summary',
            description: 'ERP issues grouped by status with open, closed, overdue, and SLA-failed counts plus SLA compliance rate.',
            requiredParameters: [],
            allowedDimensions: ['status'],
            allowedMetrics: ['total_issues', 'open_issues', 'closed_issues', 'overdue_issues', 'sla_failed_issues'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['authenticated'],
            executorClass: ErpIssueAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'erp_issue_sla_by_department',
            datasetId: 'erp_issue_analysis',
            name: 'ERP Issue SLA by Department',
            description: 'ERP issues grouped by resolution department with open, overdue, SLA-failed counts, fail points, and average resolution days.',
            requiredParameters: [],
            allowedDimensions: ['department'],
            allowedMetrics: ['total_issues', 'open_issues', 'overdue_issues', 'sla_failed_issues', 'total_fail_points', 'avg_resolution_days'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['authenticated'],
            executorClass: ErpIssueAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'erp_issue_by_category',
            datasetId: 'erp_issue_analysis',
            name: 'ERP Issues by Category / Module',
            description: 'ERP issues grouped by category/module (e.g. Sale Module, Inventory Module) with open, closed, overdue, SLA failures, and avg resolution days.',
            requiredParameters: [],
            allowedDimensions: ['category'],
            allowedMetrics: ['total_issues', 'open_issues', 'closed_issues', 'overdue_issues', 'sla_failed_issues', 'avg_resolution_days'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['authenticated'],
            executorClass: ErpIssueAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'erp_issue_by_assignee',
            datasetId: 'erp_issue_analysis',
            name: 'ERP Issues by Assignee',
            description: 'ERP issue workload and resolution performance grouped by assigned IT/ERP staff member.',
            requiredParameters: [],
            allowedDimensions: ['assignee', 'department'],
            allowedMetrics: ['total_issues', 'closed_issues', 'open_issues', 'overdue_issues', 'sla_failed_issues', 'avg_resolution_days'],
            defaultDateRangeDays: 30,
            maxResultSize: 50,
            requiredPermissions: ['authenticated'],
            executorClass: ErpIssueAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'erp_issue_recent_list',
            datasetId: 'erp_issue_analysis',
            name: 'Recent ERP Issue Titles & Details',
            description: 'List of recent ERP issues with title, category, priority, status, assignee, and SLA state for root-cause and recurring-problem analysis.',
            requiredParameters: [],
            allowedDimensions: ['category', 'priority', 'status', 'assignee'],
            allowedMetrics: ['returned_issues', 'closed_issues', 'open_issues', 'sla_failed_issues'],
            defaultDateRangeDays: 30,
            maxResultSize: 30,
            requiredPermissions: ['authenticated'],
            executorClass: ErpIssueAnalysisExecutor::class,
            defaultChartType: null,
        ));

        $this->register(new AnalysisDefinition(
            id: 'sale_kpi_target_vs_actual',
            datasetId: 'sale_kpi_analysis',
            name: 'Sale KPI Target vs Actual by Branch',
            description: 'Compares jewellery shop daily target grams and pcs against actual daily report sales with achievement % and remaining gap by branch.',
            requiredParameters: [],
            allowedDimensions: ['branch'],
            allowedMetrics: ['target_gram', 'actual_gram', 'remaining_gram', 'gram_achievement_pct', 'target_pcs', 'actual_pcs', 'pcs_achievement_pct'],
            defaultDateRangeDays: 30,
            maxResultSize: 50,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SaleKpiAnalysisExecutor::class,
            defaultChartType: 'bar',
        ));

        $this->register(new AnalysisDefinition(
            id: 'sale_kpi_daily_trend',
            datasetId: 'sale_kpi_analysis',
            name: 'Sale KPI Daily Trend',
            description: 'Daily actual sale grams and pcs trend across jewellery shop branches from the Sale KPI dashboard.',
            requiredParameters: [],
            allowedDimensions: ['date'],
            allowedMetrics: ['actual_gram', 'actual_pcs'],
            defaultDateRangeDays: 30,
            maxResultSize: 90,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SaleKpiAnalysisExecutor::class,
            defaultChartType: 'line',
        ));

        $this->register(new AnalysisDefinition(
            id: 'sale_kpi_by_weekday',
            datasetId: 'sale_kpi_analysis',
            name: 'Sale KPI by Day of Week (Mon–Sun)',
            description: 'Ranks Monday through Sunday by actual jewellery shop sale grams and pcs from Sale KPI daily reports.',
            requiredParameters: [],
            allowedDimensions: ['weekday'],
            allowedMetrics: ['actual_gram', 'avg_daily_gram', 'actual_pcs'],
            defaultDateRangeDays: 90,
            maxResultSize: 7,
            requiredPermissions: ['isSuperAdmin', 'isAGM', 'isBranchSupervisor', 'customer.view'],
            executorClass: SaleKpiAnalysisExecutor::class,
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
