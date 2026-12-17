<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\SharedAvatarBuilder;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\Sheets\SheetPermissionService;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class KnowledgeSheetController extends Controller
{
    public function __construct(
        protected KnowledgeSheetService $sheetService,
        protected SheetPermissionService $permissionService,
        protected SharedAvatarBuilder $avatarBuilder,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $sheets = $this->sheetService->listForUser($user, $request->only([
            'search', 'folder_id', 'department_id', 'scope',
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
            'columns_schema' => ['nullable', 'array'],
            'workbook_data' => ['nullable'],
            'is_encrypted' => ['nullable', 'boolean'],
            'encryption_mode' => ['nullable', 'string', 'in:none,server_aes_256_gcm,client_passphrase_e2ee'],
            'encryption_metadata' => ['nullable', 'array'],
        ]);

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

        if (! $this->permissionService->canView($user, $sheet)) {
            abort(403, 'You do not have permission to view this sheet.');
        }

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

        if (! $this->permissionService->canEdit($user, $sheet)) {
            abort(403, 'You do not have permission to edit this sheet.');
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['sometimes', 'nullable', 'integer', 'exists:company_document_folders,id'],
            'columns_schema' => ['sometimes', 'array', 'min:1', 'max:40'],
            'workbook_data' => ['sometimes', 'nullable'],
            'rows' => ['sometimes', 'array', 'max:2000'],
        ]);

        try {
            $updated = $this->sheetService->autoSave($sheet, $user, $validated);

            return response()->json([
                'message' => 'Saved.',
                'saved_at' => now()->toISOString(),
                'data' => $this->serializeSheet($updated, $user, true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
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
            'grants' => ['present', 'array'],
            'grants.*.grantee_type' => ['required', 'string', 'in:user,department,role'],
            'grants.*.grantee_id' => ['required', 'integer', 'min:1'],
            'grants.*.can_view' => ['boolean'],
            'grants.*.can_edit' => ['boolean'],
            'grants.*.can_download' => ['boolean'],
            'grants.*.can_manage' => ['boolean'],
        ]);

        if (isset($validated['visibility'])) {
            $sheet->forceFill([
                'visibility' => $validated['visibility'],
                'updated_by' => $user->id,
            ])->save();
        }

        $this->permissionService->syncPermissions($sheet, $validated['grants'] ?? [], $user);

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

        if (! $this->permissionService->canDownload($user, $sheet)) {
            abort(403, 'You do not have download permission for this sheet.');
        }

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
        $base = [
            'uuid' => $sheet->uuid,
            'title' => $sheet->title,
            'description' => $sheet->description,
            'visibility' => $sheet->visibility,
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
                'view' => $this->permissionService->canView($user, $sheet),
                'edit' => $this->permissionService->canEdit($user, $sheet),
                'download' => $this->permissionService->canDownload($user, $sheet),
                'manage' => $this->permissionService->canManage($user, $sheet),
                'share' => $this->permissionService->canShare($user, $sheet),
                'delete' => $this->permissionService->canDelete($user, $sheet),
            ],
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

            if ($base['can']['manage']) {
                $base['permissions'] = $sheet->permissions->map(static fn ($p): array => [
                    'id' => $p->id,
                    'grantee_type' => $p->grantee_type,
                    'grantee_id' => $p->grantee_id,
                    'can_view' => (bool) $p->can_view,
                    'can_edit' => (bool) $p->can_edit,
                    'can_download' => (bool) $p->can_download,
                    'can_manage' => (bool) $p->can_manage,
                    'granted_by_name' => $p->grantedBy?->name ?? 'System',
                    'created_at' => $p->created_at?->toISOString(),
                    'updated_at' => $p->updated_at?->toISOString(),
                ])->values()->all();
            }
        }

        return $base;
    }
}
