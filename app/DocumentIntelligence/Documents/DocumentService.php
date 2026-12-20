<?php

namespace App\DocumentIntelligence\Documents;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

class DocumentService
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected DocumentVersionService $versionService,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     */
    public function listForUser(User $user, array $filters = [], int $perPage = 20): LengthAwarePaginator
    {
        $perPage = max(1, min($perPage, 50));

        $query = CompanyDocument::query()
            ->with([
                'type:id,name',
                'department:id,name',
                'folder:id,uuid,name',
                'owner:id,name,profile_photo_path',
                'permissions',
                'currentRevision',
            ]);

        $scope = (string) ($filters['scope'] ?? 'all');
        $folderId = ! empty($filters['folder_id']) ? (int) $filters['folder_id'] : null;
        if (in_array($scope, ['drive', 'shared', 'my_department'], true)) {
            $this->permissionService->scopeByDriveSection($query, $user, $scope, $folderId);
        } else {
            $this->permissionService->scopeViewable($query, $user, false);
        }

        if (! empty($filters['search'])) {
            $term = trim((string) $filters['search']);
            $query->where(function ($q) use ($term) {
                $q->where('company_documents.title', 'like', "%{$term}%")
                    ->orWhere('company_documents.description', 'like', "%{$term}%");
            });
        }

        if (! empty($filters['root_only'])) {
            $query->whereNull('company_documents.folder_id');
        } elseif (! empty($filters['folder_id'])) {
            $query->where('company_documents.folder_id', (int) $filters['folder_id']);
        }

        if (! empty($filters['department_id'])) {
            $query->where('company_documents.department_id', (int) $filters['department_id']);
        }

        if (! empty($filters['category_id'])) {
            $query->where('company_documents.company_document_type_id', (int) $filters['category_id']);
        }

        if (! empty($filters['status'])) {
            $query->where('company_documents.status', (string) $filters['status']);
        }

        if (isset($filters['ai_enabled']) && $filters['ai_enabled'] !== '' && $filters['ai_enabled'] !== null) {
            $query->where('company_documents.ai_enabled', filter_var($filters['ai_enabled'], FILTER_VALIDATE_BOOL));
        }

        return $query
            ->orderByDesc('company_documents.updated_at')
            ->paginate($perPage);
    }

    /**
     * Upload a new file-based company document with initial version and optional permissions.
     *
     * @param  array<string, mixed>  $data
     */
    public function createFileDocument(User $user, array $data, UploadedFile $file, bool $dispatchIndexing = true): CompanyDocument
    {
        return CompanyDocument::withoutSyncingToSearch(function () use ($user, $data, $file, $dispatchIndexing): CompanyDocument {
            return DB::transaction(function () use ($user, $data, $file, $dispatchIndexing): CompanyDocument {
                $typeId = $data['company_document_type_id'] ?? null;
                if (! $typeId) {
                    $defaultType = CompanyDocumentType::firstOrCreate(['name' => 'General']);
                    $typeId = $defaultType->id;
                }

                $departmentId = $data['department_id'] ?? $user->department_id;
                if (! $departmentId) {
                    $departmentId = Department::query()->orderBy('id')->value('id')
                        ?? Department::create(['name' => 'General'])->id;
                }

                $visibility = (string) ($data['visibility'] ?? CompanyDocument::VISIBILITY_RESTRICTED);
                $generalAccess = isset($data['general_access'])
                    ? (string) $data['general_access']
                    : CompanyDocument::visibilityToGeneralAccess($visibility);
                $generalAccessRole = isset($data['general_access_role'])
                    ? (string) $data['general_access_role']
                    : CompanyDocument::ROLE_VIEWER;

                $document = CompanyDocument::create([
                    'title' => trim((string) $data['title']),
                    'description' => isset($data['description']) ? trim((string) $data['description']) : null,
                    'body' => '',
                    'content_text' => '',
                    'company_document_type_id' => $typeId,
                    'folder_id' => $data['folder_id'] ?? null,
                    'department_id' => $departmentId,
                    'owner_id' => $data['owner_id'] ?? $user->id,
                    'source_type' => CompanyDocument::SOURCE_FILE,
                    'status' => (string) ($data['status'] ?? CompanyDocument::STATUS_DRAFT),
                    'visibility' => CompanyDocument::generalAccessToVisibility($generalAccess),
                    'general_access' => $generalAccess,
                    'general_access_role' => $generalAccessRole,
                    'limited_access' => (bool) ($data['limited_access'] ?? false),
                    'ai_enabled' => (bool) ($data['ai_enabled'] ?? false),
                    'live_edit_enabled' => (bool) ($data['live_edit_enabled'] ?? false),
                    'effective_date' => $data['effective_date'] ?? null,
                    'review_date' => $data['review_date'] ?? null,
                    'created_by' => $data['created_by'] ?? $user->id,
                    'updated_by' => $data['updated_by'] ?? $user->id,
                ]);

                if (! empty($data['permissions']) && is_array($data['permissions'])) {
                    $this->permissionService->syncPermissions($document, $data['permissions'], $user);
                }

                $this->versionService->uploadNewVersion(
                    document: $document,
                    file: $file,
                    actor: $user,
                    status: $document->status,
                    changeNotes: $data['change_notes'] ?? 'Initial upload',
                    dispatchIndexing: $dispatchIndexing,
                );

                return $document->fresh(['currentRevision', 'revisions', 'permissions', 'folder', 'department', 'type']);
            });
        });
    }

    public function findByUuidOrFail(string $uuid): CompanyDocument
    {
        return CompanyDocument::query()
            ->with([
                'type:id,name',
                'department:id,name',
                'folder:id,uuid,name,parent_id,department_id,limited_access',
                'owner:id,name,email',
                'currentRevision.processingLogs',
                'revisions.editor:id,name',
                'permissions.grantedBy:id,name',
                'accessRemovals',
            ])
            ->where('uuid', $uuid)
            ->firstOrFail();
    }
}
