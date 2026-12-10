<?php

namespace App\Services\Todo;

use App\Models\TodoCreationRule;
use App\Models\User;
use Illuminate\Support\Collection;
use Spatie\Permission\Models\Role;

class TodoScopeResolver
{
    /**
     * Resolve all active (non-suspended) users matching a scope tuple.
     *
     * @param string|null $scopeType department|office_position|role|specific
     * @param array<int|string>|null $scopeIds
     * @return Collection<int, User>
     */
    public function resolveUsers(?string $scopeType, ?array $scopeIds): Collection
    {
        $ids = array_values(array_filter(
            is_array($scopeIds) ? $scopeIds : [],
            fn ($v) => $v !== null && $v !== ''
        ));

        if (!$scopeType || empty($ids)) {
            return collect();
        }

        $baseQuery = User::query()->where(function ($q) {
            $q->whereNull('suspended')->orWhere('suspended', false);
        });

        return match ($scopeType) {
            TodoCreationRule::SCOPE_DEPARTMENT => $baseQuery
                ->whereIn('department_id', array_map('intval', $ids))
                ->get(),

            TodoCreationRule::SCOPE_OFFICE_POSITION => $baseQuery
                ->whereIn('office_position_id', array_map('intval', $ids))
                ->get(),

            TodoCreationRule::SCOPE_ROLE => $this->resolveByRoles($baseQuery, $ids),

            TodoCreationRule::SCOPE_SPECIFIC => $baseQuery
                ->whereIn('id', array_map('intval', $ids))
                ->get(),

            default => collect(),
        };
    }

    /**
     * Resolve user IDs matching a scope tuple.
     *
     * @return array<int>
     */
    public function resolveUserIds(?string $scopeType, ?array $scopeIds): array
    {
        return $this->resolveUsers($scopeType, $scopeIds)
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Check whether a specific user matches the given scope tuple.
     */
    public function userMatchesScope(User $user, ?string $scopeType, ?array $scopeIds): bool
    {
        $ids = array_values(array_filter(
            is_array($scopeIds) ? $scopeIds : [],
            fn ($v) => $v !== null && $v !== ''
        ));

        if (!$scopeType || empty($ids)) {
            return false;
        }

        if ($user->suspended) {
            return false;
        }

        return match ($scopeType) {
            TodoCreationRule::SCOPE_DEPARTMENT => $user->department_id !== null
                && in_array((int) $user->department_id, array_map('intval', $ids), true),

            TodoCreationRule::SCOPE_OFFICE_POSITION => $user->office_position_id !== null
                && in_array((int) $user->office_position_id, array_map('intval', $ids), true),

            TodoCreationRule::SCOPE_ROLE => $this->userMatchesRoles($user, $ids),

            TodoCreationRule::SCOPE_SPECIFIC => in_array((int) $user->id, array_map('intval', $ids), true),

            default => false,
        };
    }

    /**
     * @param \Illuminate\Database\Eloquent\Builder $baseQuery
     * @param array<int|string> $roleIdsOrNames
     */
    protected function resolveByRoles($baseQuery, array $roleIdsOrNames): Collection
    {
        $numericIds = array_values(array_filter($roleIdsOrNames, fn ($v) => is_numeric($v)));
        $names = array_values(array_filter($roleIdsOrNames, fn ($v) => !is_numeric($v)));

        if (!empty($numericIds)) {
            $namesFromIds = Role::query()
                ->whereIn('id', array_map('intval', $numericIds))
                ->pluck('name')
                ->all();
            $names = array_values(array_unique(array_merge($names, $namesFromIds)));
        }

        if (empty($names)) {
            return collect();
        }

        return $baseQuery->role($names)->get();
    }

    /**
     * @param array<int|string> $roleIdsOrNames
     */
    protected function userMatchesRoles(User $user, array $roleIdsOrNames): bool
    {
        $numericIds = array_values(array_filter($roleIdsOrNames, fn ($v) => is_numeric($v)));
        $names = array_values(array_filter($roleIdsOrNames, fn ($v) => !is_numeric($v)));

        if (!empty($numericIds)) {
            $namesFromIds = Role::query()
                ->whereIn('id', array_map('intval', $numericIds))
                ->pluck('name')
                ->all();
            $names = array_values(array_unique(array_merge($names, $namesFromIds)));
        }

        if (empty($names)) {
            return false;
        }

        return $user->hasAnyRole($names);
    }
}
