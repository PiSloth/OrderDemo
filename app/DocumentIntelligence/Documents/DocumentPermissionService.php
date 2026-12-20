<?php

namespace App\DocumentIntelligence\Documents;

use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class DocumentPermissionService
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
    ) {}

    public function isGlobalManager(User $user): bool
    {
        return $this->resolver->isGlobalManager($user);
    }

    public function canUpload(User $user): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->isGlobalManager($user)
            || $this->safeCan($user, 'di.documents.upload')
            || $this->safeCan($user, 'document.create');
    }

    public function canDelete(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_delete'];
    }

    public function canShare(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_share'];
    }

    public function canAccessBin(User $user): bool
    {
        return $this->isGlobalManager($user);
    }

    /**
     * Scope documents for Drive sections: 'drive', 'my_department', 'shared', or 'all'.
     */
    public function scopeByDriveSection(Builder $query, User $user, string $scope, ?int $folderId = null): Builder
    {
        if ((bool) ($user->suspended ?? false)) {
            return $query->whereRaw('1 = 0');
        }

        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $roleIds = $this->userRoleIds($user);

        if ($scope === 'shared') {
            $sharedFolderIds = $this->resolver->sharedFolderIds($user);
            $this->scopeViewable($query, $user, false);

            return $query
                ->where(function (Builder $notOwn) use ($userId) {
                    $notOwn->where(function (Builder $o) use ($userId) {
                        $o->whereNull('company_documents.owner_id')
                            ->orWhere('company_documents.owner_id', '!=', $userId);
                    })->where(function (Builder $c) use ($userId) {
                        $c->whereNull('company_documents.created_by')
                            ->orWhere('company_documents.created_by', '!=', $userId);
                    });
                })
                ->where(function (Builder $shared) use ($userId, $departmentId, $roleIds, $sharedFolderIds) {
                    $shared->whereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                        $sub->select(DB::raw(1))
                            ->from('company_document_permissions as cdp')
                            ->whereColumn('cdp.company_document_id', 'company_documents.id')
                            ->where(function ($flags) {
                                $flags->where('cdp.can_view', true)
                                    ->orWhere('cdp.can_manage', true)
                                    ->orWhereIn('cdp.role', ['viewer', 'commenter', 'editor']);
                            })
                            ->where(function ($g) use ($userId, $departmentId, $roleIds) {
                                $g->where(function ($u) use ($userId) {
                                    $u->where('cdp.grantee_type', 'user')->where('cdp.grantee_id', $userId);
                                });
                                if ($departmentId !== null) {
                                    $g->orWhere(function ($d) use ($departmentId) {
                                        $d->where('cdp.grantee_type', 'department')->where('cdp.grantee_id', $departmentId);
                                    });
                                }
                                if ($roleIds !== []) {
                                    $g->orWhere(function ($r) use ($roleIds) {
                                        $r->where('cdp.grantee_type', 'role')->whereIn('cdp.grantee_id', $roleIds);
                                    });
                                }
                            });
                    });

                    if ($sharedFolderIds !== []) {
                        $shared->orWhereIn('company_documents.folder_id', $sharedFolderIds);
                    }
                });
        }

        if ($scope === 'my_department') {
            if ($departmentId === null) {
                return $query->whereRaw('1 = 0');
            }

            $this->scopeViewable($query, $user, false);

            if ($folderId !== null) {
                $myDeptFolderIds = $this->resolver->myDepartmentFolderIds($user);
                if (! in_array($folderId, $myDeptFolderIds, true) && ! in_array($folderId, $this->resolver->accessibleFolderIds($user), true)) {
                    return $query->whereRaw('1 = 0');
                }
                return $query->where('company_documents.folder_id', $folderId);
            }

            return $query->where('company_documents.department_id', $departmentId);
        }

        if ($scope === 'drive') {
            if ($this->isGlobalManager($user)) {
                return $query;
            }

            // Inside an accessible folder, show all viewable files (including inherited ones)
            if ($folderId !== null) {
                return $this->scopeViewable($query, $user, false);
            }

            $partition = $this->resolver->partitionRemovalsForUser($user, DrivePermissionResolver::TYPE_DOCUMENT);

            $query->where(function (Builder $q) use ($userId, $departmentId) {
                $q->where('company_documents.owner_id', $userId)
                    ->orWhere('company_documents.created_by', $userId)
                    ->orWhere(function (Builder $pub) use ($departmentId) {
                        $pub->whereIn('company_documents.status', [
                            CompanyDocument::STATUS_APPROVED,
                            CompanyDocument::STATUS_REVIEW,
                        ])->where(function (Builder $vis) use ($departmentId) {
                            $vis->where('company_documents.visibility', CompanyDocument::VISIBILITY_COMPANY)
                                ->orWhere('company_documents.general_access', CompanyDocument::GENERAL_ACCESS_ORGANIZATION);
                            if ($departmentId !== null) {
                                $vis->orWhere(function (Builder $d) use ($departmentId) {
                                    $d->where(function (Builder $dv) {
                                        $dv->where('company_documents.visibility', CompanyDocument::VISIBILITY_DEPARTMENT)
                                            ->orWhere('company_documents.general_access', CompanyDocument::GENERAL_ACCESS_DEPARTMENT);
                                    })->where('company_documents.department_id', $departmentId);
                                });
                            }
                        });
                    });
            });

            if ($partition['blocked_ids'] !== []) {
                $query->whereNotIn('company_documents.id', $partition['blocked_ids']);
            }

            return $query;
        }

        return $this->scopeViewable($query, $user, false);
    }

    public function canView(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_view'];
    }

    public function canComment(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_comment'];
    }

    public function canEdit(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_edit'];
    }

    public function canDownload(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_download'];
    }

    public function canSummarize(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_summarize'];
    }

    public function canExport(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_export'];
    }

    public function canPrint(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_print'];
    }

    public function canCopy(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_copy'];
    }

    public function canDuplicate(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_duplicate'];
    }

    public function canReview(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_review'];
    }

    public function canFillForms(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_fill_forms'];
    }

    public function canModifyFilter(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_modify_filter'];
    }

    public function canChat(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_chat'];
    }

    public function canManage(User $user, CompanyDocument $document): bool
    {
        return $this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_manage'];
    }

    public function canLock(User $user, CompanyDocument $document): bool
    {
        return (bool) ($this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['can_lock'] ?? false);
    }

    public function isLocked(User $user, CompanyDocument $document): bool
    {
        return (bool) ($this->resolver->resolveForUser($user, $document, DrivePermissionResolver::TYPE_DOCUMENT)['is_locked'] ?? false);
    }

    /**
     * Mandatory pre-retrieval SQL scope: restricts query to ONLY documents $user is authorized to view.
     */
    public function scopeViewable(Builder $query, User $user, bool $approvedOnlyForRag = false): Builder
    {
        if ((bool) ($user->suspended ?? false)) {
            return $query->whereRaw('1 = 0');
        }

        if ($approvedOnlyForRag) {
            $query->where('company_documents.status', CompanyDocument::STATUS_APPROVED)
                ->where('company_documents.ai_enabled', true);
        }

        if ($this->isGlobalManager($user)) {
            return $query;
        }

        $roleIds = $this->userRoleIds($user);
        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $viewFolderIds = $this->resolver->accessibleFolderIds($user, DrivePermissionResolver::ROLE_VIEWER);
        $editorFolderIds = $this->resolver->accessibleFolderIds($user, DrivePermissionResolver::ROLE_EDITOR);
        $partition = $this->resolver->partitionRemovalsForUser($user, DrivePermissionResolver::TYPE_DOCUMENT);

        $query->where(function (Builder $wrapper) use ($userId, $departmentId, $roleIds, $approvedOnlyForRag, $viewFolderIds, $editorFolderIds, $partition) {
            $wrapper->where(function (Builder $outer) use ($userId, $departmentId, $roleIds, $approvedOnlyForRag, $viewFolderIds, $editorFolderIds) {
                $outer->where('company_documents.owner_id', $userId)
                    ->orWhere('company_documents.created_by', $userId);

                // Explicit editor/manage grant
                $outer->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                    $this->applyGrantSubquery($sub, $userId, $departmentId, $roleIds, 'can_manage');
                });

                // Inherited editor folder access (allows draft/archived/superseded)
                if ($editorFolderIds !== []) {
                    $outer->orWhere(function (Builder $f) use ($editorFolderIds) {
                        $f->whereIn('company_documents.folder_id', $editorFolderIds)
                            ->where('company_documents.limited_access', false);
                    });
                }

                // Approved/Review visibility rules
                $outer->orWhere(function (Builder $visible) use ($userId, $departmentId, $roleIds, $approvedOnlyForRag, $viewFolderIds) {
                    if (! $approvedOnlyForRag) {
                        $visible->whereIn('company_documents.status', [
                            CompanyDocument::STATUS_APPROVED,
                            CompanyDocument::STATUS_REVIEW,
                        ]);
                    }

                    $visible->where(function (Builder $vis) use ($userId, $departmentId, $roleIds, $viewFolderIds) {
                        $vis->where('company_documents.visibility', CompanyDocument::VISIBILITY_COMPANY)
                            ->orWhere('company_documents.general_access', CompanyDocument::GENERAL_ACCESS_ORGANIZATION)
                            ->orWhere('company_documents.general_access', CompanyDocument::GENERAL_ACCESS_ANYONE_WITH_LINK);

                        if ($departmentId !== null) {
                            $vis->orWhere(function (Builder $dept) use ($departmentId) {
                                $dept->where(function (Builder $dv) {
                                    $dv->where('company_documents.visibility', CompanyDocument::VISIBILITY_DEPARTMENT)
                                        ->orWhere('company_documents.general_access', CompanyDocument::GENERAL_ACCESS_DEPARTMENT);
                                })->where('company_documents.department_id', $departmentId);
                            });
                        }

                        $vis->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                            $this->applyGrantSubquery($sub, $userId, $departmentId, $roleIds, 'can_view');
                        });

                        if ($viewFolderIds !== []) {
                            $vis->orWhere(function (Builder $f) use ($viewFolderIds) {
                                $f->whereIn('company_documents.folder_id', $viewFolderIds)
                                    ->where('company_documents.limited_access', false);
                            });
                        }
                    });
                });
            });

            if ($partition['allowed_ids'] !== []) {
                $wrapper->orWhereIn('company_documents.id', $partition['allowed_ids']);
            }
        });

        if ($partition['blocked_ids'] !== []) {
            $query->whereNotIn('company_documents.id', $partition['blocked_ids']);
        }

        return $query;
    }

    /**
     * Replace all explicit permissions on a document atomically.
     *
     * @param  array<int, array{grantee_type: string, grantee_id: int, role?: string, can_view?: bool, can_download?: bool, can_summarize?: bool, can_manage?: bool}>  $grants
     */
    public function syncPermissions(CompanyDocument $document, array $grants, User $actor, ?array $accessRemovals = null): void
    {
        DB::transaction(function () use ($document, $grants, $actor, $accessRemovals): void {
            CompanyDocumentPermission::query()
                ->where('company_document_id', $document->id)
                ->delete();

            $seen = [];
            foreach ($grants as $grant) {
                $type = (string) ($grant['grantee_type'] ?? '');
                if (! in_array($type, [
                    CompanyDocumentPermission::GRANTEE_USER,
                    CompanyDocumentPermission::GRANTEE_DEPARTMENT,
                    CompanyDocumentPermission::GRANTEE_ROLE,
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

                $hasExplicitRole = ! empty($grant['role']);
                $role = $this->resolver->normalizeRoleFromGrant($grant);
                $actionPerms = DrivePermissionResolver::sanitizeActionPermissions(
                    is_array($grant['action_permissions'] ?? null) ? $grant['action_permissions'] : null
                );

                if ($hasExplicitRole) {
                    $canView = true;
                    $canManage = $role === DrivePermissionResolver::ROLE_EDITOR;
                    $canDownload = array_key_exists('can_download', $actionPerms)
                        ? (bool) $actionPerms['can_download']
                        : (array_key_exists('can_download', $grant) ? (bool) $grant['can_download'] : $canManage);
                    $canSummarize = array_key_exists('can_summarize', $actionPerms)
                        ? (bool) $actionPerms['can_summarize']
                        : (array_key_exists('can_summarize', $grant) ? (bool) $grant['can_summarize'] : true);
                } else {
                    $canView = (bool) ($grant['can_view'] ?? true);
                    $canDownload = array_key_exists('can_download', $actionPerms)
                        ? (bool) $actionPerms['can_download']
                        : (bool) ($grant['can_download'] ?? false);
                    $canSummarize = array_key_exists('can_summarize', $actionPerms)
                        ? (bool) $actionPerms['can_summarize']
                        : (bool) ($grant['can_summarize'] ?? true);
                    $canManage = (bool) ($grant['can_manage'] ?? false);
                }

                CompanyDocumentPermission::create([
                    'company_document_id' => $document->id,
                    'grantee_type' => $type,
                    'grantee_id' => $granteeId,
                    'role' => $role,
                    'action_permissions' => $actionPerms !== [] ? $actionPerms : null,
                    'expires_at' => DrivePolicyService::parseExpiresAt($grant['expires_at'] ?? null),
                    'can_view' => $canView,
                    'can_download' => $canDownload,
                    'can_summarize' => $canSummarize,
                    'can_manage' => $canManage,
                    'granted_by' => $actor->id,
                ]);
            }

            if ($accessRemovals !== null) {
                $this->resolver->syncAccessRemovals(
                    DrivePermissionResolver::TYPE_DOCUMENT,
                    (int) $document->id,
                    $accessRemovals,
                    $actor
                );
            }
        });

        $this->resolver->flushCache();
    }

    /**
     * @param  array<int, int>  $roleIds
     */
    protected function applyGrantSubquery($sub, int $userId, ?int $departmentId, array $roleIds, string $column): void
    {
        $sub->select(DB::raw(1))
            ->from('company_document_permissions as cdp')
            ->whereColumn('cdp.company_document_id', 'company_documents.id')
            ->where(function ($exp) {
                $exp->whereNull('cdp.expires_at')->orWhere('cdp.expires_at', '>', now());
            })
            ->where(function ($q) use ($column) {
                if ($column === 'can_manage') {
                    $q->where('cdp.can_manage', true)->orWhere('cdp.role', 'editor');
                } else {
                    $q->where("cdp.{$column}", true)
                        ->orWhereIn('cdp.role', ['viewer', 'commenter', 'editor']);
                }
            })
            ->where(function ($q) use ($userId, $departmentId, $roleIds) {
                $q->where(function ($u) use ($userId) {
                    $u->where('cdp.grantee_type', CompanyDocumentPermission::GRANTEE_USER)
                        ->where('cdp.grantee_id', $userId);
                });

                if ($departmentId !== null) {
                    $q->orWhere(function ($d) use ($departmentId) {
                        $d->where('cdp.grantee_type', CompanyDocumentPermission::GRANTEE_DEPARTMENT)
                            ->where('cdp.grantee_id', $departmentId);
                    });
                }

                if ($roleIds !== []) {
                    $q->orWhere(function ($r) use ($roleIds) {
                        $r->where('cdp.grantee_type', CompanyDocumentPermission::GRANTEE_ROLE)
                            ->whereIn('cdp.grantee_id', $roleIds);
                    });
                }
            });
    }

    /**
     * @return array<int, int>
     */
    protected function userRoleIds(User $user): array
    {
        try {
            return $user->roles()->pluck('id')->map(static fn ($id) => (int) $id)->all();
        } catch (\Throwable) {
            return [];
        }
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
