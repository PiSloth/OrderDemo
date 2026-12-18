<?php

namespace App\AI\SqlIntelligence;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\Analysis\Registry\AnalysisRegistry;
use App\Models\AI\AIQueryDefinition;

class QueryDefinitionValidator
{
    /**
     * Strictly whitelisted business tables allowed in JSON Query Builder definitions.
     *
     * @var array<int, string>
     */
    public const ALLOWED_TABLES = [
        'sales',
        'sale_items',
        'products',
        'product_categories',
        'branches',
        'staff',
        'orders',
        'order_lines',
        'statuses',
        'approved_orders',
        'supplier_purchase_orders',
        'suppliers',
        'product_arrivals',
        'psi_stocks',
        'branch_psi_products',
        'psi_products',
        'reorder_points',
        'employee_kpi_period_scores',
        'kpi_task_instances',
        'kpi_groups',
        'todo_lists',
        'todo_statuses',
        'todo_priorities',
        'issues',
        'issue_categories',
        'issue_statuses',
        'issue_priorities',
        'departments',
        'users',
        'daily_report_records',
        'daily_reports',
        'branch_targets',
        'promote_actions',
    ];

    /**
     * Sensitive columns that are NEVER allowed to be selected, filtered, or grouped.
     *
     * @var array<int, string>
     */
    public const FORBIDDEN_COLUMNS = [
        'password',
        'remember_token',
        'api_key',
        'secret',
        'token',
        'auth_token',
        'public_key',
        'private_key',
        'expo_push_token',
        'google_access_token',
        'google_refresh_token',
    ];

    public const ALLOWED_AGGREGATES = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'];

    public const ALLOWED_OPERATORS = ['=', '!=', '<', '<=', '>', '>=', 'in', 'not_in', 'is_null', 'is_not_null'];

    public const ALLOWED_JOIN_TYPES = ['inner', 'left'];

    public const ALLOWED_SCOPE_MODES = ['global', 'branch', 'department', 'self_or_global'];

    public function __construct(
        protected AnalysisRegistry $analysisRegistry,
    ) {}

    /**
     * Validate a query definition's structure, whitelisted tables/columns, and safety limits.
     *
     * @param  array<string, mixed>  $queryConfig
     */
    public function validate(
        string $queryType,
        array $queryConfig,
        string $scopeMode = 'branch',
        int $maxRows = 100,
        int $timeoutSeconds = 10
    ): void {
        if (! in_array($queryType, [AIQueryDefinition::TYPE_BUILDER, AIQueryDefinition::TYPE_EXECUTOR], true)) {
            $this->fail("Unsupported query_type [{$queryType}].");
        }

        if (! in_array($scopeMode, self::ALLOWED_SCOPE_MODES, true)) {
            $this->fail("Unsupported scope_mode [{$scopeMode}].");
        }

        $hardMaxRows = (int) config('ai.sql_intelligence.max_rows', 200);
        if ($maxRows < 1 || $maxRows > $hardMaxRows) {
            $this->fail("max_rows must be between 1 and {$hardMaxRows}.");
        }

        $hardMaxTimeout = (int) config('ai.sql_intelligence.max_timeout_seconds', 15);
        if ($timeoutSeconds < 1 || $timeoutSeconds > $hardMaxTimeout) {
            $this->fail("timeout_seconds must be between 1 and {$hardMaxTimeout}.");
        }

        // Explicitly reject any raw SQL keys
        foreach (['raw', 'sql', 'raw_sql', 'where_raw', 'select_raw', 'query'] as $forbiddenKey) {
            if (array_key_exists($forbiddenKey, $queryConfig)) {
                $this->fail("Raw SQL key [{$forbiddenKey}] is forbidden in approved query definitions.");
            }
        }

        if ($queryType === AIQueryDefinition::TYPE_EXECUTOR) {
            $analysisId = (string) ($queryConfig['analysis_id'] ?? '');
            if ($analysisId === '' || ! $this->analysisRegistry->get($analysisId)) {
                $this->fail("Executor analysis_id [{$analysisId}] is not registered.");
            }

            return;
        }

        $this->validateBuilderConfig($queryConfig);
    }

    /**
     * @param  array<string, mixed>  $config
     */
    protected function validateBuilderConfig(array $config): void
    {
        $table = (string) ($config['table'] ?? '');
        if (! in_array($table, self::ALLOWED_TABLES, true)) {
            $this->fail("Table [{$table}] is not in the approved allowlist.");
        }

        if (isset($config['alias'])) {
            $this->assertAlias((string) $config['alias']);
        }

        if (isset($config['joins'])) {
            if (! is_array($config['joins'])) {
                $this->fail('joins must be an array.');
            }
            foreach ($config['joins'] as $join) {
                if (! is_array($join)) {
                    $this->fail('Each join entry must be an object.');
                }
                $joinType = strtolower((string) ($join['type'] ?? 'inner'));
                if (! in_array($joinType, self::ALLOWED_JOIN_TYPES, true)) {
                    $this->fail("Unsupported join type [{$joinType}].");
                }
                $joinTable = (string) ($join['table'] ?? '');
                if (! in_array($joinTable, self::ALLOWED_TABLES, true)) {
                    $this->fail("Joined table [{$joinTable}] is not in the approved allowlist.");
                }
                if (isset($join['alias'])) {
                    $this->assertAlias((string) $join['alias']);
                }
                $this->assertIdentifier((string) ($join['first'] ?? ''), 'join.first');
                $this->assertIdentifier((string) ($join['second'] ?? ''), 'join.second');
            }
        }

        $select = $config['select'] ?? [];
        if (! is_array($select) || $select === []) {
            $this->fail('select must contain at least one column or aggregate.');
        }

        $validAliases = [];
        foreach ($select as $item) {
            if (! is_array($item)) {
                $this->fail('Each select entry must be an object.');
            }

            $alias = (string) ($item['alias'] ?? '');
            if ($alias !== '') {
                $this->assertAlias($alias);
                $validAliases[] = $alias;
            }

            if (isset($item['aggregate'])) {
                $agg = strtoupper((string) $item['aggregate']);
                if (! in_array($agg, self::ALLOWED_AGGREGATES, true)) {
                    $this->fail("Unsupported aggregate function [{$agg}].");
                }
                $col = (string) ($item['column'] ?? '*');
                if ($col !== '*') {
                    $this->assertIdentifier($col, 'select.column');
                }
            } else {
                $this->assertIdentifier((string) ($item['column'] ?? ''), 'select.column');
            }
        }

        if (isset($config['filters'])) {
            if (! is_array($config['filters'])) {
                $this->fail('filters must be an array.');
            }
            foreach ($config['filters'] as $filter) {
                if (! is_array($filter)) {
                    $this->fail('Each filter entry must be an object.');
                }
                $this->assertIdentifier((string) ($filter['column'] ?? ''), 'filter.column');
                $op = strtolower((string) ($filter['operator'] ?? '='));
                if (! in_array($op, self::ALLOWED_OPERATORS, true)) {
                    $this->fail("Unsupported filter operator [{$op}].");
                }
            }
        }

        if (isset($config['date_column']) && $config['date_column'] !== null && $config['date_column'] !== '') {
            $this->assertIdentifier((string) $config['date_column'], 'date_column');
        }

        if (isset($config['scope_columns'])) {
            if (! is_array($config['scope_columns'])) {
                $this->fail('scope_columns must be an object.');
            }
            foreach ($config['scope_columns'] as $scopeKey => $col) {
                if (! in_array($scopeKey, ['branch', 'department', 'user'], true)) {
                    $this->fail("Unsupported scope column key [{$scopeKey}].");
                }
                if ($col !== null && $col !== '') {
                    $this->assertIdentifier((string) $col, "scope_columns.{$scopeKey}");
                }
            }
        }

        if (isset($config['group_by'])) {
            if (! is_array($config['group_by'])) {
                $this->fail('group_by must be an array.');
            }
            foreach ($config['group_by'] as $col) {
                $this->assertIdentifier((string) $col, 'group_by');
            }
        }

        if (isset($config['order_by'])) {
            if (! is_array($config['order_by'])) {
                $this->fail('order_by must be an array.');
            }
            foreach ($config['order_by'] as $order) {
                if (! is_array($order)) {
                    $this->fail('Each order_by entry must be an object.');
                }
                $col = (string) ($order['column'] ?? '');
                if (! in_array($col, $validAliases, true)) {
                    $this->assertIdentifier($col, 'order_by.column');
                }
                $dir = strtolower((string) ($order['direction'] ?? 'desc'));
                if (! in_array($dir, ['asc', 'desc'], true)) {
                    $this->fail("Unsupported order direction [{$dir}].");
                }
            }
        }
    }

    protected function assertIdentifier(string $identifier, string $field): void
    {
        if (! preg_match('/^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?$/', $identifier)) {
            $this->fail("Invalid SQL identifier [{$identifier}] in {$field}.");
        }

        $parts = explode('.', strtolower($identifier));
        $columnName = end($parts);
        if (in_array($columnName, self::FORBIDDEN_COLUMNS, true)) {
            $this->fail("Sensitive column [{$columnName}] is forbidden in {$field}.");
        }
    }

    protected function assertAlias(string $alias): void
    {
        if (! preg_match('/^[a-zA-Z_][a-zA-Z0-9_]{0,40}$/', $alias)) {
            $this->fail("Invalid SQL alias [{$alias}].");
        }
    }

    protected function fail(string $message): never
    {
        throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, $message, 422);
    }
}
