<?php

namespace App\AI\Analysis\Security;

use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\DatasetDefinition;
use App\AI\Analysis\Registry\AnalysisRegistry;
use App\AI\Analysis\Registry\DatasetRegistry;
use App\Models\User;

class AnalysisAuthorizationService
{
    public function __construct(
        protected DatasetRegistry $datasetRegistry,
        protected AnalysisRegistry $analysisRegistry,
    ) {}

    public function canAccessDataset(User $user, DatasetDefinition $dataset): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if (! $this->datasetRegistry->isEnabled($dataset->id)) {
            return false;
        }

        return $this->hasAnyPermission($user, $dataset->requiredPermissions);
    }

    public function canRunAnalysis(User $user, AnalysisDefinition $analysis): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if (! $this->analysisRegistry->isEnabled($analysis->id)) {
            return false;
        }

        $dataset = $this->datasetRegistry->get($analysis->datasetId);
        if (! $dataset || ! $this->canAccessDataset($user, $dataset)) {
            return false;
        }

        return $this->hasAnyPermission($user, $analysis->requiredPermissions);
    }

    /**
     * Resolve authoritative data scope for $user on $dataset.
     * NEVER trusts AI-supplied user_id or unauthorized branch_id.
     *
     * @param  array<string, mixed>  $requestedParams
     * @return array{level: string, branch_id: int|null, user_id: int|null, department_id: int|null}
     */
    public function resolveScope(User $user, DatasetDefinition $dataset, array $requestedParams = []): array
    {
        $isGlobalLeader = $this->isGlobalLeader($user);

        if ($dataset->scopeMode === 'self_or_global') {
            $canSeeCompanyKpi = $isGlobalLeader || $this->safeCan($user, 'kpiViewCompanyLeaderboard');

            if ($canSeeCompanyKpi) {
                return [
                    'level' => 'global',
                    'branch_id' => isset($requestedParams['branch_id']) && is_numeric($requestedParams['branch_id'])
                        ? (int) $requestedParams['branch_id']
                        : null,
                    'user_id' => null,
                    'department_id' => isset($requestedParams['department_id']) && is_numeric($requestedParams['department_id'])
                        ? (int) $requestedParams['department_id']
                        : null,
                ];
            }

            return [
                'level' => 'self',
                'branch_id' => $user->branch_id ? (int) $user->branch_id : null,
                'user_id' => (int) $user->id,
                'department_id' => $user->department_id ? (int) $user->department_id : null,
            ];
        }

        if ($isGlobalLeader) {
            return [
                'level' => 'global',
                'branch_id' => isset($requestedParams['branch_id']) && is_numeric($requestedParams['branch_id'])
                    ? (int) $requestedParams['branch_id']
                    : null,
                'user_id' => null,
                'department_id' => isset($requestedParams['department_id']) && is_numeric($requestedParams['department_id'])
                    ? (int) $requestedParams['department_id']
                    : null,
            ];
        }

        return [
            'level' => 'branch',
            'branch_id' => $user->branch_id ? (int) $user->branch_id : -1,
            'user_id' => null,
            'department_id' => null,
        ];
    }

    /**
     * Return all enabled analyses that $user is authorized to run.
     *
     * @return array<string, AnalysisDefinition>
     */
    public function authorizedAnalysesFor(User $user): array
    {
        return array_filter(
            $this->analysisRegistry->enabled(),
            fn (AnalysisDefinition $analysis): bool => $this->canRunAnalysis($user, $analysis)
        );
    }

    protected function isGlobalLeader(User $user): bool
    {
        return $user->hasRole('super_admin')
            || (method_exists($user, 'isSuperUser') && $user->isSuperUser())
            || $this->safeCan($user, 'isSuperAdmin')
            || $this->safeCan($user, 'isAGM');
    }

    /**
     * @param  array<int, string>  $permissions
     */
    protected function hasAnyPermission(User $user, array $permissions): bool
    {
        if (in_array('authenticated', $permissions, true)) {
            return true;
        }

        if ($this->isGlobalLeader($user)) {
            return true;
        }

        foreach ($permissions as $ability) {
            if ($this->safeCan($user, $ability)) {
                return true;
            }
        }

        return false;
    }

    protected function safeCan(User $user, string $ability): bool
    {
        try {
            return $user->can($ability);
        } catch (\Throwable) {
            return false;
        }
    }
}
