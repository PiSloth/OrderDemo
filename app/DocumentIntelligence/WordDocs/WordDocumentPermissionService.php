<?php

namespace App\DocumentIntelligence\WordDocs;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentPermission;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class WordDocumentPermissionService
{
    public function __construct(
        protected DocumentPermissionService $documentPermissionService,
    ) {}

    public function canCreate(User $user): bool
    {
        return $this->documentPermissionService->canUpload($user);
    }

    public function canView(User $user, CompanyWordDocument $doc): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->documentPermissionService->isGlobalManager($user) || $this->isOwner($user, $doc)) {
            return true;
        }

        if ($doc->visibility === CompanyWordDocument::VISIBILITY_COMPANY) {
            return true;
        }

        if (
            $doc->visibility === CompanyWordDocument::VISIBILITY_DEPARTMENT
            && $doc->department_id !== null
            && (int) $user->department_id === (int) $doc->department_id
        ) {
            return true;
        }

        return $this->hasGrant($user, $doc, 'can_view')
            || $this->hasGrant($user, $doc, 'can_edit')
            || $this->hasGrant($user, $doc, 'can_manage');
    }

    public function canEdit(User $user, CompanyWordDocument $doc): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->documentPermissionService->isGlobalManager($user) || $this->isOwner($user, $doc)) {
            return true;
        }

        if ($this->hasGrant($user, $doc, 'can_edit') || $this->hasGrant($user, $doc, 'can_manage')) {
            return true;
        }

        if ($this->matchingGrantsQuery($user, $doc)->exists()) {
            return false;
        }

        return $doc->visibility === CompanyWordDocument::VISIBILITY_DEPARTMENT
            && $doc->department_id !== null
            && (int) $user->department_id === (int) $doc->department_id;
    }

    public function canManage(User $user, CompanyWordDocument $doc): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->documentPermissionService->isGlobalManager($user)
            || $this->isOwner($user, $doc)
            || $this->hasGrant($user, $doc, 'can_manage');
    }

    public function canDownload(User $user, CompanyWordDocument $doc): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->documentPermissionService->isGlobalManager($user) || $this->isOwner($user, $doc)) {
            return true;
        }

        return $this->hasGrant($user, $doc, 'can_download')
            || $this->hasGrant($user, $doc, 'can_manage');
    }

    public function canDelete(User $user, CompanyWordDocument $doc): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->documentPermissionService->isGlobalManager($user)
            || $this->isOwner($user, $doc);
    }

    public function canShare(User $user, CompanyWordDocument $doc): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->isOwner($user, $doc) || $user->hasRole('super_admin');
    }

    public function scopeByDriveSection(Builder $query, User $user, string $scope): Builder
    {
        if ((bool) ($user->suspended ?? false)) {
            return $query->whereRaw('1 = 0');
        }

        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $roleIds = $this->userRoleIds($user);

        if ($scope === 'shared') {
            return $query
                ->where('company_word_documents.owner_id', '!=', $userId)
                ->where(function (Builder $c) use ($userId) {
                    $c->whereNull('company_word_documents.created_by')
                        ->orWhere('company_word_documents.created_by', '!=', $userId);
                })
                ->whereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                    $sub->select(DB::raw(1))
                        ->from('company_word_document_permissions as cwdp')
                        ->whereColumn('cwdp.word_document_id', 'company_word_documents.id')
                        ->where(function ($flags) {
                            $flags->where('cwdp.can_view', true)
                                ->orWhere('cwdp.can_edit', true)
                                ->orWhere('cwdp.can_manage', true);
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
        }

        if ($scope === 'drive') {
            if ($this->documentPermissionService->isGlobalManager($user)) {
                return $query;
            }

            return $query->where(function (Builder $q) use ($userId, $departmentId) {
                $q->where('company_word_documents.owner_id', $userId)
                    ->orWhere('company_word_documents.created_by', $userId)
                    ->orWhere('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_COMPANY);

                if ($departmentId !== null) {
                    $q->orWhere(function (Builder $d) use ($departmentId) {
                        $d->where('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_DEPARTMENT)
                            ->where('company_word_documents.department_id', $departmentId);
                    });
                }
            });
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

        return $query->where(function (Builder $q) use ($userId, $departmentId, $roleIds) {
            $q->where('company_word_documents.owner_id', $userId)
                ->orWhere('company_word_documents.created_by', $userId)
                ->orWhere('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_COMPANY);

            if ($departmentId !== null) {
                $q->orWhere(function (Builder $d) use ($departmentId) {
                    $d->where('company_word_documents.visibility', CompanyWordDocument::VISIBILITY_DEPARTMENT)
                        ->where('company_word_documents.department_id', $departmentId);
                });
            }

            $q->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                $sub->select(DB::raw(1))
                    ->from('company_word_document_permissions as cwdp')
                    ->whereColumn('cwdp.word_document_id', 'company_word_documents.id')
                    ->where(function ($flags) {
                        $flags->where('cwdp.can_view', true)
                            ->orWhere('cwdp.can_edit', true)
                            ->orWhere('cwdp.can_manage', true);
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
        });
    }

    /**
     * @param  array<int, array<string, mixed>>  $grants
     */
    public function syncPermissions(CompanyWordDocument $doc, array $grants, User $actor): void
    {
        DB::transaction(function () use ($doc, $grants, $actor): void {
            CompanyWordDocumentPermission::where('word_document_id', $doc->id)->delete();

            foreach ($grants as $grant) {
                $type = (string) ($grant['grantee_type'] ?? '');
                if (! in_array($type, ['user', 'department', 'role'], true)) {
                    continue;
                }

                CompanyWordDocumentPermission::create([
                    'word_document_id' => $doc->id,
                    'grantee_type' => $type,
                    'grantee_id' => (int) $grant['grantee_id'],
                    'can_view' => (bool) ($grant['can_view'] ?? true),
                    'can_edit' => (bool) ($grant['can_edit'] ?? false),
                    'can_download' => (bool) ($grant['can_download'] ?? false),
                    'can_manage' => (bool) ($grant['can_manage'] ?? false),
                    'granted_by' => $actor->id,
                ]);
            }
        });
    }

    protected function isOwner(User $user, CompanyWordDocument $doc): bool
    {
        return (int) $doc->owner_id === (int) $user->id
            || (int) $doc->created_by === (int) $user->id;
    }

    protected function hasGrant(User $user, CompanyWordDocument $doc, string $column): bool
    {
        return $this->matchingGrantsQuery($user, $doc)->where($column, true)->exists();
    }

    protected function matchingGrantsQuery(User $user, CompanyWordDocument $doc): Builder
    {
        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $roleIds = $this->userRoleIds($user);

        return CompanyWordDocumentPermission::query()
            ->where('word_document_id', $doc->id)
            ->where(function (Builder $q) use ($userId, $departmentId, $roleIds) {
                $q->where(function (Builder $u) use ($userId) {
                    $u->where('grantee_type', 'user')->where('grantee_id', $userId);
                });
                if ($departmentId !== null) {
                    $q->orWhere(function (Builder $d) use ($departmentId) {
                        $d->where('grantee_type', 'department')->where('grantee_id', $departmentId);
                    });
                }
                if ($roleIds !== []) {
                    $q->orWhere(function (Builder $r) use ($roleIds) {
                        $r->where('grantee_type', 'role')->whereIn('grantee_id', $roleIds);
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
}
