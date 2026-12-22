<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DocumentFolderController extends Controller
{
    public function __construct(
        protected DocumentFolderService $folderService,
        protected DocumentPermissionService $permissionService,
        protected DrivePermissionResolver $resolver,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $scope = $request->string('scope')->toString() ?: null;

        return response()->json([
            'data' => $this->folderService->listForUser($request->user(), $scope),
        ]);
    }

    public function show(Request $request, CompanyDocumentFolder $folder): JsonResponse
    {
        $user = $request->user();
        if (! $this->folderService->canView($user, $folder)) {
            abort(403, 'You do not have permission to view this folder.');
        }

        $hydrated = $this->folderService->hydrateFolderForUser($folder, $user);
        $data = $hydrated->toArray();

        $canShare = $this->folderService->canShare($user, $folder);
        $canManage = $this->folderService->canEdit($user, $folder);
        if ($canShare || $canManage) {
            $data['permission_state'] = $this->resolver->inspectPermissions(
                $folder,
                DrivePermissionResolver::TYPE_FOLDER,
                $user
            );
        }

        return response()->json(['data' => $data]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canUpload($user)) {
            abort(403, 'You do not have permission to create document folders.');
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:500'],
            'parent_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'visibility' => ['nullable', 'string', 'in:company,department,restricted'],
            'general_access' => ['nullable', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['nullable', 'string', 'in:viewer,commenter,editor'],
            'limited_access' => ['nullable', 'boolean'],
            'security_controls' => ['sometimes', 'nullable', 'array'],
        ]);

        if (! empty($validated['parent_id'])) {
            $parent = CompanyDocumentFolder::find($validated['parent_id']);
            if ($parent && ! $this->folderService->canEdit($user, $parent)) {
                abort(403, 'You need Editor access to create subfolders inside this folder.');
            }
        }

        $folder = $this->folderService->create($user, $validated);

        return response()->json(['data' => $folder], 201);
    }

    public function update(Request $request, CompanyDocumentFolder $folder): JsonResponse
    {
        $user = $request->user();
        if (! $this->folderService->canEdit($user, $folder)) {
            abort(403, 'You do not have permission to edit this folder.');
        }

        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
            'visibility' => ['sometimes', 'required', 'string', 'in:company,department,restricted'],
            'general_access' => ['sometimes', 'required', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['sometimes', 'required', 'string', 'in:viewer,commenter,editor'],
            'limited_access' => ['sometimes', 'boolean'],
            'security_controls' => ['sometimes', 'nullable', 'array'],
            'department_id' => ['sometimes', 'nullable', 'integer', 'exists:departments,id'],
        ]);

        $updated = $this->folderService->update($user, $folder, $validated);

        return response()->json([
            'message' => 'Folder updated.',
            'data' => $updated,
        ]);
    }

    public function destroy(Request $request, CompanyDocumentFolder $folder): JsonResponse
    {
        $user = $request->user();
        if (! $this->folderService->canDelete($user, $folder)) {
            abort(403, 'You do not have permission to delete this folder.');
        }

        $folderName = $folder->name;
        $folderId = (int) $folder->id;

        $this->folderService->deleteIfEmpty($user, $folder);

        app(DriveAuditService::class)->log('folder_deleted', $folder, DrivePermissionResolver::TYPE_FOLDER, $user, [
            'folder_id' => $folderId,
            'name' => $folderName,
        ]);

        return response()->json([
            'message' => 'Folder deleted.',
            'deleted_id' => $folderId,
        ]);
    }

    public function syncPermissions(Request $request, CompanyDocumentFolder $folder): JsonResponse
    {
        $user = $request->user();
        if (! $this->folderService->canShare($user, $folder)) {
            abort(403, 'Only the folder owner or an administrator can change sharing permissions.');
        }

        $validated = $request->validate([
            'visibility' => ['sometimes', 'string', 'in:company,department,restricted'],
            'general_access' => ['sometimes', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['sometimes', 'string', 'in:viewer,commenter,editor'],
            'department_id' => ['sometimes', 'nullable', 'integer', 'exists:departments,id'],
            'limited_access' => ['sometimes', 'boolean'],
            'security_controls' => ['sometimes', 'nullable', 'array'],
            'grants' => ['sometimes', 'array'],
            'grants.*.grantee_type' => ['required', 'string', 'in:user,department,role'],
            'grants.*.grantee_id' => ['required', 'integer', 'min:1'],
            'grants.*.role' => ['required', 'string', 'in:viewer,commenter,editor'],
            'grants.*.can_download' => ['sometimes', 'boolean'],
            'grants.*.action_permissions' => ['sometimes', 'nullable', 'array'],
            'grants.*.expires_at' => ['sometimes', 'nullable', 'date'],
            'editors_can_share' => ['sometimes', 'boolean'],
            'share_link_expires_at' => ['sometimes', 'nullable', 'date'],
            'share_link_passcode' => ['sometimes', 'nullable', 'string', 'max:64'],
            'clear_share_link_passcode' => ['sometimes', 'boolean'],
            'share_link_max_views' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'share_link_max_downloads' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'allowed_branch_ids' => ['sometimes', 'nullable', 'array'],
            'allowed_branch_ids.*' => ['integer', 'min:1'],
            'allowed_ip_cidrs' => ['sometimes', 'nullable'],
            'sensitivity_label' => ['sometimes', 'nullable', 'string', 'in:public,internal,confidential,strictly_confidential'],
            'watermark_enabled' => ['sometimes', 'nullable', 'boolean'],
            'require_reauth' => ['sometimes', 'boolean'],
            'access_removals' => ['sometimes', 'array'],
            'access_removals.*.grantee_type' => ['required', 'string', 'in:user,department,role,general_access'],
            'access_removals.*.grantee_id' => ['nullable', 'integer', 'min:0'],
        ]);

        $updated = $this->folderService->syncPermissions($folder, $validated, $user);
        app(DriveAuditService::class)->log('share_updated', $folder, DrivePermissionResolver::TYPE_FOLDER, $user, [
            'general_access' => $updated->general_access,
            'sensitivity_label' => $updated->sensitivity_label,
        ]);
        $data = $updated->toArray();
        $data['permission_state'] = $this->resolver->inspectPermissions(
            $folder->fresh(),
            DrivePermissionResolver::TYPE_FOLDER,
            $user
        );

        return response()->json([
            'message' => 'Folder permissions updated.',
            'data' => $data,
        ]);
    }
}
