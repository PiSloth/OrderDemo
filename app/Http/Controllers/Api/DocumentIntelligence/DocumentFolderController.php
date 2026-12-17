<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DocumentFolderController extends Controller
{
    public function __construct(
        protected DocumentFolderService $folderService,
        protected DocumentPermissionService $permissionService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'data' => $this->folderService->listForUser($request->user()),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->permissionService->canUpload($request->user())) {
            abort(403, 'You do not have permission to create document folders.');
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:500'],
            'parent_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'visibility' => ['nullable', 'string', 'in:company,department,restricted'],
        ]);

        $folder = $this->folderService->create($request->user(), $validated);

        return response()->json(['data' => $folder], 201);
    }

    public function update(Request $request, CompanyDocumentFolder $folder): JsonResponse
    {
        $user = $request->user();
        if (! $this->folderService->canRename($user, $folder)) {
            abort(403, 'You do not have permission to rename this folder.');
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:160'],
        ]);

        $updated = $this->folderService->rename($user, $folder, $validated['name']);

        return response()->json([
            'message' => 'Folder renamed.',
            'data' => $updated,
        ]);
    }
}
