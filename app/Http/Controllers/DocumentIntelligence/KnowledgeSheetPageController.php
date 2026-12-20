<?php

namespace App\Http\Controllers\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\Sheets\SheetPermissionService;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\User;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Permission\Models\Role;

class KnowledgeSheetPageController extends Controller
{
    public function __construct(
        protected KnowledgeSheetService $sheetService,
        protected SheetPermissionService $permissionService,
        protected DocumentFolderService $folderService,
    ) {}

    public function show(Request $request, string $uuid): Response
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $sheet)) {
            abort(403, 'You do not have permission to view this knowledge sheet.');
        }

        $canManage = $this->permissionService->canManage($user, $sheet);

        return Inertia::render('DocumentIntelligence/SheetEditor', [
            'sheetUuid' => $sheet->uuid,
            'canEdit' => $this->permissionService->canEdit($user, $sheet),
            'canManage' => $canManage,
            'onlyOfficeEnabled' => app(OnlyOfficeDocumentService::class)->canUseForSheet($sheet),
            'folders' => $this->folderService->listForUser($user),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
            'users' => User::where(fn ($q) => $q->where('suspended', false)->orWhereNull('suspended'))->orderBy('name')->get(['id', 'name', 'email']),
            'roles' => Role::orderBy('name')->get(['id', 'name']),
        ]);
    }
}
