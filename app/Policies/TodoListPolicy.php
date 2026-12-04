<?php

namespace App\Policies;

use App\Models\TodoList;
use App\Models\User;

class TodoListPolicy
{
    public function view(User $user, TodoList $todo): bool
    {
        return $this->canAccess($user, $todo);
    }

    public function update(User $user, TodoList $todo): bool
    {
        return $this->canAccess($user, $todo);
    }

    public function complete(User $user, TodoList $todo): bool
    {
        return $this->canAccess($user, $todo);
    }

    public function delete(User $user, TodoList $todo): bool
    {
        return $this->canAccess($user, $todo);
    }

    protected function canAccess(User $user, TodoList $todo): bool
    {
        if (method_exists($user, 'isSuperUser') && $user->isSuperUser()) {
            return true;
        }

        if ($todo->assigned_user_id && (int) $todo->assigned_user_id === (int) $user->id) {
            return true;
        }

        if ($todo->created_by_user_id && (int) $todo->created_by_user_id === (int) $user->id) {
            return true;
        }

        if ($user->department_id) {
            $deptId = (int) $user->department_id;
            if (
                ($todo->requested_by_department_id && (int) $todo->requested_by_department_id === $deptId)
                || ($todo->assignedUser?->department_id && (int) $todo->assignedUser->department_id === $deptId)
                || ($todo->createdByUser?->department_id && (int) $todo->createdByUser->department_id === $deptId)
            ) {
                return true;
            }
        }

        $relatedResolverIds = app(\App\Services\Todo\TodoTaskService::class)
            ->resolveRelatedResolverIds($todo);
        if (in_array((int) $user->id, $relatedResolverIds, true)) {
            return true;
        }

        return false;
    }
}
