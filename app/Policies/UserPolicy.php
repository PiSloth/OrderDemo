<?php

namespace App\Policies;

use App\Models\User;
use Illuminate\Auth\Access\HandlesAuthorization;

class UserPolicy
{
    use HandlesAuthorization;

    public function viewAny(User $user): bool
    {
        return $user->can('ViewAny:User') || $user->can('view_any_user') || $user->can('account.view');
    }

    public function view(User $user): bool
    {
        return $user->can('View:User') || $user->can('view_user') || $user->can('account.view');
    }

    public function create(User $user): bool
    {
        return $user->can('Create:User') || $user->can('create_user');
    }

    public function update(User $user): bool
    {
        return $user->can('Update:User') || $user->can('update_user');
    }

    public function delete(User $user): bool
    {
        return $user->can('Delete:User') || $user->can('delete_user');
    }

    public function deleteAny(User $user): bool
    {
        return $user->can('DeleteAny:User') || $user->can('delete_any_user');
    }

    public function forceDelete(User $user): bool
    {
        return $user->can('ForceDelete:User') || $user->can('force_delete_user');
    }

    public function forceDeleteAny(User $user): bool
    {
        return $user->can('ForceDeleteAny:User') || $user->can('force_delete_any_user');
    }

    public function restore(User $user): bool
    {
        return $user->can('Restore:User') || $user->can('restore_user');
    }

    public function restoreAny(User $user): bool
    {
        return $user->can('RestoreAny:User') || $user->can('restore_any_user');
    }

    public function replicate(User $user): bool
    {
        return $user->can('Replicate:User') || $user->can('replicate_user');
    }

    public function reorder(User $user): bool
    {
        return $user->can('Reorder:User') || $user->can('reorder_user');
    }
}
