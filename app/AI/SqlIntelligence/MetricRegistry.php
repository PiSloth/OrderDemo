<?php

namespace App\AI\SqlIntelligence;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\Models\AI\AIMetricDefinition;
use App\Models\User;
use Illuminate\Support\Collection;

class MetricRegistry
{
    /**
     * Register or update a business metric definition.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function register(array $attributes, ?User $actor = null): AIMetricDefinition
    {
        $key = trim((string) ($attributes['key'] ?? ''));
        if ($key === '' || ! preg_match('/^[a-z0-9_]+$/', $key)) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                'Metric key must be lowercase alphanumeric with underscores.',
                422
            );
        }

        $status = (string) ($attributes['status'] ?? AIMetricDefinition::STATUS_ACTIVE);
        if (! in_array($status, [
            AIMetricDefinition::STATUS_DRAFT,
            AIMetricDefinition::STATUS_ACTIVE,
            AIMetricDefinition::STATUS_DEPRECATED,
        ], true)) {
            throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Invalid metric status [{$status}].", 422);
        }

        $existing = AIMetricDefinition::where('key', $key)->first();
        $nextVersion = $existing ? ((int) $existing->version + 1) : (int) ($attributes['version'] ?? 1);

        return AIMetricDefinition::updateOrCreate(
            ['key' => $key],
            [
                'name' => trim((string) ($attributes['name'] ?? $key)),
                'domain' => trim((string) ($attributes['domain'] ?? 'general')),
                'business_definition' => trim((string) ($attributes['business_definition'] ?? '')),
                'formula_description' => isset($attributes['formula_description']) ? trim((string) $attributes['formula_description']) : null,
                'allowed_dimensions' => array_values((array) ($attributes['allowed_dimensions'] ?? [])),
                'allowed_filters' => array_values((array) ($attributes['allowed_filters'] ?? [])),
                'permission_key' => trim((string) ($attributes['permission_key'] ?? 'authenticated')),
                'version' => $nextVersion,
                'status' => $status,
                'created_by' => $existing?->created_by ?? $actor?->id,
                'approved_by' => $status === AIMetricDefinition::STATUS_ACTIVE ? ($actor?->id ?? $existing?->approved_by) : null,
            ]
        );
    }

    /**
     * @return Collection<int, AIMetricDefinition>
     */
    public function allActive(?string $domain = null): Collection
    {
        return AIMetricDefinition::query()
            ->active()
            ->when($domain !== null && trim($domain) !== '', fn ($q) => $q->where('domain', trim($domain)))
            ->orderBy('domain')
            ->orderBy('key')
            ->get();
    }

    /**
     * Return active metrics that $user is permitted to view.
     *
     * @return Collection<int, AIMetricDefinition>
     */
    public function forUser(User $user, ?string $domain = null): Collection
    {
        return $this->allActive($domain)
            ->filter(fn (AIMetricDefinition $m): bool => $this->userHasPermission($user, $m->permission_key))
            ->values();
    }

    public function findByKey(string $key, ?User $user = null): ?AIMetricDefinition
    {
        $metric = AIMetricDefinition::query()
            ->active()
            ->where('key', trim($key))
            ->first();

        if (! $metric) {
            return null;
        }

        if ($user !== null && ! $this->userHasPermission($user, $metric->permission_key)) {
            return null;
        }

        return $metric;
    }

    public function userHasPermission(User $user, string $permissionKey): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($permissionKey === 'authenticated' || $permissionKey === '') {
            return true;
        }

        if ($user->hasRole('super_admin') || (method_exists($user, 'isSuperUser') && $user->isSuperUser())) {
            return true;
        }

        foreach (explode('|', $permissionKey) as $ability) {
            $ability = trim($ability);
            if ($ability === '') {
                continue;
            }
            try {
                if ($user->can($ability)) {
                    return true;
                }
            } catch (\Throwable) {
                // ignore unknown gate/permission
            }
        }

        return false;
    }
}
