<?php

namespace App\AI\SqlIntelligence;

use App\Models\AI\AIQueryDefinition;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Illuminate\Support\Facades\Cache;

class QueryCacheService
{
    protected const GLOBAL_GEN_KEY = 'ai_sql:gen:global';

    /**
     * Build a deterministic, permission- and scope-isolated cache key.
     *
     * @param  array<string, mixed>  $scope
     * @param  array<string, mixed>  $normalizedParameters
     */
    public function makeKey(
        AIQueryDefinition $query,
        array $scope,
        array $normalizedParameters
    ): string {
        $store = $this->store();
        $globalGen = (int) $store->get(self::GLOBAL_GEN_KEY, 1);
        $queryGen = (int) $store->get($this->queryGenKey($query->key), 1);

        $scopePayload = [
            'permission_key' => $query->permission_key,
            'scope_mode' => $query->scope_mode,
            'level' => $scope['level'] ?? 'branch',
            'branch_id' => $scope['branch_id'] ?? null,
            'department_id' => $scope['department_id'] ?? null,
            'user_id' => $scope['user_id'] ?? null,
        ];
        ksort($scopePayload);

        $paramsCopy = $normalizedParameters;
        ksort($paramsCopy);

        $scopeHash = hash('sha256', (string) json_encode($scopePayload));
        $paramsHash = hash('sha256', (string) json_encode($paramsCopy));

        return "ai_sql:{$query->key}:v{$query->version}:g{$globalGen}:q{$queryGen}:{$scopeHash}:{$paramsHash}";
    }

    /**
     * Retrieve a cached query result or compute and store it if TTL > 0.
     *
     * @param  array<string, mixed>  $scope
     * @param  array<string, mixed>  $normalizedParameters
     * @param  callable(): array<string, mixed>  $resolver
     * @return array{data: array<string, mixed>, cache_hit: bool, cache_key: string}
     */
    public function remember(
        AIQueryDefinition $query,
        array $scope,
        array $normalizedParameters,
        callable $resolver
    ): array {
        $key = $this->makeKey($query, $scope, $normalizedParameters);
        $ttl = max(0, (int) ($query->cache_ttl_seconds ?? config('ai.sql_intelligence.default_ttl_seconds', 300)));

        if ($ttl === 0) {
            return [
                'data' => $resolver(),
                'cache_hit' => false,
                'cache_key' => $key,
            ];
        }

        $store = $this->store();
        $cached = $store->get($key);

        if (is_array($cached)) {
            return [
                'data' => $cached,
                'cache_hit' => true,
                'cache_key' => $key,
            ];
        }

        $data = $resolver();
        $store->put($key, $data, now()->addSeconds($ttl));

        return [
            'data' => $data,
            'cache_hit' => false,
            'cache_key' => $key,
        ];
    }

    /**
     * Invalidate all cached entries for a specific query key (works on file/database/array stores).
     */
    public function invalidateQuery(string $queryKey): void
    {
        $store = $this->store();
        $genKey = $this->queryGenKey($queryKey);
        $next = ((int) $store->get($genKey, 1)) + 1;
        $store->forever($genKey, $next);
    }

    /**
     * Invalidate all cached SQL Intelligence results across all queries.
     */
    public function invalidateAll(): void
    {
        $store = $this->store();
        $next = ((int) $store->get(self::GLOBAL_GEN_KEY, 1)) + 1;
        $store->forever(self::GLOBAL_GEN_KEY, $next);
    }

    protected function queryGenKey(string $queryKey): string
    {
        return "ai_sql:gen:query:{$queryKey}";
    }

    protected function store(): CacheRepository
    {
        $storeName = config('ai.sql_intelligence.cache_store');

        return $storeName ? Cache::store((string) $storeName) : Cache::store();
    }
}
