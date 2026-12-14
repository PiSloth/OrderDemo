<?php

namespace App\Policies;

use App\Models\User;
use Illuminate\Auth\Access\HandlesAuthorization;
use Spatie\Permission\Models\Role;

class RolePolicy
{
    use HandlesAuthorization;

    public function viewAny(User $user): bool
    {
        return $user->can('ViewAny:Role') || $user->can('view_any_role');
    }

    public function view(User $user, Role $role): bool
    {
        return $user->can('View:Role') || $user->can('view_role');
    }

    public function create(User $user): bool
    {
        return $user->can('Create:Role') || $user->can('create_role');
    }

    public function update(User $user, Role $role): bool
    {
        return $user->can('Update:Role') || $user->can('update_role');
    }

    public function delete(User $user, Role $role): bool
    {
        return $user->can('Delete:Role') || $user->can('delete_role');
    }

    public function deleteAny(User $user): bool
    {
        return $user->can('DeleteAny:Role') || $user->can('delete_any_role');
    }

    public function forceDelete(User $user, Role $role): bool
    {
        return $user->can('ForceDelete:Role') || $user->can('force_delete_role');
    }

    public function forceDeleteAny(User $user): bool
    {
        return $user->can('ForceDeleteAny:Role') || $user->can('force_delete_any_role');
    }

    public function restore(User $user, Role $role): bool
    {
        return $user->can('Restore:Role') || $user->can('restore_role');
    }

    public function restoreAny(User $user): bool
    {
        return $user->can('RestoreAny:Role') || $user->can('restore_any_role');
    }

    public function replicate(User $user, Role $role): bool
    {
        return $user->can('Replicate:Role') || $user->can('replicate_role');
    }

    public function reorder(User $user): bool
    {
        return $user->can('Reorder:Role') || $user->can('reorder_role');
    }
}
