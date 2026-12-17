<?php

namespace App\DocumentIntelligence\Documents;

use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class DocumentPermissionService
{
    public function isGlobalManager(User $user): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $user->hasRole('super_admin')
            || $this->safeCan($user, 'di.documents.manage');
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
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->isGlobalManager($user) || $this->isOwner($user, $document);
    }

    public function canShare(User $user, CompanyDocument $document): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->isOwner($user, $document) || $user->hasRole('super_admin');
    }

    public function canAccessBin(User $user): bool
    {
        return $this->isGlobalManager($user);
    }

    /**
     * Scope documents for "Company Drive" (own + department + company-wide) vs "Shared with me" (explicit grants from others).
     */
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
                ->where(function (Builder $notOwn) use ($userId) {
                    $notOwn->where(function (Builder $o) use ($userId) {
                        $o->whereNull('company_documents.owner_id')
                            ->orWhere('company_documents.owner_id', '!=', $userId);
                    })->where(function (Builder $c) use ($userId) {
                        $c->whereNull('company_documents.created_by')
                            ->orWhere('company_documents.created_by', '!=', $userId);
                    });
                })
                ->whereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                    $sub->select(DB::raw(1))
                        ->from('company_document_permissions as cdp')
                        ->whereColumn('cdp.company_document_id', 'company_documents.id')
                        ->where(function ($flags) {
                            $flags->where('cdp.can_view', true)
                                ->orWhere('cdp.can_manage', true);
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
        }

        if ($scope === 'drive') {
            if ($this->isGlobalManager($user)) {
                return $query;
            }

            return $query->where(function (Builder $q) use ($userId, $departmentId) {
                $q->where('company_documents.owner_id', $userId)
                    ->orWhere('company_documents.created_by', $userId)
                    ->orWhere(function (Builder $pub) use ($departmentId) {
                        $pub->whereIn('company_documents.status', [
                            CompanyDocument::STATUS_APPROVED,
                            CompanyDocument::STATUS_REVIEW,
                        ])->where(function (Builder $vis) use ($departmentId) {
                            $vis->where('company_documents.visibility', CompanyDocument::VISIBILITY_COMPANY);
                            if ($departmentId !== null) {
                                $vis->orWhere(function (Builder $d) use ($departmentId) {
                                    $d->where('company_documents.visibility', CompanyDocument::VISIBILITY_DEPARTMENT)
                                        ->where('company_documents.department_id', $departmentId);
                                });
                            }
                        });
                    });
            });
        }

        return $this->scopeViewable($query, $user, false);
    }

    public function canView(User $user, CompanyDocument $document): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->isGlobalManager($user) || $this->isOwner($user, $document)) {
            return true;
        }

        // Non-managers cannot view draft/archived/superseded documents unless granted explicit manage permission
        if (in_array($document->status, [
            CompanyDocument::STATUS_DRAFT,
            CompanyDocument::STATUS_ARCHIVED,
            CompanyDocument::STATUS_SUPERSEDED,
        ], true)) {
            return $this->hasGrant($user, $document, 'can_manage');
        }

        if ($document->visibility === CompanyDocument::VISIBILITY_COMPANY) {
            return true;
        }

        if (
            $document->visibility === CompanyDocument::VISIBILITY_DEPARTMENT
            && $document->department_id !== null
            && (int) $user->department_id === (int) $document->department_id
        ) {
            return true;
        }

        return $this->hasGrant($user, $document, 'can_view')
            || $this->hasGrant($user, $document, 'can_manage');
    }

    /**
     * Separate download permission: viewing does NOT automatically grant downloading
     * on restricted documents unless explicitly granted `can_download = true`.
     */
    public function canDownload(User $user, CompanyDocument $document): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->isGlobalManager($user) || $this->isOwner($user, $document)) {
            return true;
        }

        if (! $this->canView($user, $document)) {
            return false;
        }

        if ($this->hasGrant($user, $document, 'can_download') || $this->hasGrant($user, $document, 'can_manage')) {
            return true;
        }

        // If explicit permission rows exist for this user/dept/role without can_download, deny download.
        $hasAnyMatchingGrant = $this->matchingGrantsQuery($user, $document)->exists();
        if ($hasAnyMatchingGrant) {
            return false;
        }

        // Company-wide approved documents with no restrictive grant allow download only if visibility is company
        return $document->visibility === CompanyDocument::VISIBILITY_COMPANY
            && $document->status === CompanyDocument::STATUS_APPROVED;
    }

    public function canSummarize(User $user, CompanyDocument $document): bool
    {
        if (! $this->canView($user, $document)) {
            return false;
        }

        if ($this->isGlobalManager($user) || $this->isOwner($user, $document)) {
            return true;
        }

        if ($this->hasGrant($user, $document, 'can_summarize') || $this->hasGrant($user, $document, 'can_manage')) {
            return true;
        }

        $hasAnyMatchingGrant = $this->matchingGrantsQuery($user, $document)->exists();
        if ($hasAnyMatchingGrant) {
            return false;
        }

        return true;
    }

    public function canManage(User $user, CompanyDocument $document): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->isGlobalManager($user)
            || $this->isOwner($user, $document)
            || $this->hasGrant($user, $document, 'can_manage');
    }

    /**
     * Mandatory pre-retrieval SQL scope: restricts query to ONLY documents $user is authorized to view.
     * Used before listing, searching, or retrieving RAG chunks.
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

        return $query->where(function (Builder $outer) use ($userId, $departmentId, $roleIds, $approvedOnlyForRag) {
            // Owner always has access (for RAG, still respects approvedOnlyForRag outer filter)
            $outer->where('company_documents.owner_id', $userId)
                ->orWhere('company_documents.created_by', $userId);

            // Explicit manage grant
            $outer->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                $this->applyGrantSubquery($sub, $userId, $departmentId, $roleIds, 'can_manage');
            });

            // Approved/Review visibility rules
            $outer->orWhere(function (Builder $visible) use ($userId, $departmentId, $roleIds, $approvedOnlyForRag) {
                if (! $approvedOnlyForRag) {
                    $visible->whereIn('company_documents.status', [
                        CompanyDocument::STATUS_APPROVED,
                        CompanyDocument::STATUS_REVIEW,
                    ]);
                }

                $visible->where(function (Builder $vis) use ($userId, $departmentId, $roleIds) {
                    $vis->where('company_documents.visibility', CompanyDocument::VISIBILITY_COMPANY);

                    if ($departmentId !== null) {
                        $vis->orWhere(function (Builder $dept) use ($departmentId) {
                            $dept->where('company_documents.visibility', CompanyDocument::VISIBILITY_DEPARTMENT)
                                ->where('company_documents.department_id', $departmentId);
                        });
                    }

                    $vis->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                        $this->applyGrantSubquery($sub, $userId, $departmentId, $roleIds, 'can_view');
                    });
                });
            });
        });
    }

    /**
     * Replace all explicit permissions on a document atomically.
     *
     * @param  array<int, array{grantee_type: string, grantee_id: int, can_view?: bool, can_download?: bool, can_summarize?: bool, can_manage?: bool}>  $grants
     */
    public function syncPermissions(CompanyDocument $document, array $grants, User $actor): void
    {
        DB::transaction(function () use ($document, $grants, $actor): void {
            CompanyDocumentPermission::query()
                ->where('company_document_id', $document->id)
                ->delete();

            foreach ($grants as $grant) {
                $type = (string) ($grant['grantee_type'] ?? '');
                if (! in_array($type, [
                    CompanyDocumentPermission::GRANTEE_USER,
                    CompanyDocumentPermission::GRANTEE_DEPARTMENT,
                    CompanyDocumentPermission::GRANTEE_ROLE,
                ], true)) {
                    continue;
                }

                CompanyDocumentPermission::create([
                    'company_document_id' => $document->id,
                    'grantee_type' => $type,
                    'grantee_id' => (int) $grant['grantee_id'],
                    'can_view' => (bool) ($grant['can_view'] ?? true),
                    'can_download' => (bool) ($grant['can_download'] ?? false),
                    'can_summarize' => (bool) ($grant['can_summarize'] ?? true),
                    'can_manage' => (bool) ($grant['can_manage'] ?? false),
                    'granted_by' => $actor->id,
                ]);
            }
        });
    }

    protected function isOwner(User $user, CompanyDocument $document): bool
    {
        return ((int) $document->owner_id === (int) $user->id)
            || ((int) $document->created_by === (int) $user->id);
    }

    protected function hasGrant(User $user, CompanyDocument $document, string $column): bool
    {
        return $this->matchingGrantsQuery($user, $document)
            ->where($column, true)
            ->exists();
    }

    protected function matchingGrantsQuery(User $user, CompanyDocument $document): Builder
    {
        $roleIds = $this->userRoleIds($user);
        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;

        return CompanyDocumentPermission::query()
            ->where('company_document_id', $document->id)
            ->where(function (Builder $q) use ($userId, $departmentId, $roleIds) {
                $q->where(function (Builder $u) use ($userId) {
                    $u->where('grantee_type', CompanyDocumentPermission::GRANTEE_USER)
                        ->where('grantee_id', $userId);
                });

                if ($departmentId !== null) {
                    $q->orWhere(function (Builder $d) use ($departmentId) {
                        $d->where('grantee_type', CompanyDocumentPermission::GRANTEE_DEPARTMENT)
                            ->where('grantee_id', $departmentId);
                    });
                }

                if ($roleIds !== []) {
                    $q->orWhere(function (Builder $r) use ($roleIds) {
                        $r->where('grantee_type', CompanyDocumentPermission::GRANTEE_ROLE)
                            ->whereIn('grantee_id', $roleIds);
                    });
                }
            });
    }

    /**
     * @param  array<int, int>  $roleIds
     */
    protected function applyGrantSubquery($sub, int $userId, ?int $departmentId, array $roleIds, string $column): void
    {
        $sub->select(DB::raw(1))
            ->from('company_document_permissions as cdp')
            ->whereColumn('cdp.company_document_id', 'company_documents.id')
            ->where("cdp.{$column}", true)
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
