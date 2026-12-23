<?php

namespace App\DocumentIntelligence\Documents;

use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\DocumentIntelligence\SharedAvatarBuilder;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDocumentFolderPermission;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

class DocumentFolderService
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected SharedAvatarBuilder $avatarBuilder,
        protected DrivePermissionResolver $resolver,
    ) {}

    /**
     * @return Collection<int, CompanyDocumentFolder>
     */
    public function listForUser(User $user, ?string $scope = null): Collection
    {
        $this->resolver->flushCache();
        $this->resolver->preloadFolderGraph();

        $folders = CompanyDocumentFolder::query()
            ->with(['department:id,name', 'creator:id,name,email,profile_photo_path', 'permissions'])
            ->withCount('documents')
            ->orderBy('name')
            ->get();

        $userDeptId = $user->department_id ? (int) $user->department_id : null;
        $sharedIds = $this->resolver->sharedFolderIds($user);
        $sharedIdSet = array_flip($sharedIds);

        $filtered = $folders->filter(function (CompanyDocumentFolder $folder) use ($user, $scope, $userDeptId, $sharedIdSet): bool {
            $access = $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER);
            if (! $access['can_view']) {
                return false;
            }

            if ($scope === 'drive') {
                return $this->resolver->effectiveGeneralAccess($folder) === DrivePermissionResolver::GENERAL_ORGANIZATION;
            }

            if ($scope === 'my_department') {
                return $userDeptId !== null && (int) ($folder->department_id ?? 0) === $userDeptId;
            }

            if ($scope === 'shared') {
                return isset($sharedIdSet[(int) $folder->id]);
            }

            return true;
        })->values();

        $lookups = $this->avatarBuilder->preloadLookups($filtered);

        foreach ($filtered as $folder) {
            $access = $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER);
            $this->attachMeta($folder, $user, $access, $lookups, isset($sharedIdSet[(int) $folder->id]));
        }

        return $filtered;
    }

    public function canView(User $user, CompanyDocumentFolder $folder): bool
    {
        return $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER)['can_view'];
    }

    public function canComment(User $user, CompanyDocumentFolder $folder): bool
    {
        return $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER)['can_comment'];
    }

    public function canEdit(User $user, CompanyDocumentFolder $folder): bool
    {
        return $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER)['can_edit'];
    }

    public function canRename(User $user, CompanyDocumentFolder $folder): bool
    {
        return $this->canEdit($user, $folder);
    }

    public function canShare(User $user, CompanyDocumentFolder $folder): bool
    {
        return $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER)['can_share'];
    }

    public function canDelete(User $user, CompanyDocumentFolder $folder): bool
    {
        return $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER)['can_delete'];
    }

    /**
     * Collect this folder's ID and all non-deleted descendant subfolder IDs.
     *
     * @return array<int, int>
     */
    public function collectSubtreeFolderIds(CompanyDocumentFolder $folder): array
    {
        $ids = [(int) $folder->id];
        $frontier = [(int) $folder->id];

        while ($frontier !== []) {
            $children = CompanyDocumentFolder::query()
                ->whereIn('parent_id', $frontier)
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->all();

            $next = array_values(array_diff($children, $ids));
            if ($next === []) {
                break;
            }
            $ids = array_merge($ids, $next);
            $frontier = $next;
        }

        return $ids;
    }

    /**
     * Returns true if this folder or any descendant subfolder contains any active file (document, sheet, or word doc).
     */
    public function hasAnyFiles(CompanyDocumentFolder $folder): bool
    {
        $folderIds = $this->collectSubtreeFolderIds($folder);

        if (CompanyDocument::query()->whereIn('folder_id', $folderIds)->exists()) {
            return true;
        }
        if (CompanyKnowledgeSheet::query()->whereIn('folder_id', $folderIds)->exists()) {
            return true;
        }
        if (CompanyWordDocument::query()->whereIn('folder_id', $folderIds)->exists()) {
            return true;
        }

        return false;
    }

    /**
     * Soft-delete this folder (and any empty descendant subfolders) if there are no files inside.
     */
    public function deleteIfEmpty(User $user, CompanyDocumentFolder $folder): void
    {
        if ($this->hasAnyFiles($folder)) {
            abort(422, 'Folder cannot be deleted because it still contains files. Move or delete all files first.');
        }

        $folderIds = $this->collectSubtreeFolderIds($folder);

        DB::transaction(function () use ($folderIds): void {
            // Delete deepest descendants first, then the target folder
            foreach (array_reverse($folderIds) as $fid) {
                $target = CompanyDocumentFolder::find($fid);
                if ($target) {
                    $target->delete();
                }
            }
        });

        $this->resolver->flushCache();
    }

    public function rename(User $user, CompanyDocumentFolder $folder, string $name): CompanyDocumentFolder
    {
        return $this->update($user, $folder, ['name' => $name]);
    }

    /** @param array<string, mixed> $data */
    public function update(User $user, CompanyDocumentFolder $folder, array $data): CompanyDocumentFolder
    {
        $changes = [];
        if (array_key_exists('name', $data)) {
            $changes['name'] = trim((string) $data['name']);
        }
        if (array_key_exists('description', $data)) {
            $changes['description'] = $data['description'] !== null ? trim((string) $data['description']) : null;
        }
        if (array_key_exists('general_access', $data)) {
            $ga = (string) $data['general_access'];
            $changes['general_access'] = $ga;
            $changes['visibility'] = CompanyDocumentFolder::generalAccessToVisibility($ga);
            if ($ga === CompanyDocumentFolder::GENERAL_ACCESS_DEPARTMENT) {
                $changes['department_id'] = $data['department_id'] ?? $folder->department_id ?? $user->department_id;
            } elseif (array_key_exists('department_id', $data)) {
                $changes['department_id'] = $data['department_id'];
            }
        } elseif (array_key_exists('visibility', $data)) {
            $vis = (string) $data['visibility'];
            $changes['visibility'] = $vis;
            $changes['general_access'] = CompanyDocumentFolder::visibilityToGeneralAccess($vis);
            if ($vis === CompanyDocumentFolder::VISIBILITY_DEPARTMENT) {
                $changes['department_id'] = $data['department_id'] ?? $folder->department_id ?? $user->department_id;
            } elseif (array_key_exists('department_id', $data)) {
                $changes['department_id'] = $data['department_id'];
            }
        } elseif (array_key_exists('department_id', $data)) {
            $changes['department_id'] = $data['department_id'];
        }

        if (array_key_exists('general_access_role', $data)) {
            $changes['general_access_role'] = DrivePermissionResolver::normalizeRole((string) $data['general_access_role']);
        }

        if (array_key_exists('limited_access', $data)) {
            $changes['limited_access'] = (bool) $data['limited_access'];
        }

        if (array_key_exists('security_controls', $data)) {
            $changes['security_controls'] = is_array($data['security_controls'])
                ? DrivePermissionResolver::sanitizeSecurityControls($data['security_controls'])
                : null;
        }

        if ($changes !== []) {
            $fresh = CompanyDocumentFolder::findOrFail($folder->id);
            $fresh->forceFill($changes)->save();
            $folder = $fresh;
            $this->resolver->flushCache();
        }

        return $this->hydrateFolderForUser($folder, $user);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function create(User $user, array $data): CompanyDocumentFolder
    {
        $generalAccess = isset($data['general_access'])
            ? (string) $data['general_access']
            : CompanyDocumentFolder::visibilityToGeneralAccess((string) ($data['visibility'] ?? CompanyDocumentFolder::VISIBILITY_DEPARTMENT));

        $generalAccessRole = isset($data['general_access_role'])
            ? DrivePermissionResolver::normalizeRole((string) $data['general_access_role'])
            : CompanyDocumentFolder::ROLE_VIEWER;

        $folder = CompanyDocumentFolder::create([
            'parent_id' => $data['parent_id'] ?? null,
            'department_id' => $data['department_id'] ?? $user->department_id,
            'name' => trim((string) $data['name']),
            'description' => isset($data['description']) ? trim((string) $data['description']) : null,
            'visibility' => CompanyDocumentFolder::generalAccessToVisibility($generalAccess),
            'general_access' => $generalAccess,
            'general_access_role' => $generalAccessRole,
            'limited_access' => (bool) ($data['limited_access'] ?? false),
            'security_controls' => isset($data['security_controls']) && is_array($data['security_controls'])
                ? DrivePermissionResolver::sanitizeSecurityControls($data['security_controls'])
                : null,
            'created_by' => $user->id,
        ]);

        $this->resolver->flushCache();

        return $this->hydrateFolderForUser($folder, $user);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function syncPermissions(CompanyDocumentFolder $folder, array $data, User $actor): CompanyDocumentFolder
    {
        DB::transaction(function () use ($folder, $data, $actor): void {
            $updates = [];
            if (array_key_exists('general_access', $data)) {
                $ga = (string) $data['general_access'];
                $updates['general_access'] = $ga;
                $updates['visibility'] = CompanyDocumentFolder::generalAccessToVisibility($ga);
            } elseif (array_key_exists('visibility', $data)) {
                $vis = (string) $data['visibility'];
                $updates['visibility'] = $vis;
                $updates['general_access'] = CompanyDocumentFolder::visibilityToGeneralAccess($vis);
            }
            if (array_key_exists('general_access_role', $data)) {
                $updates['general_access_role'] = DrivePermissionResolver::normalizeRole((string) $data['general_access_role']);
            }
            if (array_key_exists('department_id', $data)) {
                $updates['department_id'] = $data['department_id'];
            }
            if (array_key_exists('limited_access', $data)) {
                $updates['limited_access'] = (bool) $data['limited_access'];
            }
            if (array_key_exists('security_controls', $data)) {
                $updates['security_controls'] = is_array($data['security_controls'])
                    ? DrivePermissionResolver::sanitizeSecurityControls($data['security_controls'])
                    : null;
            }
            $effectiveGa = $updates['general_access'] ?? (string) ($folder->general_access ?: CompanyDocumentFolder::visibilityToGeneralAccess((string) $folder->visibility));
            $effectiveDeptId = array_key_exists('department_id', $updates) ? ($updates['department_id'] ? (int) $updates['department_id'] : null) : ($folder->department_id ? (int) $folder->department_id : null);
            $gov = app(DrivePolicyService::class)->extractGovernanceUpdates($data, $folder, $effectiveGa, $effectiveDeptId);
            if ($gov['errors'] !== []) {
                abort(422, implode(' ', $gov['errors']));
            }
            $updates = array_merge($updates, $gov['updates']);
            if ($updates !== []) {
                $fresh = CompanyDocumentFolder::findOrFail($folder->id);
                $fresh->forceFill($updates)->save();
            }

            if (array_key_exists('grants', $data) && is_array($data['grants'])) {
                CompanyDocumentFolderPermission::query()
                    ->where('folder_id', $folder->id)
                    ->delete();

                $seen = [];
                foreach ($data['grants'] as $grant) {
                    $type = (string) ($grant['grantee_type'] ?? '');
                    if (! in_array($type, [
                        CompanyDocumentFolderPermission::GRANTEE_USER,
                        CompanyDocumentFolderPermission::GRANTEE_DEPARTMENT,
                        CompanyDocumentFolderPermission::GRANTEE_ROLE,
                    ], true)) {
                        continue;
                    }
                    $granteeId = (int) ($grant['grantee_id'] ?? 0);
                    if ($granteeId <= 0) {
                        continue;
                    }
                    $key = "{$type}:{$granteeId}";
                    if (isset($seen[$key])) {
                        continue;
                    }
                    $seen[$key] = true;

                    $role = $this->resolver->normalizeRoleFromGrant($grant);
                    $actionPerms = DrivePermissionResolver::sanitizeActionPermissions(
                        is_array($grant['action_permissions'] ?? null) ? $grant['action_permissions'] : null
                    );
                    $canDownload = array_key_exists('can_download', $actionPerms)
                        ? (bool) $actionPerms['can_download']
                        : (array_key_exists('can_download', $grant) ? (bool) $grant['can_download'] : true);

                    CompanyDocumentFolderPermission::create([
                        'folder_id' => $folder->id,
                        'grantee_type' => $type,
                        'grantee_id' => $granteeId,
                        'role' => $role,
                        'action_permissions' => $actionPerms !== [] ? $actionPerms : null,
                        'expires_at' => DrivePolicyService::parseExpiresAt($grant['expires_at'] ?? null),
                        'can_download' => $canDownload,
                        'granted_by' => $actor->id,
                    ]);
                }
            }

            if (array_key_exists('access_removals', $data) && is_array($data['access_removals'])) {
                $this->resolver->syncAccessRemovals(
                    DrivePermissionResolver::TYPE_FOLDER,
                    (int) $folder->id,
                    $data['access_removals'],
                    $actor
                );
            }
        });

        $this->resolver->flushCache();

        return $this->hydrateFolderForUser($folder, $actor);
    }

    public function hydrateFolderForUser(CompanyDocumentFolder $folder, User $user): CompanyDocumentFolder
    {
        $folder->refresh();
        $folder->load(['department:id,name', 'creator:id,name,email,profile_photo_path', 'permissions'])
            ->loadCount('documents');

        $this->resolver->flushCache();
        $access = $this->resolver->resolveForUser($user, $folder, DrivePermissionResolver::TYPE_FOLDER);
        $lookups = $this->avatarBuilder->preloadLookups([$folder]);
        $isShared = ! $access['is_owner'] && $access['is_explicit_shared'];

        $this->attachMeta($folder, $user, $access, $lookups, $isShared);

        return $folder;
    }

    /**
     * @param  array<string, mixed>  $access
     * @param  array<string, mixed>  $lookups
     */
    protected function attachMeta(
        CompanyDocumentFolder $folder,
        User $user,
        array $access,
        array $lookups,
        bool $isSharedWithMe,
    ): void {
        $userDeptId = $user->department_id ? (int) $user->department_id : null;
        $folder->setAttribute('shared_avatars', $this->avatarBuilder->buildForItem($folder, $lookups));
        $folder->setAttribute('can_rename', (bool) $access['can_edit']);
        $folder->setAttribute('effective_role', $access['role']);
        $folder->setAttribute('is_my_department', $userDeptId !== null && (int) ($folder->department_id ?? 0) === $userDeptId);
        $folder->setAttribute('is_shared_with_me', $isSharedWithMe);
        $folder->setAttribute('share_url', $folder->share_token ? url("/drive/share/{$folder->share_token}") : null);
        $folder->setAttribute('effective_security_controls', $access['security_controls'] ?? DrivePermissionResolver::DEFAULT_SECURITY_CONTROLS);
        $folder->setAttribute('effective_sensitivity_label', $access['sensitivity_label'] ?? null);
        $folder->setAttribute('effective_watermark_enabled', (bool) ($access['watermark_enabled'] ?? false));
        $folder->setAttribute('effective_is_locked', (bool) ($access['is_locked'] ?? false));
        $folder->setAttribute('is_empty', ! $this->hasAnyFiles($folder));
        $folder->setAttribute('can', [
            'view' => (bool) $access['can_view'],
            'comment' => (bool) $access['can_comment'],
            'edit' => (bool) $access['can_edit'],
            'manage' => (bool) $access['can_manage'],
            'download' => (bool) $access['can_download'],
            'export' => (bool) ($access['can_export'] ?? $access['can_download']),
            'print' => (bool) ($access['can_print'] ?? true),
            'copy' => (bool) ($access['can_copy'] ?? true),
            'duplicate' => (bool) ($access['can_duplicate'] ?? true),
            'review' => (bool) ($access['can_review'] ?? $access['can_edit']),
            'fill_forms' => (bool) ($access['can_fill_forms'] ?? $access['can_edit']),
            'modify_filter' => (bool) ($access['can_modify_filter'] ?? true),
            'chat' => (bool) ($access['can_chat'] ?? true),
            'summarize' => (bool) ($access['can_summarize'] ?? true),
            'share' => (bool) $access['can_share'],
            'lock' => (bool) ($access['can_lock'] ?? false),
            'delete' => (bool) $access['can_delete'],
        ]);
    }
}
