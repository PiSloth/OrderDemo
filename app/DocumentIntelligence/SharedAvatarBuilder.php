<?php

namespace App\DocumentIntelligence;

use App\Models\Department;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Role;

class SharedAvatarBuilder
{
    /**
     * Batch-resolve user, department, and role lookup maps for a collection of items
     * that have `permissions`, `owner`/`creator`, and `department` relations.
     *
     * @param  iterable<int, mixed>  $items
     * @return array{users: Collection<int, User>, departments: Collection<int, Department>, roles: Collection<int, Role>}
     */
    public function preloadLookups(iterable $items): array
    {
        $userIds = [];
        $deptIds = [];
        $roleIds = [];

        foreach ($items as $item) {
            if (! empty($item->permissions)) {
                foreach ($item->permissions as $p) {
                    if ($p->grantee_type === 'user') {
                        $userIds[] = (int) $p->grantee_id;
                    } elseif ($p->grantee_type === 'department') {
                        $deptIds[] = (int) $p->grantee_id;
                    } elseif ($p->grantee_type === 'role') {
                        $roleIds[] = (int) $p->grantee_id;
                    }
                }
            }
        }

        $userIds = array_values(array_unique(array_filter($userIds)));
        $deptIds = array_values(array_unique(array_filter($deptIds)));
        $roleIds = array_values(array_unique(array_filter($roleIds)));

        return [
            'users' => $userIds !== []
                ? User::whereIn('id', $userIds)->get(['id', 'name', 'profile_photo_path'])->keyBy('id')
                : collect(),
            'departments' => $deptIds !== []
                ? Department::whereIn('id', $deptIds)->get(['id', 'name'])->keyBy('id')
                : collect(),
            'roles' => $roleIds !== []
                ? Role::whereIn('id', $roleIds)->get(['id', 'name'])->keyBy('id')
                : collect(),
        ];
    }

    /**
     * Build avatar chips for a file, sheet, word doc, or folder.
     *
     * @param  array{users: Collection<int, User>, departments: Collection<int, Department>, roles: Collection<int, Role>}  $lookups
     * @return array<int, array{key: string, type: string, name: string, initials: string, photo_url: ?string}>
     */
    public function buildForItem(mixed $item, array $lookups = []): array
    {
        $avatars = [];
        $seen = [];

        $addAvatar = static function (string $key, string $type, string $name, ?string $photoPath = null) use (&$avatars, &$seen): void {
            if (isset($seen[$key])) {
                return;
            }
            $seen[$key] = true;

            $photoUrl = null;
            if ($photoPath) {
                $photoUrl = str_starts_with($photoPath, 'http')
                    ? $photoPath
                    : Storage::url($photoPath);
            }

            $avatars[] = [
                'key' => $key,
                'type' => $type,
                'name' => $name,
                'initials' => self::makeInitials($name),
                'photo_url' => $photoUrl,
            ];
        };

        // 1. Owner or Folder Creator
        $owner = $item->owner ?? $item->creator ?? null;
        if ($owner && ! empty($owner->name)) {
            $addAvatar('user:' . $owner->id, 'user', (string) $owner->name . ' (Owner)', $owner->profile_photo_path ?? null);
        }

        // 2. Explicit permission grants (users first, then departments, then roles)
        $usersMap = $lookups['users'] ?? collect();
        $deptsMap = $lookups['departments'] ?? collect();
        $rolesMap = $lookups['roles'] ?? collect();

        if (! empty($item->permissions)) {
            foreach ($item->permissions as $p) {
                $role = (string) ($p->role ?? '');
                $hasAccess = in_array($role, ['viewer', 'commenter', 'editor'], true)
                    || ($p->can_view ?? false)
                    || ($p->can_edit ?? false)
                    || ($p->can_manage ?? false);
                if (! $hasAccess) {
                    continue;
                }
                if ($p->grantee_type === 'user') {
                    $u = $usersMap->get((int) $p->grantee_id);
                    if ($u) {
                        $addAvatar('user:' . $u->id, 'user', (string) $u->name, $u->profile_photo_path ?? null);
                    }
                } elseif ($p->grantee_type === 'department') {
                    $d = $deptsMap->get((int) $p->grantee_id);
                    if ($d) {
                        $addAvatar('dept:' . $d->id, 'department', (string) $d->name . ' Dept');
                    }
                } elseif ($p->grantee_type === 'role') {
                    $r = $rolesMap->get((int) $p->grantee_id);
                    if ($r) {
                        $addAvatar('role:' . $r->id, 'role', (string) $r->name . ' Role');
                    }
                }
            }
        }

        // 3. General access scope badge
        $generalAccess = (string) ($item->general_access ?? '');
        if ($generalAccess === '') {
            $visibility = (string) ($item->visibility ?? '');
            $generalAccess = $visibility === 'company' ? 'organization' : $visibility;
        }
        if ($generalAccess === 'anyone_with_link') {
            $addAvatar('link:public', 'company', 'Anyone with the link');
        } elseif ($generalAccess === 'organization') {
            $addAvatar('company:all', 'company', 'Your Organization (All Staff)');
        } elseif ($generalAccess === 'department' && ! empty($item->department?->name)) {
            $addAvatar('dept:' . $item->department->id, 'department', (string) $item->department->name . ' Dept');
        }

        return $avatars;
    }

    protected static function makeInitials(string $name): string
    {
        $clean = trim(preg_replace('/\s*\([^)]*\)\s*/', '', $name) ?? $name);
        $parts = preg_split('/\s+/u', $clean, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        if ($parts === []) {
            return '?';
        }
        if (count($parts) === 1) {
            return mb_strtoupper(mb_substr($parts[0], 0, 2, 'UTF-8'), 'UTF-8');
        }
        return mb_strtoupper(
            mb_substr($parts[0], 0, 1, 'UTF-8') . mb_substr($parts[count($parts) - 1], 0, 1, 'UTF-8'),
            'UTF-8'
        );
    }
}
