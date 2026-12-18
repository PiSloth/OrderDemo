<?php

namespace App\AI\SqlIntelligence;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\Analysis\Registry\AnalysisRegistry;
use App\Models\AI\AIAnalysisLog;
use App\Models\AI\AIConversation;
use App\Models\AI\AIQueryDefinition;
use App\Models\User;
use Illuminate\Database\Connection;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Throwable;

class QueryExecutionService
{
    public function __construct(
        protected QueryRegistry $queryRegistry,
        protected MetricRegistry $metricRegistry,
        protected QueryDefinitionValidator $definitionValidator,
        protected QueryParameterValidator $parameterValidator,
        protected QueryCacheService $cacheService,
        protected AnalysisRegistry $analysisRegistry,
    ) {}

    /**
     * Execute an approved query definition safely with authorization, parameter validation,
     * scope isolation, read-only transaction safety, row caps, caching, and audit logging.
     *
     * @param  array<string, mixed>  $rawParameters
     * @return array<string, mixed>
     */
    public function execute(
        User $user,
        string $queryKey,
        array $rawParameters = [],
        ?AIConversation $conversation = null
    ): array {
        $startedAt = microtime(true);
        $queryDef = $this->queryRegistry->findByKey($queryKey);

        if (! $queryDef) {
            $this->logExecution($user, $conversation, 'unknown', $queryKey, $rawParameters, [], 0, AIAnalysisLog::STATUS_INVALID, AnalysisException::CODE_NOT_FOUND, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_NOT_FOUND, "Query definition [{$queryKey}] not found.", 404);
        }

        if (! $queryDef->isApproved()) {
            $this->logExecution($user, $conversation, $queryDef->domain, $queryDef->key, $rawParameters, [], 0, AIAnalysisLog::STATUS_DENIED, AnalysisException::CODE_DISABLED, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_DISABLED, "Query [{$queryDef->key}] is not approved for execution.", 403);
        }

        if (! $this->metricRegistry->userHasPermission($user, $queryDef->permission_key)) {
            $this->logExecution($user, $conversation, $queryDef->domain, $queryDef->key, $rawParameters, [], 0, AIAnalysisLog::STATUS_DENIED, AnalysisException::CODE_UNAUTHORIZED, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_UNAUTHORIZED, "You are not authorized to execute [{$queryDef->title}].", 403);
        }

        // Re-validate stored query_config before execution
        $this->definitionValidator->validate(
            $queryDef->query_type,
            (array) $queryDef->query_config,
            $queryDef->scope_mode,
            (int) $queryDef->max_rows,
            (int) $queryDef->timeout_seconds
        );

        $params = $this->parameterValidator->validateAndNormalize($queryDef, $rawParameters);
        $scope = $this->resolveAuthoritativeScope($user, $queryDef, $params);

        try {
            $cached = $this->cacheService->remember($queryDef, $scope, $params, function () use ($queryDef, $user, $params, $scope): array {
                if ($queryDef->query_type === AIQueryDefinition::TYPE_EXECUTOR) {
                    return $this->runApprovedExecutor($queryDef, $user, $params, $scope);
                }

                return $this->runApprovedBuilder($queryDef, $params, $scope);
            });
        } catch (AnalysisException $e) {
            $this->logExecution($user, $conversation, $queryDef->domain, $queryDef->key, $params, $scope, 0, AIAnalysisLog::STATUS_FAILED, $e->errorCode, $startedAt);
            throw $e;
        } catch (Throwable $e) {
            $this->logExecution($user, $conversation, $queryDef->domain, $queryDef->key, $params, $scope, 0, AIAnalysisLog::STATUS_FAILED, AnalysisException::CODE_EXECUTION_FAILED, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_EXECUTION_FAILED, 'Failed to execute approved query safely.', 500, $e);
        }

        $result = $cached['data'];
        $result['cache_hit'] = $cached['cache_hit'];
        $result['query_key'] = $queryDef->key;
        $result['query_version'] = (int) $queryDef->version;
        $result['title'] = $queryDef->title;
        $result['domain'] = $queryDef->domain;
        $result['scope_applied'] = $scope;
        $result['parameters'] = $params;

        $this->logExecution(
            $user,
            $conversation,
            $queryDef->domain,
            $queryDef->key,
            $params,
            $scope,
            count($result['rows'] ?? []),
            AIAnalysisLog::STATUS_SUCCEEDED,
            null,
            $startedAt
        );

        return $result;
    }

    /**
     * Compare two date periods for an approved query and compute numeric deltas & growth %.
     *
     * @param  array<string, mixed>  $extraParameters
     * @return array<string, mixed>
     */
    public function comparePeriods(
        User $user,
        string $queryKey,
        string $currentFrom,
        string $currentTo,
        string $previousFrom,
        string $previousTo,
        array $extraParameters = [],
        ?AIConversation $conversation = null
    ): array {
        $current = $this->execute($user, $queryKey, array_merge($extraParameters, [
            'date_from' => $currentFrom,
            'date_to' => $currentTo,
        ]), $conversation);

        $previous = $this->execute($user, $queryKey, array_merge($extraParameters, [
            'date_from' => $previousFrom,
            'date_to' => $previousTo,
        ]), $conversation);

        $currentSummary = $current['summary_metrics'] ?? [];
        $previousSummary = $previous['summary_metrics'] ?? [];
        $comparison = [];

        $metricKeys = array_unique(array_merge(array_keys($currentSummary), array_keys($previousSummary)));
        foreach ($metricKeys as $metric) {
            $curVal = $currentSummary[$metric] ?? null;
            $prevVal = $previousSummary[$metric] ?? null;
            if (! is_numeric($curVal) || ! is_numeric($prevVal)) {
                continue;
            }

            $curFloat = (float) $curVal;
            $prevFloat = (float) $prevVal;
            $delta = round($curFloat - $prevFloat, 2);
            $pctChange = $prevFloat != 0.0
                ? round((($curFloat - $prevFloat) / abs($prevFloat)) * 100, 2)
                : ($curFloat > 0 ? 100.0 : 0.0);

            $comparison[$metric] = [
                'current' => $curFloat,
                'previous' => $prevFloat,
                'delta' => $delta,
                'pct_change' => $pctChange,
            ];
        }

        return [
            'query_key' => $queryKey,
            'title' => $current['title'],
            'domain' => $current['domain'],
            'current_period' => ['date_from' => $currentFrom, 'date_to' => $currentTo],
            'previous_period' => ['date_from' => $previousFrom, 'date_to' => $previousTo],
            'comparison' => $comparison,
            'current_summary' => $currentSummary,
            'previous_summary' => $previousSummary,
            'current_rows' => $current['rows'] ?? [],
            'previous_rows' => $previous['rows'] ?? [],
            'scope_applied' => $current['scope_applied'] ?? [],
        ];
    }

    /**
     * Compile and execute a validated JSON Query Builder definition inside a MySQL READ ONLY transaction.
     *
     * @param  array<string, mixed>  $params
     * @param  array<string, mixed>  $scope
     * @return array<string, mixed>
     */
    protected function runApprovedBuilder(AIQueryDefinition $queryDef, array $params, array $scope): array
    {
        $config = (array) $queryDef->query_config;
        $connectionName = config('ai.sql_intelligence.connection');
        /** @var Connection $conn */
        $conn = $connectionName ? DB::connection((string) $connectionName) : DB::connection();

        $executeQuery = function () use ($conn, $queryDef, $config, $params, $scope): array {
            $tableExpr = isset($config['alias']) && $config['alias'] !== ''
                ? "{$config['table']} as {$config['alias']}"
                : (string) $config['table'];

            $builder = $conn->table($tableExpr);

            // Joins
            foreach (($config['joins'] ?? []) as $join) {
                $joinTable = isset($join['alias']) && $join['alias'] !== ''
                    ? "{$join['table']} as {$join['alias']}"
                    : (string) $join['table'];
                $type = strtolower((string) ($join['type'] ?? 'inner'));

                if ($type === 'left') {
                    $builder->leftJoin($joinTable, (string) $join['first'], '=', (string) $join['second']);
                } else {
                    $builder->join($joinTable, (string) $join['first'], '=', (string) $join['second']);
                }
            }

            // Select columns & safe aggregates
            $numericAliases = [];
            foreach (($config['select'] ?? []) as $item) {
                $alias = isset($item['alias']) && $item['alias'] !== '' ? (string) $item['alias'] : null;

                if (isset($item['aggregate'])) {
                    $agg = strtoupper((string) $item['aggregate']);
                    $col = (string) ($item['column'] ?? '*');
                    $wrappedCol = $col === '*' ? '*' : $conn->getQueryGrammar()->wrap($col);
                    $expr = "{$agg}({$wrappedCol})";

                    if (isset($item['round']) && is_numeric($item['round'])) {
                        $precision = max(0, min(6, (int) $item['round']));
                        $expr = "ROUND({$expr}, {$precision})";
                    }

                    $targetAlias = $alias ?? strtolower($agg . '_' . str_replace(['.', '*'], ['_', 'all'], $col));
                    $wrappedAlias = $conn->getQueryGrammar()->wrap($targetAlias);
                    $builder->selectRaw("COALESCE({$expr}, 0) as {$wrappedAlias}");
                    $numericAliases[] = $targetAlias;
                } else {
                    $col = (string) $item['column'];
                    $builder->addSelect($alias ? "{$col} as {$alias}" : $col);
                }
            }

            // Static & parameterized filters
            foreach (($config['filters'] ?? []) as $filter) {
                $this->applyFilter($builder, $filter, $params);
            }

            // Date range filter
            if (! empty($config['date_column']) && isset($params['date_from'], $params['date_to'])) {
                $dateCol = (string) $config['date_column'];
                $builder->whereDate($dateCol, '>=', (string) $params['date_from'])
                    ->whereDate($dateCol, '<=', (string) $params['date_to']);
            }

            // Authoritative user scope enforcement
            $scopeCols = is_array($config['scope_columns'] ?? null) ? $config['scope_columns'] : [];
            if ($scope['level'] === 'self' && ! empty($scopeCols['user']) && $scope['user_id'] !== null) {
                $builder->where((string) $scopeCols['user'], (int) $scope['user_id']);
            } else {
                if (! empty($scopeCols['branch']) && $scope['branch_id'] !== null) {
                    $builder->where((string) $scopeCols['branch'], (int) $scope['branch_id']);
                }
                if (! empty($scopeCols['department']) && $scope['department_id'] !== null) {
                    $builder->where((string) $scopeCols['department'], (int) $scope['department_id']);
                }
            }

            // Group By
            foreach (($config['group_by'] ?? []) as $groupCol) {
                $builder->groupBy((string) $groupCol);
            }

            // Order By
            foreach (($config['order_by'] ?? []) as $order) {
                $builder->orderBy((string) $order['column'], strtolower((string) ($order['direction'] ?? 'desc')));
            }

            // Hard row limit
            $limit = min(
                (int) ($params['limit'] ?? $queryDef->max_rows),
                (int) $queryDef->max_rows,
                (int) config('ai.sql_intelligence.max_rows', 200)
            );

            $rows = $builder
                ->limit($limit)
                ->get()
                ->map(static fn ($row): array => (array) $row)
                ->all();

            // Build summary metrics by summing numeric aggregate columns
            $summaryMetrics = ['row_count' => count($rows)];
            foreach ($numericAliases as $alias) {
                $vals = array_column($rows, $alias);
                $summaryMetrics[$alias] = round(array_sum(array_map('floatval', $vals)), 2);
            }

            return [
                'summary_metrics' => $summaryMetrics,
                'rows' => $rows,
                'period' => isset($params['date_from'], $params['date_to'])
                    ? ['date_from' => $params['date_from'], 'date_to' => $params['date_to']]
                    : null,
            ];
        };

        $enforceReadOnly = (bool) config('ai.sql_intelligence.enforce_readonly_transaction', true);
        $timeoutMs = max(1000, min((int) $queryDef->timeout_seconds, 15) * 1000);

        // Apply MySQL READ ONLY transaction & statement timeout when supported and not already inside an outer test transaction
        if ($conn->getDriverName() === 'mysql' && $enforceReadOnly && $conn->transactionLevel() === 0) {
            $pdo = $conn->getPdo();
            $pdo->exec("SET SESSION max_execution_time = {$timeoutMs}");
            $pdo->exec('SET TRANSACTION READ ONLY');
            $conn->beginTransaction();
            try {
                $result = $executeQuery();
                $conn->commit();

                return $result;
            } catch (Throwable $e) {
                $conn->rollBack();
                throw $e;
            }
        }

        return $executeQuery();
    }

    /**
     * Delegate `query_type = 'executor'` to an already-verified Laravel Analytics executor.
     *
     * @param  array<string, mixed>  $params
     * @param  array<string, mixed>  $scope
     * @return array<string, mixed>
     */
    protected function runApprovedExecutor(
        AIQueryDefinition $queryDef,
        User $user,
        array $params,
        array $scope
    ): array {
        $analysisId = (string) ($queryDef->query_config['analysis_id'] ?? '');
        $analysis = $this->analysisRegistry->get($analysisId);
        if (! $analysis) {
            throw new AnalysisException(AnalysisException::CODE_NOT_FOUND, "Backing analysis [{$analysisId}] not found.", 404);
        }

        /** @var AnalysisExecutorInterface $executor */
        $executor = app($analysis->executorClass);
        $analysisResult = $executor->execute($analysis, $user, $params, $scope);

        $limit = min(
            (int) ($params['limit'] ?? $queryDef->max_rows),
            (int) $queryDef->max_rows,
            (int) config('ai.sql_intelligence.max_rows', 200)
        );

        return [
            'summary_metrics' => $analysisResult->summaryMetrics,
            'rows' => array_slice($analysisResult->rows, 0, $limit),
            'period' => $analysisResult->period,
            'chart' => $analysisResult->chart,
        ];
    }

    /**
     * @param  array<string, mixed>  $filter
     * @param  array<string, mixed>  $params
     */
    protected function applyFilter(Builder $builder, array $filter, array $params): void
    {
        $column = (string) $filter['column'];
        $op = strtolower((string) ($filter['operator'] ?? '='));

        if ($op === 'is_null') {
            $builder->whereNull($column);

            return;
        }
        if ($op === 'is_not_null') {
            $builder->whereNotNull($column);

            return;
        }

        if (isset($filter['param'])) {
            $paramKey = (string) $filter['param'];
            if (! array_key_exists($paramKey, $params) || $params[$paramKey] === null || $params[$paramKey] === '') {
                return;
            }
            $value = $params[$paramKey];
        } else {
            $value = $filter['value'] ?? null;
        }

        if ($op === 'in') {
            $builder->whereIn($column, (array) $value);
        } elseif ($op === 'not_in') {
            $builder->whereNotIn($column, (array) $value);
        } else {
            $builder->where($column, $op, $value);
        }
    }

    /**
     * Resolve authoritative user scope (never trusts unauthorized branch/department/user parameters).
     *
     * @param  array<string, mixed>  $params
     * @return array{level: string, branch_id: int|null, department_id: int|null, user_id: int|null}
     */
    protected function resolveAuthoritativeScope(User $user, AIQueryDefinition $queryDef, array $params): array
    {
        $isGlobalLeader = $user->hasRole('super_admin')
            || (method_exists($user, 'isSuperUser') && $user->isSuperUser())
            || $this->metricRegistry->userHasPermission($user, 'isSuperAdmin|isAGM');

        if ($queryDef->scope_mode === 'global') {
            return [
                'level' => 'global',
                'branch_id' => isset($params['branch_id']) ? (int) $params['branch_id'] : null,
                'department_id' => isset($params['department_id']) ? (int) $params['department_id'] : null,
                'user_id' => null,
            ];
        }

        if ($queryDef->scope_mode === 'self_or_global') {
            if ($isGlobalLeader || $this->metricRegistry->userHasPermission($user, 'kpiViewCompanyLeaderboard')) {
                return [
                    'level' => 'global',
                    'branch_id' => isset($params['branch_id']) ? (int) $params['branch_id'] : null,
                    'department_id' => isset($params['department_id']) ? (int) $params['department_id'] : null,
                    'user_id' => null,
                ];
            }

            return [
                'level' => 'self',
                'branch_id' => $user->branch_id ? (int) $user->branch_id : null,
                'department_id' => $user->department_id ? (int) $user->department_id : null,
                'user_id' => (int) $user->id,
            ];
        }

        if ($queryDef->scope_mode === 'department') {
            if ($isGlobalLeader) {
                return [
                    'level' => 'global',
                    'branch_id' => isset($params['branch_id']) ? (int) $params['branch_id'] : null,
                    'department_id' => isset($params['department_id']) ? (int) $params['department_id'] : null,
                    'user_id' => null,
                ];
            }

            return [
                'level' => 'department',
                'branch_id' => null,
                'department_id' => $user->department_id ? (int) $user->department_id : -1,
                'user_id' => null,
            ];
        }

        // Default: branch scope
        if ($isGlobalLeader) {
            return [
                'level' => 'global',
                'branch_id' => isset($params['branch_id']) ? (int) $params['branch_id'] : null,
                'department_id' => isset($params['department_id']) ? (int) $params['department_id'] : null,
                'user_id' => null,
            ];
        }

        return [
            'level' => 'branch',
            'branch_id' => $user->branch_id ? (int) $user->branch_id : -1,
            'department_id' => null,
            'user_id' => null,
        ];
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function logExecution(
        User $user,
        ?AIConversation $conversation,
        string $domain,
        string $queryKey,
        array $parameters,
        array $scope,
        int $rowCount,
        string $status,
        ?string $errorCode,
        float $startedAt
    ): void {
        AIAnalysisLog::create([
            'user_id' => $user->id,
            'conversation_id' => $conversation?->id,
            'dataset_id' => "sql:{$domain}",
            'analysis_id' => $queryKey,
            'parameters' => $parameters,
            'scope_applied' => $scope,
            'row_count' => $rowCount,
            'status' => $status,
            'error_code' => $errorCode,
            'duration_ms' => (int) round((microtime(true) - $startedAt) * 1000),
            'created_at' => now(),
        ]);
    }
}
