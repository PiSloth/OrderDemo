<?php

namespace App\DocumentIntelligence\Sheets;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetPermission;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class SheetPermissionService
{
    public function __construct(
        protected DocumentPermissionService $documentPermissionService,
    ) {}

    public function canCreate(User $user): bool
    {
        return $this->documentPermissionService->canUpload($user);
    }

    public function canView(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->documentPermissionService->isGlobalManager($user) || $this->isOwner($user, $sheet)) {
            return true;
        }

        if ($sheet->visibility === CompanyKnowledgeSheet::VISIBILITY_COMPANY) {
            return true;
        }

        if (
            $sheet->visibility === CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT
            && $sheet->department_id !== null
            && (int) $user->department_id === (int) $sheet->department_id
        ) {
            return true;
        }

        return $this->hasGrant($user, $sheet, 'can_view')
            || $this->hasGrant($user, $sheet, 'can_edit')
            || $this->hasGrant($user, $sheet, 'can_manage');
    }

    public function canEdit(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->documentPermissionService->isGlobalManager($user) || $this->isOwner($user, $sheet)) {
            return true;
        }

        if ($this->hasGrant($user, $sheet, 'can_edit') || $this->hasGrant($user, $sheet, 'can_manage')) {
            return true;
        }

        if ($this->matchingGrantsQuery($user, $sheet)->exists()) {
            return false;
        }

        // Department-scoped sheets allow department members to collaborate by default unless restricted via grants
        return $sheet->visibility === CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT
            && $sheet->department_id !== null
            && (int) $user->department_id === (int) $sheet->department_id;
    }

    public function canManage(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->documentPermissionService->isGlobalManager($user)
            || $this->isOwner($user, $sheet)
            || $this->hasGrant($user, $sheet, 'can_manage');
    }

    public function canDownload(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        if ($this->documentPermissionService->isGlobalManager($user) || $this->isOwner($user, $sheet)) {
            return true;
        }

        return $this->hasGrant($user, $sheet, 'can_download')
            || $this->hasGrant($user, $sheet, 'can_manage');
    }

    public function canDelete(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->documentPermissionService->isGlobalManager($user)
            || $this->isOwner($user, $sheet);
    }

    public function canShare(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->isOwner($user, $sheet) || $user->hasRole('super_admin');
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
                ->where('company_knowledge_sheets.owner_id', '!=', $userId)
                ->where(function (Builder $c) use ($userId) {
                    $c->whereNull('company_knowledge_sheets.created_by')
                        ->orWhere('company_knowledge_sheets.created_by', '!=', $userId);
                })
                ->whereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                    $sub->select(DB::raw(1))
                        ->from('company_knowledge_sheet_permissions as cksp')
                        ->whereColumn('cksp.sheet_id', 'company_knowledge_sheets.id')
                        ->where(function ($flags) {
                            $flags->where('cksp.can_view', true)
                                ->orWhere('cksp.can_edit', true)
                                ->orWhere('cksp.can_manage', true);
                        })
                        ->where(function ($g) use ($userId, $departmentId, $roleIds) {
                            $g->where(function ($u) use ($userId) {
                                $u->where('cksp.grantee_type', 'user')->where('cksp.grantee_id', $userId);
                            });
                            if ($departmentId !== null) {
                                $g->orWhere(function ($d) use ($departmentId) {
                                    $d->where('cksp.grantee_type', 'department')->where('cksp.grantee_id', $departmentId);
                                });
                            }
                            if ($roleIds !== []) {
                                $g->orWhere(function ($r) use ($roleIds) {
                                    $r->where('cksp.grantee_type', 'role')->whereIn('cksp.grantee_id', $roleIds);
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
                $q->where('company_knowledge_sheets.owner_id', $userId)
                    ->orWhere('company_knowledge_sheets.created_by', $userId)
                    ->orWhere('company_knowledge_sheets.visibility', CompanyKnowledgeSheet::VISIBILITY_COMPANY);

                if ($departmentId !== null) {
                    $q->orWhere(function (Builder $d) use ($departmentId) {
                        $d->where('company_knowledge_sheets.visibility', CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT)
                            ->where('company_knowledge_sheets.department_id', $departmentId);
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
            $q->where('company_knowledge_sheets.owner_id', $userId)
                ->orWhere('company_knowledge_sheets.created_by', $userId)
                ->orWhere('company_knowledge_sheets.visibility', CompanyKnowledgeSheet::VISIBILITY_COMPANY);

            if ($departmentId !== null) {
                $q->orWhere(function (Builder $d) use ($departmentId) {
                    $d->where('company_knowledge_sheets.visibility', CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT)
                        ->where('company_knowledge_sheets.department_id', $departmentId);
                });
            }

            $q->orWhereExists(function ($sub) use ($userId, $departmentId, $roleIds) {
                $sub->select(DB::raw(1))
                    ->from('company_knowledge_sheet_permissions as cksp')
                    ->whereColumn('cksp.sheet_id', 'company_knowledge_sheets.id')
                    ->where(function ($flags) {
                        $flags->where('cksp.can_view', true)
                            ->orWhere('cksp.can_edit', true)
                            ->orWhere('cksp.can_manage', true);
                    })
                    ->where(function ($g) use ($userId, $departmentId, $roleIds) {
                        $g->where(function ($u) use ($userId) {
                            $u->where('cksp.grantee_type', 'user')->where('cksp.grantee_id', $userId);
                        });
                        if ($departmentId !== null) {
                            $g->orWhere(function ($d) use ($departmentId) {
                                $d->where('cksp.grantee_type', 'department')->where('cksp.grantee_id', $departmentId);
                            });
                        }
                        if ($roleIds !== []) {
                            $g->orWhere(function ($r) use ($roleIds) {
                                $r->where('cksp.grantee_type', 'role')->whereIn('cksp.grantee_id', $roleIds);
                            });
                        }
                    });
            });
        });
    }

    /**
     * @param  array<int, array<string, mixed>>  $grants
     */
    public function syncPermissions(CompanyKnowledgeSheet $sheet, array $grants, User $actor): void
    {
        DB::transaction(function () use ($sheet, $grants, $actor): void {
            CompanyKnowledgeSheetPermission::where('sheet_id', $sheet->id)->delete();

            foreach ($grants as $grant) {
                $type = (string) ($grant['grantee_type'] ?? '');
                if (! in_array($type, ['user', 'department', 'role'], true)) {
                    continue;
                }

                CompanyKnowledgeSheetPermission::create([
                    'sheet_id' => $sheet->id,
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

    protected function isOwner(User $user, CompanyKnowledgeSheet $sheet): bool
    {
        return (int) $sheet->owner_id === (int) $user->id
            || (int) $sheet->created_by === (int) $user->id;
    }

    protected function hasGrant(User $user, CompanyKnowledgeSheet $sheet, string $column): bool
    {
        return $this->matchingGrantsQuery($user, $sheet)->where($column, true)->exists();
    }

    protected function matchingGrantsQuery(User $user, CompanyKnowledgeSheet $sheet): Builder
    {
        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $roleIds = $this->userRoleIds($user);

        return CompanyKnowledgeSheetPermission::query()
            ->where('sheet_id', $sheet->id)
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
