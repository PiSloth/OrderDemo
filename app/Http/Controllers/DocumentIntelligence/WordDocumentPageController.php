<?php

namespace App\Http\Controllers\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\User;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Permission\Models\Role;

class WordDocumentPageController extends Controller
{
    public function __construct(
        protected WordDocumentService $wordService,
        protected WordDocumentPermissionService $permissionService,
        protected DocumentFolderService $folderService,
    ) {}

    public function show(Request $request, string $uuid): Response
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to view this Word document.');
        }

        $canManage = $this->permissionService->canManage($user, $doc);

        return Inertia::render('DocumentIntelligence/WordEditor', [
            'docUuid' => $doc->uuid,
            'canEdit' => $canManage,
            'canManage' => $canManage,
            'onlyOfficeEnabled' => app(OnlyOfficeDocumentService::class)->canUseForWord($doc),
            'questionPermissions' => [
                'view' => (bool) $user?->can('test-question.view'),
                'create' => (bool) $user?->can('test-question.create'),
                'update' => (bool) $user?->can('test-question.update'),
                'delete' => (bool) $user?->can('test-question.delete'),
            ],
            'folders' => $this->folderService->listForUser($user),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
            'users' => User::where(fn ($q) => $q->where('suspended', false)->orWhereNull('suspended'))->orderBy('name')->get(['id', 'name', 'email']),
            'roles' => Role::orderBy('name')->get(['id', 'name']),
        ]);
    }
}
