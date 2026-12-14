<?php

namespace App\Policies;

use App\Models\User;
use Illuminate\Auth\Access\HandlesAuthorization;
use Spatie\Permission\Models\Permission;

class PermissionPolicy
{
    use HandlesAuthorization;

    public function viewAny(User $user): bool
    {
        return $user->can('ViewAny:Permission') || $user->can('view_any_permission') || $user->can('permission.view');
    }

    public function view(User $user, Permission $permission): bool
    {
        return $user->can('View:Permission') || $user->can('view_permission') || $user->can('permission.view');
    }

    public function create(User $user): bool
    {
        return $user->can('Create:Permission') || $user->can('create_permission');
    }

    public function update(User $user, Permission $permission): bool
    {
        return $user->can('Update:Permission') || $user->can('update_permission');
    }

    public function delete(User $user, Permission $permission): bool
    {
        return $user->can('Delete:Permission') || $user->can('delete_permission');
    }

    public function deleteAny(User $user): bool
    {
        return $user->can('DeleteAny:Permission') || $user->can('delete_any_permission');
    }

    public function forceDelete(User $user, Permission $permission): bool
    {
        return $user->can('ForceDelete:Permission') || $user->can('force_delete_permission');
    }

    public function forceDeleteAny(User $user): bool
    {
        return $user->can('ForceDeleteAny:Permission') || $user->can('force_delete_any_permission');
    }

    public function restore(User $user, Permission $permission): bool
    {
        return $user->can('Restore:Permission') || $user->can('restore_permission');
    }

    public function restoreAny(User $user): bool
    {
        return $user->can('RestoreAny:Permission') || $user->can('restore_any_permission');
    }

    public function replicate(User $user, Permission $permission): bool
    {
        return $user->can('Replicate:Permission') || $user->can('replicate_permission');
    }

    public function reorder(User $user): bool
    {
        return $user->can('Reorder:Permission') || $user->can('reorder_permission');
    }
}
