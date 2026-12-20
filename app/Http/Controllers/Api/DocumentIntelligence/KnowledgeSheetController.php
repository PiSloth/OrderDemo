<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\DocumentIntelligence\SharedAvatarBuilder;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\Sheets\SheetPermissionService;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\StreamedResponse;

class KnowledgeSheetController extends Controller
{
    public function __construct(
        protected KnowledgeSheetService $sheetService,
        protected SheetPermissionService $permissionService,
        protected SharedAvatarBuilder $avatarBuilder,
        protected DocumentFolderService $folderService,
        protected DrivePermissionResolver $permissionResolver,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $sheets = $this->sheetService->listForUser($user, $request->only([
            'search', 'folder_id', 'root_only', 'department_id', 'scope',
        ]));
        $lookups = $this->avatarBuilder->preloadLookups($sheets);

        return response()->json([
            'data' => $sheets->map(fn (CompanyKnowledgeSheet $s): array => $this->serializeSheet($s, $user, false, $lookups))->values(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canCreate($user)) {
            abort(403, 'You do not have permission to create knowledge sheets.');
        }

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'uuid' => ['nullable', 'uuid'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'visibility' => ['nullable', 'string', 'in:company,department,restricted'],
            'general_access' => ['nullable', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['nullable', 'string', 'in:viewer,commenter,editor'],
            'limited_access' => ['nullable', 'boolean'],
            'columns_schema' => ['nullable', 'array'],
            'workbook_data' => ['nullable'],
            'is_encrypted' => ['nullable', 'boolean'],
            'encryption_mode' => ['nullable', 'string', 'in:none,server_aes_256_gcm,client_passphrase_e2ee'],
            'encryption_metadata' => ['nullable', 'array'],
        ]);

        if (! empty($validated['folder_id'])) {
            $targetFolder = CompanyDocumentFolder::find($validated['folder_id']);
            if ($targetFolder && ! $this->folderService->canEdit($user, $targetFolder)) {
                abort(403, 'You need Editor access to create sheets inside this folder.');
            }
        }

        try {
            $sheet = $this->sheetService->create($user, $validated);

            return response()->json([
                'data' => $this->serializeSheet($sheet, $user, true),
            ], 201);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
    }

    public function show(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);
        $access = $this->permissionResolver->resolveForUser($user, $sheet, DrivePermissionResolver::TYPE_SHEET);

        if (! $access['can_view']) {
            app(DriveAuditService::class)->log('access_denied', $sheet, DrivePermissionResolver::TYPE_SHEET, $user, [], 'denied');
            abort(403, 'You do not have permission to view this sheet.');
        }

        if (! empty($access['require_reauth']) && ! app(DrivePolicyService::class)->isReauthValid()) {
            return response()->json([
                'message' => 'Password verification required.',
                'requires_reauth' => true,
                'sensitivity_label' => $access['sensitivity_label'] ?? null,
                'title' => $sheet->title,
            ], 423);
        }

        app(DriveAuditService::class)->log('view', $sheet, DrivePermissionResolver::TYPE_SHEET, $user);

        try {
            return response()->json([
                'data' => $this->serializeSheet($sheet, $user, true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
    }

    public function autoSave(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);
        $access = $this->permissionResolver->resolveForUser($user, $sheet, DrivePermissionResolver::TYPE_SHEET);

        if (! empty($access['is_locked'])) {
            return response()->json(['message' => 'This sheet is locked and cannot be edited until unlocked.'], 423);
        }

        if (! $access['can_edit']) {
            abort(403, 'You do not have permission to edit this sheet.');
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['sometimes', 'nullable', 'integer', 'exists:company_document_folders,id'],
            'columns_schema' => ['sometimes', 'array', 'min:1', 'max:40'],
            'workbook_data' => ['sometimes', 'nullable'],
            'rows' => ['sometimes', 'array', 'max:2000'],
            'expected_version' => ['sometimes', 'nullable', 'string', 'max:64'],
            'force_overwrite' => ['sometimes', 'boolean'],
        ]);

        if (array_key_exists('folder_id', $validated) && (int) ($validated['folder_id'] ?? 0) !== (int) ($sheet->folder_id ?? 0) && ! empty($validated['folder_id'])) {
            $targetFolder = CompanyDocumentFolder::find($validated['folder_id']);
            if ($targetFolder && ! $this->folderService->canEdit($user, $targetFolder)) {
                abort(403, 'You need Editor access to move sheets into that folder.');
            }
        }

        // Optimistic concurrency check: prevent silently overwriting another user's newer save
        $expectedVersion = isset($validated['expected_version']) ? trim((string) $validated['expected_version']) : '';
        $forceOverwrite = (bool) ($validated['force_overwrite'] ?? false);
        $currentVersion = $sheet->updated_at?->toISOString();

        if (
            $expectedVersion !== ''
            && ! $forceOverwrite
            && $currentVersion !== null
            && $sheet->updated_by !== null
            && (int) $sheet->updated_by !== (int) $user->id
            && $currentVersion !== $expectedVersion
        ) {
            $editorName = $sheet->updated_by
                ? (\App\Models\User::whereKey($sheet->updated_by)->value('name') ?? 'Another colleague')
                : 'Another colleague';

            return response()->json([
                'code' => 'version_conflict',
                'message' => "{$editorName} saved newer changes to this sheet while you were editing.",
                'server_version' => $currentVersion,
                'updated_by_id' => (int) $sheet->updated_by,
                'updated_by_name' => $editorName,
            ], 409);
        }

        unset($validated['expected_version'], $validated['force_overwrite']);

        try {
            $updated = $this->sheetService->autoSave($sheet, $user, $validated);

            return response()->json([
                'message' => 'Saved.',
                'saved_at' => now()->toISOString(),
                'version' => $updated->updated_at?->toISOString(),
                'data' => $this->serializeSheet($updated, $user, true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
    }

    /**
     * Lightweight presence heartbeat (Cache-backed, zero extra server required).
     * Tracks active viewers/editors and reports the latest server version for live refresh.
     */
    public function presence(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $sheet)) {
            abort(403, 'You do not have permission to view this sheet.');
        }

        $requestedMode = (string) $request->input('mode', 'viewing');
        $canEdit = $this->permissionService->canEdit($user, $sheet);
        $mode = ($requestedMode === 'editing' && $canEdit) ? 'editing' : 'viewing';

        $cacheKey = "di:sheet:presence:{$sheet->uuid}";
        $nowTs = now()->timestamp;
        $ttlSeconds = 30;
        $entries = Cache::get($cacheKey, []);
        if (! is_array($entries)) {
            $entries = [];
        }

        // Prune stale heartbeats older than 25s
        $active = [];
        foreach ($entries as $uid => $info) {
            if (! is_array($info) || ($nowTs - (int) ($info['seen_at'] ?? 0)) > 25) {
                continue;
            }
            $active[(int) $uid] = $info;
        }

        $active[(int) $user->id] = [
            'user_id' => (int) $user->id,
            'name' => (string) $user->name,
            'mode' => $mode,
            'seen_at' => $nowTs,
        ];

        Cache::put($cacheKey, $active, now()->addSeconds($ttlSeconds));

        $updatedByName = $sheet->updated_by
            ? \App\Models\User::whereKey($sheet->updated_by)->value('name')
            : null;

        $participants = array_values(array_map(static fn (array $item): array => [
            'user_id' => (int) $item['user_id'],
            'name' => (string) $item['name'],
            'mode' => (string) $item['mode'],
            'is_self' => (int) $item['user_id'] === (int) $user->id,
        ], $active));

        return response()->json([
            'version' => $sheet->updated_at?->toISOString(),
            'updated_by_id' => $sheet->updated_by ? (int) $sheet->updated_by : null,
            'updated_by_name' => $updatedByName,
            'participants' => $participants,
        ]);
    }

    public function syncPermissions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canShare($user, $sheet)) {
            abort(403, 'Only the sheet creator can share or change access permissions.');
        }

        $validated = $request->validate([
            'visibility' => ['sometimes', 'string', 'in:company,department,restricted'],
            'general_access' => ['sometimes', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['sometimes', 'string', 'in:viewer,commenter,editor'],
            'department_id' => ['sometimes', 'nullable', 'integer', 'exists:departments,id'],
            'limited_access' => ['sometimes', 'boolean'],
            'security_controls' => ['sometimes', 'nullable', 'array'],
            'grants' => ['present', 'array'],
            'grants.*.grantee_type' => ['required', 'string', 'in:user,department,role'],
            'grants.*.grantee_id' => ['required', 'integer', 'min:1'],
            'grants.*.role' => ['sometimes', 'string', 'in:viewer,commenter,editor'],
            'grants.*.action_permissions' => ['sometimes', 'nullable', 'array'],
            'grants.*.expires_at' => ['sometimes', 'nullable', 'date'],
            'grants.*.can_view' => ['boolean'],
            'grants.*.can_edit' => ['boolean'],
            'grants.*.can_download' => ['boolean'],
            'grants.*.can_manage' => ['boolean'],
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

        $sheetUpdates = [];
        if (isset($validated['general_access'])) {
            $sheetUpdates['general_access'] = $validated['general_access'];
            $sheetUpdates['visibility'] = CompanyKnowledgeSheet::generalAccessToVisibility($validated['general_access']);
        } elseif (isset($validated['visibility'])) {
            $sheetUpdates['visibility'] = $validated['visibility'];
            $sheetUpdates['general_access'] = CompanyKnowledgeSheet::visibilityToGeneralAccess($validated['visibility']);
        }
        if (isset($validated['general_access_role'])) {
            $sheetUpdates['general_access_role'] = $validated['general_access_role'];
        }
        if (array_key_exists('department_id', $validated)) {
            $sheetUpdates['department_id'] = $validated['department_id'];
        }
        if (array_key_exists('limited_access', $validated)) {
            $sheetUpdates['limited_access'] = (bool) $validated['limited_access'];
        }
        if (array_key_exists('security_controls', $validated)) {
            $sheetUpdates['security_controls'] = is_array($validated['security_controls'])
                ? DrivePermissionResolver::sanitizeSecurityControls($validated['security_controls'])
                : null;
        }
        $effectiveGa = $sheetUpdates['general_access'] ?? $this->permissionResolver->effectiveGeneralAccess($sheet);
        $effectiveDeptId = array_key_exists('department_id', $sheetUpdates) ? ($sheetUpdates['department_id'] ? (int) $sheetUpdates['department_id'] : null) : ($sheet->department_id ? (int) $sheet->department_id : null);
        $gov = app(DrivePolicyService::class)->extractGovernanceUpdates($validated, $sheet, $effectiveGa, $effectiveDeptId);
        if ($gov['errors'] !== []) {
            return response()->json(['message' => implode(' ', $gov['errors'])], 422);
        }
        $sheetUpdates = array_merge($sheetUpdates, $gov['updates']);

        if ($sheetUpdates !== []) {
            $sheetUpdates['updated_by'] = $user->id;
            $sheet->forceFill($sheetUpdates)->save();
        }

        $this->permissionService->syncPermissions(
            $sheet,
            $validated['grants'] ?? [],
            $user,
            array_key_exists('access_removals', $validated) ? $validated['access_removals'] : null,
        );
        app(DriveAuditService::class)->log('share_updated', $sheet, DrivePermissionResolver::TYPE_SHEET, $user);

        return response()->json([
            'message' => 'Sheet permissions updated.',
            'data' => $this->serializeSheet($this->sheetService->findByUuidOrFail($uuid), $user, true),
        ]);
    }

    public function destroy(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canDelete($user, $sheet)) {
            abort(403, 'You can only delete knowledge sheets that you created.');
        }

        $sheet->forceFill(['updated_by' => $user->id])->save();
        $sheet->delete();

        return response()->json([
            'message' => 'Knowledge sheet moved to Bin.',
        ]);
    }

    public function exportCsv(Request $request, string $uuid): StreamedResponse|JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canExport($user, $sheet)) {
            app(DriveAuditService::class)->log('access_denied', $sheet, DrivePermissionResolver::TYPE_SHEET, $user, ['action' => 'export'], 'denied');
            abort(403, 'You do not have export permission for this sheet.');
        }
        app(DriveAuditService::class)->log('export', $sheet, DrivePermissionResolver::TYPE_SHEET, $user);

        if ($sheet->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return response()->json([
                'message' => 'Password-encrypted sheets cannot be exported server-side. Unlock the sheet in your browser to export CSV.',
            ], 422);
        }

        $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $sheet->title) . '.csv';
        $columns = is_array($sheet->columns_schema) ? $sheet->columns_schema : [];

        return response()->streamDownload(function () use ($columns, $sheet): void {
            $out = fopen('php://output', 'w');
            if (! $out) {
                return;
            }
            fwrite($out, "\xEF\xBB\xBF"); // UTF-8 BOM for Excel Myanmar/Unicode support
            fputcsv($out, array_map(static fn ($c) => $c['label'] ?? $c['key'], $columns));

            foreach ($sheet->rows as $row) {
                $cells = $this->sheetService->decryptRowCells($sheet, $row);
                $line = [];
                foreach ($columns as $col) {
                    $key = $col['key'] ?? '';
                    $line[] = $cells[$key] ?? '';
                }
                fputcsv($out, $line);
            }
            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    public function exportXlsx(Request $request, string $uuid): \Illuminate\Http\Response|JsonResponse
    {
        $user = $request->user();
        $sheet = $this->sheetService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canExport($user, $sheet)) {
            app(DriveAuditService::class)->log('access_denied', $sheet, DrivePermissionResolver::TYPE_SHEET, $user, ['action' => 'export'], 'denied');
            abort(403, 'You do not have export permission for this sheet.');
        }
        app(DriveAuditService::class)->log('export', $sheet, DrivePermissionResolver::TYPE_SHEET, $user);

        if ($sheet->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return response()->json([
                'message' => 'Password-encrypted sheets cannot be exported server-side. Unlock the sheet in your browser to export.',
            ], 422);
        }

        $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $sheet->title ?: 'sheet') . '.xlsx';
        $binary = app(\App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService::class)->readSheetBinary($sheet);

        return response($binary, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
            'Content-Length' => (string) strlen($binary),
        ]);
    }

    public function updateEncryption(Request $request, string $uuid): JsonResponse
    {
        $sheet = $this->sheetService->findByUuidOrFail($uuid);
        abort_unless($this->permissionService->canManage($request->user(), $sheet), 403, 'Only owners or managers can change sheet encryption.');

        $validated = $request->validate([
            'is_encrypted' => ['required', 'boolean'],
            'encryption_mode' => ['nullable', 'string', 'in:none,server_aes_256_gcm,client_passphrase_e2ee'],
            'workbook_data' => ['nullable'],
            'encryption_metadata' => ['nullable', 'array'],
            'confirmed' => ['nullable', 'boolean'],
        ]);

        try {
            $updated = $this->sheetService->setEncryption(
                sheet: $sheet,
                user: $request->user(),
                encrypt: (bool) $validated['is_encrypted'],
                targetMode: $validated['encryption_mode'] ?? null,
                submittedWorkbook: $validated['workbook_data'] ?? null,
                encryptionMetadata: $validated['encryption_metadata'] ?? null,
                confirmed: (bool) ($validated['confirmed'] ?? false),
            );

            return response()->json([
                'data' => $this->serializeSheet($updated, $request->user(), detailed: true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json([
                'message' => $e->safeUserMessage(),
            ], 422);
        }
    }

    /**
     * @return array<string, mixed>
     */
    protected function serializeSheet(CompanyKnowledgeSheet $sheet, $user, bool $detailed = false, array $lookups = []): array
    {
        $access = $this->permissionResolver->resolveForUser($user, $sheet, DrivePermissionResolver::TYPE_SHEET);

        $base = [
            'uuid' => $sheet->uuid,
            'title' => $sheet->title,
            'description' => $sheet->description,
            'visibility' => $sheet->visibility,
            'general_access' => $this->permissionResolver->effectiveGeneralAccess($sheet),
            'general_access_role' => (string) ($sheet->general_access_role ?? 'viewer'),
            'limited_access' => (bool) ($sheet->limited_access ?? false),
            'security_controls' => $access['security_controls'] ?? DrivePermissionResolver::DEFAULT_SECURITY_CONTROLS,
            'sensitivity_label' => $access['sensitivity_label'] ?? null,
            'is_locked' => (bool) ($access['is_locked'] ?? false),
            'lock_reason' => $access['lock_reason'] ?? null,
            'require_reauth' => (bool) ($access['require_reauth'] ?? false),
            'watermark' => [
                'enabled' => (bool) ($access['watermark_enabled'] ?? false),
                'text' => ! empty($access['watermark_enabled']) ? app(DrivePolicyService::class)->buildWatermarkText($user) : '',
            ],
            'share_url' => $sheet->share_token ? url("/drive/share/{$sheet->share_token}") : null,
            'effective_role' => $access['role'],
            'status' => $sheet->status,
            'is_encrypted' => (bool) $sheet->is_encrypted,
            'encryption_mode' => (string) ($sheet->encryption_mode ?? 'none'),
            'encryption_metadata' => $sheet->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE
                ? $sheet->encryption_metadata
                : null,
            'ai_enabled' => (bool) $sheet->ai_enabled,
            'shared_avatars' => $this->avatarBuilder->buildForItem($sheet, $lookups),
            'columns_schema' => $sheet->columns_schema ?? [],
            'rows_count' => $sheet->rows_count ?? ($sheet->relationLoaded('rows') ? $sheet->rows->count() : 0),
            'department' => $sheet->department ? ['id' => $sheet->department->id, 'name' => $sheet->department->name] : null,
            'folder' => $sheet->folder ? ['id' => $sheet->folder->id, 'uuid' => $sheet->folder->uuid, 'name' => $sheet->folder->name] : null,
            'owner' => $sheet->owner ? ['id' => $sheet->owner->id, 'name' => $sheet->owner->name] : null,
            'can' => [
                'view' => (bool) $access['can_view'],
                'comment' => (bool) $access['can_comment'],
                'edit' => (bool) $access['can_edit'],
                'download' => (bool) $access['can_download'],
                'export' => (bool) ($access['can_export'] ?? $access['can_download']),
                'print' => (bool) ($access['can_print'] ?? true),
                'copy' => (bool) ($access['can_copy'] ?? true),
                'duplicate' => (bool) ($access['can_duplicate'] ?? true),
                'review' => (bool) ($access['can_review'] ?? $access['can_edit']),
                'fill_forms' => (bool) ($access['can_fill_forms'] ?? $access['can_edit']),
                'modify_filter' => (bool) ($access['can_modify_filter'] ?? true),
                'chat' => (bool) ($access['can_chat'] ?? true),
                'summarize' => (bool) ($access['can_summarize'] ?? true),
                'manage' => (bool) $access['can_manage'],
                'share' => (bool) $access['can_share'],
                'lock' => (bool) ($access['can_lock'] ?? false),
                'delete' => (bool) $access['can_delete'],
            ],
            'created_at' => $sheet->created_at?->toISOString(),
            'updated_at' => $sheet->updated_at?->toISOString(),
        ];

        if ($detailed) {
            $base['workbook_data'] = $this->sheetService->decryptWorkbook($sheet);
            $base['rows'] = $sheet->rows->map(fn ($r): array => [
                'id' => $r->id,
                'row_order' => $r->row_order,
                'cells' => $this->sheetService->decryptRowCells($sheet, $r) ?: (object) [],
                'updated_at' => $r->updated_at?->toISOString(),
            ])->values()->all();

            $base['activities'] = $sheet->activities->take(40)->map(static fn ($a): array => [
                'id' => $a->id,
                'user_name' => $a->user?->name ?? 'System',
                'action' => $a->action,
                'column_key' => $a->column_key,
                'old_value' => $a->old_value,
                'new_value' => $a->new_value,
                'summary' => $a->summary,
                'created_at' => $a->created_at?->toISOString(),
            ])->values()->all();

            if ($base['can']['manage'] || $base['can']['share']) {
                $base['permissions'] = $sheet->permissions->map(static fn ($p): array => [
                    'id' => $p->id,
                    'grantee_type' => $p->grantee_type,
                    'grantee_id' => $p->grantee_id,
                    'role' => (string) ($p->role ?? (($p->can_manage || $p->can_edit) ? 'editor' : 'viewer')),
                    'action_permissions' => DrivePermissionResolver::sanitizeActionPermissions(is_array($p->action_permissions ?? null) ? $p->action_permissions : []),
                    'can_view' => (bool) $p->can_view,
                    'can_edit' => (bool) $p->can_edit,
                    'can_download' => (bool) $p->can_download,
                    'can_manage' => (bool) $p->can_manage,
                    'granted_by_name' => $p->grantedBy?->name ?? 'System',
                    'created_at' => $p->created_at?->toISOString(),
                    'updated_at' => $p->updated_at?->toISOString(),
                ])->values()->all();

                $base['permission_state'] = $this->permissionResolver->inspectPermissions(
                    $sheet,
                    DrivePermissionResolver::TYPE_SHEET,
                    $user
                );
            }
        }

        return $base;
    }
}
