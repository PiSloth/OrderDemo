<?php

namespace App\DocumentIntelligence\WordDocs;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentPermission;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class WordDocumentPermissionService
{
    public function __construct(
        protected DocumentPermissionService $documentPermissionService,
        protected DrivePermissionResolver $resolver,
    ) {}

    public function canCreate(User $user): bool
    {
        return $this->documentPermissionService->canUpload($user);
    }

    public function canView(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_view'];
    }

    public function canComment(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_comment'];
    }

    public function canEdit(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_edit'];
    }

    public function canManage(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_manage'];
    }

    public function canDownload(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_download'];
    }

    public function canExport(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_export'];
    }

    public function canPrint(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_print'];
    }

    public function canCopy(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_copy'];
    }

    public function canDuplicate(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_duplicate'];
    }

    public function canReview(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_review'];
    }

    public function canFillForms(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_fill_forms'];
    }

    public function canModifyFilter(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_modify_filter'];
    }

    public function canChat(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_chat'];
    }

    public function canSummarize(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_summarize'];
    }

    public function canDelete(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_delete'];
    }

    public function canShare(User $user, CompanyWordDocument $doc): bool
    {
        return $this->resolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD)['can_share'];
    }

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
            $this->scopeViewable($query, $user);

            return $query
                ->where('company_word_documents.owner_id', '!=', $userId)
                ->where(function (Builder $c) use ($userId) {
                    $c->whereNull('company_word_documents.created_by')
                        ->orWhere('company_word_documents.created_by', '!=', $userId);
                })
                ->where(function (Builder $shared) use ($userId, $departmentId, $roleIds, $sharedFolderIds) {
                    $shared->whereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                        $sub->select(DB::raw(1))
                            ->from('company_word_document_permissions as cwdp')
                            ->whereColumn('cwdp.word_document_id', 'company_word_documents.id')
                            ->where(function ($exp) {
                                $exp->whereNull('cwdp.expires_at')->orWhere('cwdp.expires_at', '>', now());
                            })
                            ->where(function ($flags) {
                                $flags->where('cwdp.can_view', true)
                                    ->orWhere('cwdp.can_edit', true)
                                    ->orWhere('cwdp.can_manage', true)
                                    ->orWhereIn('cwdp.role', ['viewer', 'commenter', 'editor']);
                            })
                            ->where(function ($g) use ($userId, $departmentId, $roleIds) {
                                $g->where(function ($u) use ($userId) {
                                    $u->where('cwdp.grantee_type', 'user')->where('cwdp.grantee_id', $userId);
                                });
                                if ($departmentId !== null) {
                                    $g->orWhere(function ($d) use ($departmentId) {
                                        $d->where('cwdp.grantee_type', 'department')->where('cwdp.grantee_id', $departmentId);
                                    });
                                }
                                if ($roleIds !== []) {
                                    $g->orWhere(function ($r) use ($roleIds) {
                                        $r->where('cwdp.grantee_type', 'role')->whereIn('cwdp.grantee_id', $roleIds);
                                    });
                                }
                            });
                    });

                    if ($sharedFolderIds !== []) {
                        $shared->orWhereIn('company_word_documents.folder_id', $sharedFolderIds);
                    }
                });
        }

        if ($scope === 'my_department') {
            if ($departmentId === null) {
                return $query->whereRaw('1 = 0');
            }

            $this->scopeViewable($query, $user);

            if ($folderId !== null) {
                if (! in_array($folderId, $this->resolver->accessibleFolderIds($user), true)) {
                    return $query->whereRaw('1 = 0');
                }
                return $query->where('company_word_documents.folder_id', $folderId);
            }

            return $query->where('company_word_documents.department_id', $departmentId);
        }

        if ($scope === 'drive') {
            if ($this->documentPermissionService->isGlobalManager($user)) {
                return $query;
            }

            if ($folderId !== null) {
                return $this->scopeViewable($query, $user);
            }

            $partition = $this->resolver->partitionRemovalsForUser($user, DrivePermissionResolver::TYPE_WORD);

            $query->where(function (Builder $q) use ($userId, $departmentId) {
                $q->where('company_word_documents.owner_id', $userId)
                    ->orWhere('company_word_documents.created_by', $userId)
                    ->orWhere('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_COMPANY)
                    ->orWhere('company_word_documents.general_access', CompanyWordDocument::GENERAL_ACCESS_ORGANIZATION);

                if ($departmentId !== null) {
                    $q->orWhere(function (Builder $d) use ($departmentId) {
                        $d->where(function (Builder $dv) {
                            $dv->where('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_DEPARTMENT)
                                ->orWhere('company_word_documents.general_access', CompanyWordDocument::GENERAL_ACCESS_DEPARTMENT);
                        })->where('company_word_documents.department_id', $departmentId);
                    });
                }
            });

            if ($partition['blocked_ids'] !== []) {
                $query->whereNotIn('company_word_documents.id', $partition['blocked_ids']);
            }

            return $query;
        }

        return $this->scopeViewable($query, $user);
    }

    public function scopeViewable(Builder $query, User $user): Builder
    {
        if ((bool) ($user->suspended ?? false)) {
            return $query->whereRaw('1 = 0');
        }

        if ($this->documentPermissionService->isGlobalManager($user)) {
            return $query;
        }

        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $roleIds = $this->userRoleIds($user);
        $viewFolderIds = $this->resolver->accessibleFolderIds($user, DrivePermissionResolver::ROLE_VIEWER);
        $partition = $this->resolver->partitionRemovalsForUser($user, DrivePermissionResolver::TYPE_WORD);

        $query->where(function (Builder $wrapper) use ($userId, $departmentId, $roleIds, $viewFolderIds, $partition) {
            $wrapper->where(function (Builder $q) use ($userId, $departmentId, $roleIds, $viewFolderIds) {
                $q->where('company_word_documents.owner_id', $userId)
                    ->orWhere('company_word_documents.created_by', $userId)
                    ->orWhere('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_COMPANY)
                    ->orWhere('company_word_documents.general_access', CompanyWordDocument::GENERAL_ACCESS_ORGANIZATION)
                    ->orWhere('company_word_documents.general_access', CompanyWordDocument::GENERAL_ACCESS_ANYONE_WITH_LINK);

                if ($departmentId !== null) {
                    $q->orWhere(function (Builder $d) use ($departmentId) {
                        $d->where(function (Builder $dv) {
                            $dv->where('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_DEPARTMENT)
                                ->orWhere('company_word_documents.general_access', CompanyWordDocument::GENERAL_ACCESS_DEPARTMENT);
                        })->where('company_word_documents.department_id', $departmentId);
                    });
                }

                $q->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                    $sub->select(DB::raw(1))
                        ->from('company_word_document_permissions as cwdp')
                        ->whereColumn('cwdp.word_document_id', 'company_word_documents.id')
                        ->where(function ($exp) {
                            $exp->whereNull('cwdp.expires_at')->orWhere('cwdp.expires_at', '>', now());
                        })
                        ->where(function ($flags) {
                            $flags->where('cwdp.can_view', true)
                                ->orWhere('cwdp.can_edit', true)
                                ->orWhere('cwdp.can_manage', true)
                                ->orWhereIn('cwdp.role', ['viewer', 'commenter', 'editor']);
                        })
                        ->where(function ($g) use ($userId, $departmentId, $roleIds) {
                            $g->where(function ($u) use ($userId) {
                                $u->where('cwdp.grantee_type', 'user')->where('cwdp.grantee_id', $userId);
                            });
                            if ($departmentId !== null) {
                                $g->orWhere(function ($d) use ($departmentId) {
                                    $d->where('cwdp.grantee_type', 'department')->where('cwdp.grantee_id', $departmentId);
                                });
                            }
                            if ($roleIds !== []) {
                                $g->orWhere(function ($r) use ($roleIds) {
                                    $r->where('cwdp.grantee_type', 'role')->whereIn('cwdp.grantee_id', $roleIds);
                                });
                            }
                        });
                });

                if ($viewFolderIds !== []) {
                    $q->orWhere(function (Builder $f) use ($viewFolderIds) {
                        $f->whereIn('company_word_documents.folder_id', $viewFolderIds)
                            ->where('company_word_documents.limited_access', false);
                    });
                }
            });

            if ($partition['allowed_ids'] !== []) {
                $wrapper->orWhereIn('company_word_documents.id', $partition['allowed_ids']);
            }
        });

        if ($partition['blocked_ids'] !== []) {
            $query->whereNotIn('company_word_documents.id', $partition['blocked_ids']);
        }

        return $query;
    }

    /**
     * @param  array<int, array<string, mixed>>  $grants
     */
    public function syncPermissions(CompanyWordDocument $doc, array $grants, User $actor, ?array $accessRemovals = null): void
    {
        DB::transaction(function () use ($doc, $grants, $actor, $accessRemovals): void {
            CompanyWordDocumentPermission::where('word_document_id', $doc->id)->delete();

            $seen = [];
            foreach ($grants as $grant) {
                $type = (string) ($grant['grantee_type'] ?? '');
                if (! in_array($type, ['user', 'department', 'role'], true)) {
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
                    $canEdit = $role === DrivePermissionResolver::ROLE_EDITOR;
                    $canManage = $canEdit;
                    $canDownload = array_key_exists('can_download', $actionPerms)
                        ? (bool) $actionPerms['can_download']
                        : (array_key_exists('can_download', $grant) ? (bool) $grant['can_download'] : $canEdit);
                } else {
                    $canView = (bool) ($grant['can_view'] ?? true);
                    $canEdit = (bool) ($grant['can_edit'] ?? false);
                    $canDownload = array_key_exists('can_download', $actionPerms)
                        ? (bool) $actionPerms['can_download']
                        : (bool) ($grant['can_download'] ?? false);
                    $canManage = (bool) ($grant['can_manage'] ?? false);
                }

                CompanyWordDocumentPermission::create([
                    'word_document_id' => $doc->id,
                    'grantee_type' => $type,
                    'grantee_id' => $granteeId,
                    'role' => $role,
                    'action_permissions' => $actionPerms !== [] ? $actionPerms : null,
                    'expires_at' => DrivePolicyService::parseExpiresAt($grant['expires_at'] ?? null),
                    'can_view' => $canView,
                    'can_edit' => $canEdit,
                    'can_download' => $canDownload,
                    'can_manage' => $canManage,
                    'granted_by' => $actor->id,
                ]);
            }

            if ($accessRemovals !== null) {
                $this->resolver->syncAccessRemovals(
                    DrivePermissionResolver::TYPE_WORD,
                    (int) $doc->id,
                    $accessRemovals,
                    $actor
                );
            }
        });

        $this->resolver->flushCache();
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
}
