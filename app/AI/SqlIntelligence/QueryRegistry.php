<?php

namespace App\AI\SqlIntelligence;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\Models\AI\AIQueryDefinition;
use App\Models\User;
use Illuminate\Support\Collection;

class QueryRegistry
{
    public function __construct(
        protected QueryDefinitionValidator $definitionValidator,
        protected QueryCacheService $cacheService,
        protected MetricRegistry $metricRegistry,
    ) {}

    /**
     * Register or update a query definition after validating its JSON Query Builder configuration.
     * New queries default to `draft` unless `approval_status` is explicitly passed.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function register(array $attributes, ?User $actor = null): AIQueryDefinition
    {
        $key = trim((string) ($attributes['key'] ?? ''));
        if ($key === '' || ! preg_match('/^[a-z0-9_]+$/', $key)) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                'Query key must be lowercase alphanumeric with underscores.',
                422
            );
        }

        $queryType = (string) ($attributes['query_type'] ?? AIQueryDefinition::TYPE_BUILDER);
        $queryConfig = is_array($attributes['query_config'] ?? null) ? $attributes['query_config'] : [];
        $scopeMode = (string) ($attributes['scope_mode'] ?? 'branch');
        $maxRows = (int) ($attributes['max_rows'] ?? 100);
        $timeoutSeconds = (int) ($attributes['timeout_seconds'] ?? config('ai.sql_intelligence.default_timeout_seconds', 10));

        $this->definitionValidator->validate($queryType, $queryConfig, $scopeMode, $maxRows, $timeoutSeconds);

        $approvalStatus = (string) ($attributes['approval_status'] ?? AIQueryDefinition::APPROVAL_DRAFT);
        if (! in_array($approvalStatus, [
            AIQueryDefinition::APPROVAL_DRAFT,
            AIQueryDefinition::APPROVAL_APPROVED,
            AIQueryDefinition::APPROVAL_REJECTED,
            AIQueryDefinition::APPROVAL_ARCHIVED,
        ], true)) {
            throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Invalid approval_status [{$approvalStatus}].", 422);
        }

        $existing = AIQueryDefinition::where('key', $key)->first();
        $nextVersion = $existing ? ((int) $existing->version + 1) : (int) ($attributes['version'] ?? 1);

        $record = AIQueryDefinition::updateOrCreate(
            ['key' => $key],
            [
                'title' => trim((string) ($attributes['title'] ?? $key)),
                'description' => trim((string) ($attributes['description'] ?? '')),
                'query_type' => $queryType,
                'domain' => trim((string) ($attributes['domain'] ?? 'general')),
                'query_config' => $queryConfig,
                'parameter_schema' => is_array($attributes['parameter_schema'] ?? null) ? $attributes['parameter_schema'] : [],
                'permission_key' => trim((string) ($attributes['permission_key'] ?? 'authenticated')),
                'scope_mode' => $scopeMode,
                'cache_ttl_seconds' => max(0, (int) ($attributes['cache_ttl_seconds'] ?? config('ai.sql_intelligence.default_ttl_seconds', 300))),
                'max_rows' => $maxRows,
                'timeout_seconds' => $timeoutSeconds,
                'version' => $nextVersion,
                'approval_status' => $approvalStatus,
                'approved_by' => $approvalStatus === AIQueryDefinition::APPROVAL_APPROVED ? ($actor?->id ?? $existing?->approved_by) : null,
                'approved_at' => $approvalStatus === AIQueryDefinition::APPROVAL_APPROVED ? ($existing?->approved_at ?? now()) : null,
                'created_by' => $existing?->created_by ?? $actor?->id,
            ]
        );

        $this->cacheService->invalidateQuery($record->key);

        return $record;
    }

    public function approve(AIQueryDefinition $query, User $approver): AIQueryDefinition
    {
        $this->definitionValidator->validate(
            $query->query_type,
            (array) $query->query_config,
            $query->scope_mode,
            (int) $query->max_rows,
            (int) $query->timeout_seconds
        );

        $query->forceFill([
            'approval_status' => AIQueryDefinition::APPROVAL_APPROVED,
            'approved_by' => $approver->id,
            'approved_at' => now(),
            'version' => (int) $query->version + 1,
        ])->save();

        $this->cacheService->invalidateQuery($query->key);

        return $query->fresh();
    }

    public function reject(AIQueryDefinition $query, User $actor): AIQueryDefinition
    {
        $query->forceFill([
            'approval_status' => AIQueryDefinition::APPROVAL_REJECTED,
            'approved_by' => null,
            'approved_at' => null,
        ])->save();

        $this->cacheService->invalidateQuery($query->key);

        return $query->fresh();
    }

    public function findByKey(string $key): ?AIQueryDefinition
    {
        return AIQueryDefinition::where('key', trim($key))->first();
    }

    public function findApproved(string $key): ?AIQueryDefinition
    {
        return AIQueryDefinition::approved()
            ->where('key', trim($key))
            ->first();
    }

    /**
     * Find approved queries accessible to $user, optionally filtered by domain and search term.
     *
     * @return Collection<int, AIQueryDefinition>
     */
    public function searchApprovedForUser(User $user, ?string $search = null, ?string $domain = null): Collection
    {
        $query = AIQueryDefinition::approved()
            ->when($domain !== null && trim($domain) !== '', fn ($q) => $q->where('domain', trim($domain)))
            ->orderBy('domain')
            ->orderBy('key');

        if ($search !== null && trim($search) !== '') {
            $term = trim($search);
            $query->where(function ($sub) use ($term) {
                $sub->where('key', 'like', "%{$term}%")
                    ->orWhere('title', 'like', "%{$term}%")
                    ->orWhere('description', 'like', "%{$term}%")
                    ->orWhere('domain', 'like', "%{$term}%");
            });
        }

        return $query->get()
            ->filter(fn (AIQueryDefinition $q): bool => $this->metricRegistry->userHasPermission($user, $q->permission_key))
            ->values();
    }
}
