<?php

namespace Database\Seeders;

use App\AI\SqlIntelligence\MetricRegistry;
use App\AI\SqlIntelligence\QueryRegistry;
use App\Models\AI\AIMetricDefinition;
use App\Models\AI\AIQueryDefinition;
use Illuminate\Database\Seeder;

class AISqlIntelligenceSeeder extends Seeder
{
    public function run(): void
    {
        /** @var MetricRegistry $metricRegistry */
        $metricRegistry = app(MetricRegistry::class);
        /** @var QueryRegistry $queryRegistry */
        $queryRegistry = app(QueryRegistry::class);

        $metrics = [
            [
                'key' => 'sales_revenue',
                'name' => 'Total Sales Revenue',
                'domain' => 'sales',
                'business_definition' => 'Sum of finalized retail/jewellery invoice net amounts (sales.invoice_total) within the selected date range.',
                'formula_description' => 'SUM(sales.invoice_total)',
                'allowed_dimensions' => ['branch', 'date', 'staff'],
                'allowed_filters' => ['date_from', 'date_to', 'branch_id'],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
            [
                'key' => 'sales_gold_weight',
                'name' => 'Total Gold Weight Sold (g)',
                'domain' => 'sales',
                'business_definition' => 'Sum of gold weight in grams across sold invoices (sales.invoice_total_weight_g).',
                'formula_description' => 'SUM(sales.invoice_total_weight_g)',
                'allowed_dimensions' => ['branch', 'date', 'staff'],
                'allowed_filters' => ['date_from', 'date_to', 'branch_id'],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
            [
                'key' => 'sale_kpi_gram_achievement',
                'name' => 'Sale KPI Gram Achievement (%)',
                'domain' => 'sale_kpi',
                'business_definition' => 'Actual jewellery shop sale grams from daily_report_records (is_sale_gram = 1) divided by daily branch_targets.target_gram.',
                'formula_description' => '(SUM(actual_gram) / SUM(target_gram)) * 100',
                'allowed_dimensions' => ['branch', 'date'],
                'allowed_filters' => ['date_from', 'date_to', 'branch_id'],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
            [
                'key' => 'order_active_queue_count',
                'name' => 'Active Order Queue Count',
                'domain' => 'order',
                'business_definition' => 'Count of active, non-scheduled orders in workflow statuses 1 through 6 (excluding Closed status 7 and Canceled status 8).',
                'formula_description' => 'COUNT(orders.id) WHERE status_id IN (1..6) AND is_scheduled = 0',
                'allowed_dimensions' => ['status', 'branch'],
                'allowed_filters' => ['date_from', 'date_to', 'branch_id'],
                'permission_key' => 'isSuperAdmin|isAGM|isPurchaser|isOrderApprover|isInventory|order.confirm|order.approve',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
            [
                'key' => 'kpi_employee_score_rate',
                'name' => 'Employee KPI Score Rate (%)',
                'domain' => 'kpi',
                'business_definition' => 'Average employee KPI score rate from employee_kpi_period_scores scoped to self unless user has company leaderboard access.',
                'formula_description' => 'AVG(employee_kpi_period_scores.score_rate)',
                'allowed_dimensions' => ['employee', 'department', 'branch'],
                'allowed_filters' => ['date_from', 'date_to', 'branch_id', 'department_id'],
                'permission_key' => 'authenticated',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
            [
                'key' => 'todo_task_count',
                'name' => 'Todo Task Count by Status',
                'domain' => 'todo',
                'business_definition' => 'Count of non-deleted todo_lists tasks grouped by status, including open, completed, and overdue breakdowns.',
                'formula_description' => 'COUNT(todo_lists.id) WHERE deleted_at IS NULL',
                'allowed_dimensions' => ['status', 'assignee', 'department'],
                'allowed_filters' => ['date_from', 'date_to', 'branch_id', 'department_id'],
                'permission_key' => 'authenticated',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
            [
                'key' => 'erp_issue_sla_failures',
                'name' => 'ERP Issue SLA Failures',
                'domain' => 'erp_issue',
                'business_definition' => 'Count of non-deleted ERP issues (issue_categories.is_erp = 1) where SLA failed (is_sla_failed = 1) and total fail points.',
                'formula_description' => 'SUM(issues.is_sla_failed), SUM(issues.fail_points)',
                'allowed_dimensions' => ['status', 'department'],
                'allowed_filters' => ['date_from', 'date_to', 'department_id'],
                'permission_key' => 'authenticated',
                'status' => AIMetricDefinition::STATUS_ACTIVE,
            ],
        ];

        foreach ($metrics as $metric) {
            $metricRegistry->register($metric);
        }

        $queries = [
            [
                'key' => 'sales_by_branch_sql',
                'title' => 'Sales Revenue & Weight by Branch',
                'description' => 'Aggregates invoice count, total revenue, and total gold weight (g) grouped by branch for a date range.',
                'query_type' => AIQueryDefinition::TYPE_BUILDER,
                'domain' => 'sales',
                'query_config' => [
                    'table' => 'sales',
                    'alias' => 's',
                    'default_date_range_days' => 30,
                    'date_column' => 's.sale_at',
                    'joins' => [
                        ['type' => 'left', 'table' => 'branches', 'alias' => 'b', 'first' => 'b.id', 'second' => 's.branch_id'],
                    ],
                    'select' => [
                        ['column' => 'b.name', 'alias' => 'branch_name'],
                        ['aggregate' => 'COUNT', 'column' => 's.id', 'alias' => 'total_invoices'],
                        ['aggregate' => 'SUM', 'column' => 's.invoice_total', 'alias' => 'total_revenue', 'round' => 2],
                        ['aggregate' => 'SUM', 'column' => 's.invoice_total_weight_g', 'alias' => 'total_weight_g', 'round' => 2],
                    ],
                    'scope_columns' => ['branch' => 's.branch_id'],
                    'group_by' => ['s.branch_id', 'b.name'],
                    'order_by' => [['column' => 'total_revenue', 'direction' => 'desc']],
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 50, 'default' => 50],
                ],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'scope_mode' => 'branch',
                'cache_ttl_seconds' => 300,
                'max_rows' => 50,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'sales_by_weekday_sql',
                'title' => 'Sales by Day of Week (Mon–Sun)',
                'description' => 'Compares sales revenue, invoices, and gold weight from Monday to Sunday to identify the best-selling days of the week.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'sales',
                'query_config' => [
                    'analysis_id' => 'sales_by_weekday',
                    'default_date_range_days' => 90,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                ],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'scope_mode' => 'branch',
                'cache_ttl_seconds' => 300,
                'max_rows' => 7,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'sale_kpi_by_weekday_sql',
                'title' => 'Sale KPI by Day of Week (Mon–Sun)',
                'description' => 'Compares jewellery shop daily report actual sale grams and pcs from Monday to Sunday to identify the strongest sales days.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'sale_kpi',
                'query_config' => [
                    'analysis_id' => 'sale_kpi_by_weekday',
                    'default_date_range_days' => 90,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                ],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'scope_mode' => 'branch',
                'cache_ttl_seconds' => 300,
                'max_rows' => 7,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'order_active_queue_sql',
                'title' => 'Active Order Queue by Status',
                'description' => 'Counts active non-scheduled orders (statuses 1–6) grouped by workflow status.',
                'query_type' => AIQueryDefinition::TYPE_BUILDER,
                'domain' => 'order',
                'query_config' => [
                    'table' => 'orders',
                    'alias' => 'o',
                    'default_date_range_days' => 30,
                    'date_column' => 'o.created_at',
                    'joins' => [
                        ['type' => 'left', 'table' => 'statuses', 'alias' => 'st', 'first' => 'st.id', 'second' => 'o.status_id'],
                    ],
                    'select' => [
                        ['column' => 'o.status_id', 'alias' => 'status_id'],
                        ['column' => 'st.name', 'alias' => 'status_name'],
                        ['aggregate' => 'COUNT', 'column' => 'o.id', 'alias' => 'order_count'],
                        ['aggregate' => 'SUM', 'column' => 'o.qty', 'alias' => 'total_qty'],
                    ],
                    'filters' => [
                        ['column' => 'o.status_id', 'operator' => 'in', 'value' => [1, 2, 3, 4, 5, 6]],
                        ['column' => 'o.is_scheduled', 'operator' => '=', 'value' => 0],
                    ],
                    'scope_columns' => ['branch' => 'o.branch_id', 'department' => 'o.department_id'],
                    'group_by' => ['o.status_id', 'st.name'],
                    'order_by' => [['column' => 'o.status_id', 'direction' => 'asc']],
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 20, 'default' => 20],
                ],
                'permission_key' => 'isSuperAdmin|isAGM|isPurchaser|isOrderApprover|isInventory|order.confirm|order.approve',
                'scope_mode' => 'branch',
                'cache_ttl_seconds' => 180,
                'max_rows' => 20,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'sale_kpi_target_vs_actual_sql',
                'title' => 'Sale KPI Target vs Actual by Branch',
                'description' => 'Jewellery shop daily target grams & pcs vs actual daily report sales with achievement %.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'sale_kpi',
                'query_config' => [
                    'analysis_id' => 'sale_kpi_target_vs_actual',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 50, 'default' => 50],
                ],
                'permission_key' => 'isSuperAdmin|isAGM|isBranchSupervisor|customer.view',
                'scope_mode' => 'branch',
                'cache_ttl_seconds' => 300,
                'max_rows' => 50,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'kpi_employee_summary_sql',
                'title' => 'KPI Employee Performance Summary',
                'description' => 'Employee KPI score rate, completion rate, and on-time rate (self-scoped unless global leader).',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'kpi',
                'query_config' => [
                    'analysis_id' => 'kpi_employee_summary',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                    'department_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 50, 'default' => 50],
                ],
                'permission_key' => 'authenticated',
                'scope_mode' => 'self_or_global',
                'cache_ttl_seconds' => 300,
                'max_rows' => 50,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'todo_status_summary_sql',
                'title' => 'Todo Task Status Summary',
                'description' => 'Todo tasks grouped by status with open, completed, overdue, and blocked counts.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'todo',
                'query_config' => [
                    'analysis_id' => 'todo_task_status_summary',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'branch_id' => ['type' => 'integer', 'min' => 1],
                    'department_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 30, 'default' => 30],
                ],
                'permission_key' => 'authenticated',
                'scope_mode' => 'self_or_global',
                'cache_ttl_seconds' => 180,
                'max_rows' => 30,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'erp_issue_sla_by_department_sql',
                'title' => 'ERP Issue SLA by Department',
                'description' => 'ERP issues grouped by resolution department with open, overdue, SLA failures, fail points, and avg resolution days.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'erp_issue',
                'query_config' => [
                    'analysis_id' => 'erp_issue_sla_by_department',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'department_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 30, 'default' => 30],
                ],
                'permission_key' => 'authenticated',
                'scope_mode' => 'self_or_global',
                'cache_ttl_seconds' => 300,
                'max_rows' => 30,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'erp_issue_by_category_sql',
                'title' => 'ERP Issues by Category / Module',
                'description' => 'Groups ERP issues by category/module (Sale Module, Inventory Module, etc.) with open, closed, overdue, SLA failures, and avg resolution days.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'erp_issue',
                'query_config' => [
                    'analysis_id' => 'erp_issue_by_category',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'department_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 30, 'default' => 30],
                ],
                'permission_key' => 'authenticated',
                'scope_mode' => 'self_or_global',
                'cache_ttl_seconds' => 300,
                'max_rows' => 30,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'erp_issue_by_assignee_sql',
                'title' => 'ERP Issues by Assignee',
                'description' => 'Groups ERP issues by assigned IT/ERP resolver showing total, closed, open, overdue, SLA failures, and avg resolution days.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'erp_issue',
                'query_config' => [
                    'analysis_id' => 'erp_issue_by_assignee',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'department_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 50, 'default' => 50],
                ],
                'permission_key' => 'authenticated',
                'scope_mode' => 'self_or_global',
                'cache_ttl_seconds' => 300,
                'max_rows' => 50,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
            [
                'key' => 'erp_issue_recent_list_sql',
                'title' => 'Recent ERP Issue Titles & Details',
                'description' => 'Returns recent ERP issue titles, categories, priorities, statuses, assignees, and SLA flags to identify recurring errors and root causes.',
                'query_type' => AIQueryDefinition::TYPE_EXECUTOR,
                'domain' => 'erp_issue',
                'query_config' => [
                    'analysis_id' => 'erp_issue_recent_list',
                    'default_date_range_days' => 30,
                ],
                'parameter_schema' => [
                    'date_from' => ['type' => 'date', 'required' => false],
                    'date_to' => ['type' => 'date', 'required' => false],
                    'department_id' => ['type' => 'integer', 'min' => 1],
                    'limit' => ['type' => 'integer', 'min' => 1, 'max' => 30, 'default' => 30],
                ],
                'permission_key' => 'authenticated',
                'scope_mode' => 'self_or_global',
                'cache_ttl_seconds' => 180,
                'max_rows' => 30,
                'timeout_seconds' => 10,
                'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            ],
        ];

        foreach ($queries as $q) {
            $queryRegistry->register($q);
        }
    }
}
