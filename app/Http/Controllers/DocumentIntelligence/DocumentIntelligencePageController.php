<?php

namespace App\Http\Controllers\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\User;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Permission\Models\Role;

class DocumentIntelligencePageController extends Controller
{
    public function __construct(
        protected DocumentService $documentService,
        protected DocumentFolderService $folderService,
        protected DocumentPermissionService $permissionService,
    ) {}

    public function index(Request $request): Response
    {
        $user = $request->user();
        $user->loadMissing('department:id,name');

        $canUpload = $this->permissionService->canUpload($user);
        $isManager = $this->permissionService->isGlobalManager($user);

        return Inertia::render('DocumentIntelligence/Index', [
            'folders' => $this->folderService->listForUser($user),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
            'categories' => CompanyDocumentType::orderBy('name')->get(['id', 'name']),
            'users' => User::where(fn ($q) => $q->where('suspended', false)->orWhereNull('suspended'))->orderBy('name')->get(['id', 'name', 'email']),
            'roles' => Role::orderBy('name')->get(['id', 'name']),
            'currentUserId' => (int) $user->id,
            'currentUserEmail' => $user->email,
            'currentUserDepartment' => $user->department ? [
                'id' => (int) $user->department->id,
                'name' => (string) $user->department->name,
            ] : null,
            'initialSection' => $request->string('section')->toString() ?: 'drive',
            'initialFolderId' => $request->integer('folder') ?: null,
            'canUpload' => $canUpload,
            'isManager' => $isManager,
        ]);
    }

    public function show(Request $request, string $uuid): Response
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to view this document.');
        }

        $canManage = $this->permissionService->canManage($user, $doc);

        return Inertia::render('DocumentIntelligence/Show', [
            'documentUuid' => $doc->uuid,
            'canManage' => $canManage,
            'canUpload' => $this->permissionService->canUpload($user),
            'onlyOfficeEnabled' => app(OnlyOfficeDocumentService::class)->canUseForDocument($doc),
            'questionPermissions' => [
                'view' => (bool) ($user?->can('test-question.view') || $canManage),
                'create' => (bool) ($user?->can('test-question.create') || $canManage),
                'update' => (bool) ($user?->can('test-question.update') || $canManage),
                'delete' => (bool) ($user?->can('test-question.delete') || $canManage),
            ],
            'folders' => $this->folderService->listForUser($user),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
            'categories' => CompanyDocumentType::orderBy('name')->get(['id', 'name']),
            'users' => User::where(fn ($q) => $q->where('suspended', false)->orWhereNull('suspended'))->orderBy('name')->get(['id', 'name', 'email']),
            'roles' => Role::orderBy('name')->get(['id', 'name']),
        ]);
    }
}
