<?php

namespace App\DocumentIntelligence\Sheets;

use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetActivity;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetRow;
use App\Models\Security\DocumentEncryptionKeyGrant;
use App\Models\User;
use App\Security\Encryption\DocumentEncryptionService;
use App\Security\Encryption\DTOs\ClientEncryptedEnvelope;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class KnowledgeSheetService
{
    public function __construct(
        protected SheetPermissionService $permissionService,
        protected DocumentEncryptionService $encryptionService,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return Collection<int, CompanyKnowledgeSheet>
     */
    public function listForUser(User $user, array $filters = []): Collection
    {
        $query = CompanyKnowledgeSheet::query()
            ->with(['department:id,name', 'folder:id,uuid,name', 'owner:id,name,profile_photo_path', 'permissions'])
            ->withCount('rows')
            ->where('status', '!=', 'archived');

        $scope = (string) ($filters['scope'] ?? 'all');
        $folderId = ! empty($filters['folder_id']) ? (int) $filters['folder_id'] : null;
        if (in_array($scope, ['drive', 'shared', 'my_department'], true)) {
            $this->permissionService->scopeByDriveSection($query, $user, $scope, $folderId);
        } else {
            $this->permissionService->scopeViewable($query, $user);
        }

        if (! empty($filters['search'])) {
            $term = trim((string) $filters['search']);
            $query->where(function ($q) use ($term) {
                $q->where('title', 'like', "%{$term}%")
                    ->orWhere('description', 'like', "%{$term}%");
            });
        }

        if (! empty($filters['root_only'])) {
            $query->whereNull('folder_id');
        } elseif (! empty($filters['folder_id'])) {
            $query->where('folder_id', (int) $filters['folder_id']);
        }

        if (! empty($filters['department_id'])) {
            $query->where('department_id', (int) $filters['department_id']);
        }

        return $query->orderByDesc('updated_at')->get();
    }

    /**
     * Create a new live Knowledge Sheet with default or custom columns and 3 starter rows.
     *
     * @param  array<string, mixed>  $data
     */
    public function create(User $user, array $data): CompanyKnowledgeSheet
    {
        $columns = ! empty($data['columns_schema']) && is_array($data['columns_schema'])
            ? $this->normalizeColumns($data['columns_schema'])
            : $this->defaultColumns();

        $requestedMode = isset($data['encryption_mode']) ? (string) $data['encryption_mode'] : null;
        $isClientE2ee = $requestedMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;

        $shouldEncrypt = $isClientE2ee || (array_key_exists('is_encrypted', $data)
            ? (bool) $data['is_encrypted']
            : $this->encryptionService->shouldEncryptNewByDefault());

        return DB::transaction(function () use ($user, $data, $columns, $shouldEncrypt, $isClientE2ee): CompanyKnowledgeSheet {
            $uuid = ! empty($data['uuid']) && Str::isUuid((string) $data['uuid'])
                ? (string) $data['uuid']
                : (string) Str::uuid();
            $encMode = EncryptionMetadata::MODE_NONE;
            $encKeyVer = null;
            $encMeta = null;
            $storedWorkbook = null;

            if ($isClientE2ee) {
                $encMeta = ClientEncryptedEnvelope::validateMetadata(
                    is_array($data['encryption_metadata'] ?? null) ? $data['encryption_metadata'] : []
                );
                if (! empty($data['workbook_data'])) {
                    $wbRaw = is_string($data['workbook_data'])
                        ? $data['workbook_data']
                        : json_encode($data['workbook_data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    ClientEncryptedEnvelope::assertValidEnvelope($wbRaw);
                    $storedWorkbook = $wbRaw;
                }
                $encMode = EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
                $encKeyVer = 'e2ee-v2';
            } elseif ($shouldEncrypt) {
                // Validate key availability up-front & capture metadata
                $probe = $this->encryptionService->encryptArray([], $uuid, 1, 'sheet_row_cells');
                $encMode = $probe['metadata']->mode;
                $encKeyVer = $probe['metadata']->keyVersion;
                $encMeta = $probe['metadata']->toArray();
            }

            $visibility = (string) ($data['visibility'] ?? CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT);
            $generalAccess = isset($data['general_access'])
                ? (string) $data['general_access']
                : CompanyKnowledgeSheet::visibilityToGeneralAccess($visibility);
            $generalAccessRole = isset($data['general_access_role'])
                ? (string) $data['general_access_role']
                : ($generalAccess === CompanyKnowledgeSheet::GENERAL_ACCESS_DEPARTMENT ? 'editor' : 'viewer');

            $sheet = CompanyKnowledgeSheet::create([
                'uuid' => $uuid,
                'title' => trim((string) ($data['title'] ?: 'Untitled Sheet')),
                'description' => isset($data['description']) ? trim((string) $data['description']) : null,
                'folder_id' => $data['folder_id'] ?? null,
                'department_id' => $data['department_id'] ?? $user->department_id,
                'owner_id' => $user->id,
                'visibility' => CompanyKnowledgeSheet::generalAccessToVisibility($generalAccess),
                'general_access' => $generalAccess,
                'general_access_role' => $generalAccessRole,
                'limited_access' => (bool) ($data['limited_access'] ?? false),
                'status' => 'active',
                'columns_schema' => $columns,
                'workbook_data' => $storedWorkbook,
                'is_encrypted' => $shouldEncrypt,
                'encryption_mode' => $encMode,
                'encryption_key_version' => $encKeyVer,
                'encryption_metadata' => $encMeta,
                'ai_enabled' => $shouldEncrypt ? false : (bool) ($data['ai_enabled'] ?? false),
                'created_by' => $user->id,
                'updated_by' => $user->id,
            ]);

            if (! $isClientE2ee) {
                // Create 5 blank starter rows for immediate live entry
                for ($i = 1; $i <= 5; $i++) {
                    $rowCells = $shouldEncrypt
                        ? $this->encryptionService->encryptArray([], $uuid, 1, 'sheet_row_cells')['payload']->toArray()
                        : [];

                    CompanyKnowledgeSheetRow::create([
                        'sheet_id' => $sheet->id,
                        'row_order' => $i,
                        'cells' => $rowCells,
                        'created_by' => $user->id,
                        'updated_by' => $user->id,
                    ]);
                }
            }

            $this->logActivity($sheet, $user, 'created_sheet', null, null, null, null, "Created sheet \"{$sheet->title}\"");

            return $sheet->fresh(['rows', 'department', 'folder', 'owner']);
        });
    }

    public function findByUuidOrFail(string $uuid): CompanyKnowledgeSheet
    {
        return CompanyKnowledgeSheet::query()
            ->with([
                'department:id,name',
                'folder:id,uuid,name',
                'owner:id,name,email',
                'rows',
                'permissions.grantedBy:id,name',
                'activities.user:id,name',
            ])
            ->where('uuid', $uuid)
            ->firstOrFail();
    }

    /**
     * Auto-save metadata, columns, and row changes with cell-level change history tracking.
     *
     * @param  array<string, mixed>  $payload
     */
    public function autoSave(CompanyKnowledgeSheet $sheet, User $user, array $payload): CompanyKnowledgeSheet
    {
        return DB::transaction(function () use ($sheet, $user, $payload): CompanyKnowledgeSheet {
            $metaChanged = false;

            if (isset($payload['title']) && trim((string) $payload['title']) !== '' && trim((string) $payload['title']) !== $sheet->title) {
                $oldTitle = $sheet->title;
                $sheet->title = trim((string) $payload['title']);
                $metaChanged = true;
                $this->logActivity($sheet, $user, 'updated_title', null, null, $oldTitle, $sheet->title, "Renamed sheet to \"{$sheet->title}\"");
            }

            if (array_key_exists('description', $payload)) {
                $sheet->description = $payload['description'] !== null ? trim((string) $payload['description']) : null;
                $metaChanged = true;
            }

            if (array_key_exists('folder_id', $payload)) {
                $newFolderId = $payload['folder_id'] ? (int) $payload['folder_id'] : null;
                if ((int) $sheet->folder_id !== (int) $newFolderId) {
                    $sheet->folder_id = $newFolderId;
                    $metaChanged = true;
                    $this->logActivity($sheet, $user, 'moved_folder', null, null, null, null, 'Moved sheet to another folder');
                }
            }

            if (array_key_exists('workbook_data', $payload) && ($payload['workbook_data'] !== null)) {
                $isClientE2ee = $sheet->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
                if ($isClientE2ee) {
                    $wbRaw = is_string($payload['workbook_data'])
                        ? $payload['workbook_data']
                        : json_encode($payload['workbook_data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    ClientEncryptedEnvelope::assertValidEnvelope($wbRaw);
                    $sheet->workbook_data = $wbRaw;
                    $metaChanged = true;
                    $this->logActivity($sheet, $user, 'updated_workbook', null, null, null, null, 'Updated password-encrypted workbook');
                } elseif (is_array($payload['workbook_data'])) {
                    if ((bool) $sheet->is_encrypted) {
                        $encrypted = $this->encryptionService->encryptArray($payload['workbook_data'], $sheet->uuid, 1, 'sheet_workbook');
                        $sheet->workbook_data = $encrypted['payload']->toJson();
                        $sheet->encryption_mode = $encrypted['metadata']->mode;
                        $sheet->encryption_key_version = $encrypted['metadata']->keyVersion;
                        $sheet->encryption_metadata = $encrypted['metadata']->toArray();
                    } else {
                        $sheet->workbook_data = json_encode($payload['workbook_data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    }
                    $metaChanged = true;
                    $this->logActivity($sheet, $user, 'updated_workbook', null, null, null, null, 'Updated spreadsheet workbook');
                }
            }

            if (isset($payload['columns_schema']) && is_array($payload['columns_schema'])) {
                $normalized = $this->normalizeColumns($payload['columns_schema']);
                if ($normalized !== $sheet->columns_schema) {
                    $sheet->columns_schema = $normalized;
                    $metaChanged = true;
                    $this->logActivity($sheet, $user, 'updated_columns', null, null, null, null, 'Updated table columns (' . count($normalized) . ' columns)');
                }
            }

            if (isset($payload['rows']) && is_array($payload['rows'])) {
                $existingRows = CompanyKnowledgeSheetRow::where('sheet_id', $sheet->id)->get()->keyBy('id');
                $keptIds = [];

                foreach ($payload['rows'] as $index => $rowData) {
                    if (! is_array($rowData)) {
                        continue;
                    }

                    $cells = is_array($rowData['cells'] ?? null) ? $rowData['cells'] : [];
                    $rowId = isset($rowData['id']) && is_numeric($rowData['id']) ? (int) $rowData['id'] : null;

                    if ($rowId && $existingRows->has($rowId)) {
                        /** @var CompanyKnowledgeSheetRow $row */
                        $row = $existingRows->get($rowId);
                        $oldCells = $this->decryptRowCells($sheet, $row);

                        if ($oldCells != $cells || (int) $row->row_order !== ($index + 1)) {
                            $this->logCellDiffs($sheet, $user, $row->id, $oldCells, $cells);
                            $storedCells = (bool) $sheet->is_encrypted
                                ? $this->encryptionService->encryptArray($cells, $sheet->uuid, 1, 'sheet_row_cells')['payload']->toArray()
                                : $cells;
                            $row->forceFill([
                                'row_order' => $index + 1,
                                'cells' => $storedCells,
                                'updated_by' => $user->id,
                            ])->save();
                            $metaChanged = true;
                        }
                        $keptIds[] = $row->id;
                    } else {
                        $storedCells = (bool) $sheet->is_encrypted
                            ? $this->encryptionService->encryptArray($cells, $sheet->uuid, 1, 'sheet_row_cells')['payload']->toArray()
                            : $cells;
                        $created = CompanyKnowledgeSheetRow::create([
                            'sheet_id' => $sheet->id,
                            'row_order' => $index + 1,
                            'cells' => $storedCells,
                            'created_by' => $user->id,
                            'updated_by' => $user->id,
                        ]);
                        $keptIds[] = $created->id;
                        $metaChanged = true;
                        $this->logActivity($sheet, $user, 'added_row', $created->id, null, null, null, 'Added row #' . ($index + 1));
                    }
                }

                // Delete removed rows
                $toDelete = $existingRows->keys()->diff($keptIds);
                if ($toDelete->isNotEmpty()) {
                    CompanyKnowledgeSheetRow::where('sheet_id', $sheet->id)
                        ->whereIn('id', $toDelete->all())
                        ->delete();
                    $metaChanged = true;
                    $this->logActivity($sheet, $user, 'deleted_row', null, null, null, null, 'Deleted ' . $toDelete->count() . ' row(s)');
                }
            }

            if ($metaChanged) {
                $sheet->updated_by = $user->id;
                $sheet->touch();
                $sheet->save();
            }

            return $this->findByUuidOrFail($sheet->uuid);
        });
    }

    /**
     * Atomically toggle or migrate encryption on an existing Live Knowledge Sheet.
     *
     * @param  array<string, mixed>|null  $encryptionMetadata
     */
    public function setEncryption(
        CompanyKnowledgeSheet $sheet,
        User $user,
        bool $encrypt,
        ?string $targetMode = null,
        mixed $submittedWorkbook = null,
        ?array $encryptionMetadata = null,
        bool $confirmed = false,
    ): CompanyKnowledgeSheet {
        $currentMode = (string) ($sheet->encryption_mode ?? EncryptionMetadata::MODE_NONE);
        $resolvedMode = $targetMode ?? ($encrypt ? EncryptionMetadata::MODE_SERVER_AES_256_GCM : EncryptionMetadata::MODE_NONE);

        if ($currentMode === $resolvedMode && $resolvedMode !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return $this->findByUuidOrFail($sheet->uuid);
        }

        // Legacy Method 1 safety: require explicit confirmation to upgrade to client_passphrase_e2ee
        if ($currentMode === EncryptionMetadata::MODE_SERVER_AES_256_GCM && $resolvedMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE && ! $confirmed) {
            throw new EncryptionException('CONFIRMATION_REQUIRED', 'Explicit confirmation is required to upgrade legacy server encryption to password-protected E2EE.');
        }

        return DB::transaction(function () use ($sheet, $user, $currentMode, $resolvedMode, $submittedWorkbook, $encryptionMetadata): CompanyKnowledgeSheet {
            if ($resolvedMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
                $wbRaw = is_string($submittedWorkbook)
                    ? $submittedWorkbook
                    : (is_array($submittedWorkbook) ? json_encode($submittedWorkbook, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null);
                ClientEncryptedEnvelope::assertValidEnvelope($wbRaw);
                $validMeta = ClientEncryptedEnvelope::validateMetadata($encryptionMetadata ?? []);

                // Clear legacy plaintext/server-encrypted rows so no unencrypted cell copies linger
                CompanyKnowledgeSheetRow::query()->where('sheet_id', $sheet->id)->delete();

                $sheet->workbook_data = (string) $wbRaw;
                $sheet->is_encrypted = true;
                $sheet->encryption_mode = EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
                $sheet->encryption_key_version = 'e2ee-v2';
                $sheet->encryption_metadata = $validMeta;
                $sheet->ai_enabled = false;
                $summary = $currentMode === EncryptionMetadata::MODE_SERVER_AES_256_GCM
                    ? 'Upgraded from server encryption to password-protected E2EE'
                    : 'Enabled password-protected E2EE';
            } elseif ($resolvedMode === EncryptionMetadata::MODE_SERVER_AES_256_GCM) {
                $plainWorkbook = $this->decryptWorkbook($sheet);
                $rows = CompanyKnowledgeSheetRow::query()->where('sheet_id', $sheet->id)->orderBy('id')->get();
                $plainRows = [];
                foreach ($rows as $row) {
                    $plainRows[$row->id] = $this->decryptRowCells($sheet, $row);
                }

                $latestMeta = null;
                if (is_array($plainWorkbook)) {
                    $encWb = $this->encryptionService->encryptArray($plainWorkbook, $sheet->uuid, 1, 'sheet_workbook');
                    $sheet->workbook_data = $encWb['payload']->toJson();
                    $latestMeta = $encWb['metadata'];
                }
                foreach ($rows as $row) {
                    $encRow = $this->encryptionService->encryptArray($plainRows[$row->id] ?? [], $sheet->uuid, 1, 'sheet_row_cells');
                    $row->update(['cells' => $encRow['payload']->toArray()]);
                    $latestMeta = $latestMeta ?? $encRow['metadata'];
                }
                if ($latestMeta === null) {
                    $latestMeta = $this->encryptionService->encryptArray([], $sheet->uuid, 1, 'sheet_row_cells')['metadata'];
                }

                $sheet->is_encrypted = true;
                $sheet->encryption_mode = $latestMeta->mode;
                $sheet->encryption_key_version = $latestMeta->keyVersion;
                $sheet->encryption_metadata = $latestMeta->toArray();
                $sheet->ai_enabled = false;
                $summary = 'Enabled AES-256-GCM encryption at rest';
            } else {
                // Switching to unencrypted ('none')
                if ($currentMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
                    if ($submittedWorkbook === null) {
                        throw new EncryptionException('DECRYPTED_CONTENT_REQUIRED', 'Decrypted workbook data is required to disable password-protected encryption.');
                    }
                    $sheet->workbook_data = is_array($submittedWorkbook)
                        ? json_encode($submittedWorkbook, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                        : (is_string($submittedWorkbook) ? $submittedWorkbook : null);
                } else {
                    $plainWorkbook = $this->decryptWorkbook($sheet);
                    $rows = CompanyKnowledgeSheetRow::query()->where('sheet_id', $sheet->id)->orderBy('id')->get();
                    foreach ($rows as $row) {
                        $row->update(['cells' => $this->decryptRowCells($sheet, $row)]);
                    }
                    $sheet->workbook_data = is_array($plainWorkbook)
                        ? json_encode($plainWorkbook, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                        : null;
                }

                $sheet->is_encrypted = false;
                $sheet->encryption_mode = EncryptionMetadata::MODE_NONE;
                $sheet->encryption_key_version = null;
                $sheet->encryption_metadata = null;

                // Clean up any collaborator E2EE key grants when encryption is disabled
                DocumentEncryptionKeyGrant::query()
                    ->where('target_type', DocumentEncryptionKeyGrant::TARGET_SHEET)
                    ->where('target_id', $sheet->id)
                    ->delete();

                $summary = $currentMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE
                    ? 'Disabled password-protected E2EE'
                    : 'Disabled encryption at rest';
            }

            $sheet->updated_by = $user->id;
            $sheet->touch();
            $sheet->save();

            $this->logActivity($sheet, $user, 'updated_encryption', null, null, null, null, $summary);

            return $this->findByUuidOrFail($sheet->uuid);
        });
    }

    /**
     * @return array<string, mixed>|null
     */
    public function decryptWorkbook(CompanyKnowledgeSheet $sheet): ?array
    {
        // Method 2 (client_passphrase_e2ee): server never decrypts; return raw JSON envelope array to browser
        if ($sheet->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            if (! is_string($sheet->workbook_data) || $sheet->workbook_data === '') {
                return null;
            }
            $decoded = json_decode($sheet->workbook_data, true);
            return is_array($decoded) ? $decoded : null;
        }

        return $this->encryptionService->decryptArray(
            storedValue: $sheet->workbook_data,
            documentUuid: $sheet->uuid,
            versionId: 1,
            contentType: 'sheet_workbook',
            requireEncrypted: (bool) $sheet->is_encrypted && $sheet->workbook_data !== null && $sheet->workbook_data !== '',
        );
    }

    /**
     * @return array<string, mixed>
     */
    public function decryptRowCells(CompanyKnowledgeSheet $sheet, CompanyKnowledgeSheetRow $row): array
    {
        if ($sheet->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return is_array($row->cells) ? $row->cells : [];
        }

        $decrypted = $this->encryptionService->decryptArray(
            storedValue: $row->cells,
            documentUuid: $sheet->uuid,
            versionId: 1,
            contentType: 'sheet_row_cells',
            requireEncrypted: (bool) $sheet->is_encrypted,
        );
        return is_array($decrypted) ? $decrypted : [];
    }

    /**
     * @param  array<string, mixed>  $oldCells
     * @param  array<string, mixed>  $newCells
     */
    protected function logCellDiffs(CompanyKnowledgeSheet $sheet, User $user, int $rowId, array $oldCells, array $newCells): void
    {
        $allKeys = array_unique(array_merge(array_keys($oldCells), array_keys($newCells)));
        $logged = 0;
        $isEncrypted = (bool) $sheet->is_encrypted;

        foreach ($allKeys as $key) {
            $oldVal = $oldCells[$key] ?? null;
            $newVal = $newCells[$key] ?? null;
            if ((string) $oldVal === (string) $newVal) {
                continue;
            }

            // Requirement 4: Never record plaintext old_value/new_value/summary for encrypted sheets
            $this->logActivity(
                $sheet,
                $user,
                'updated_cell',
                $rowId,
                (string) $key,
                $isEncrypted ? null : ($oldVal !== null ? Str::limit((string) $oldVal, 200) : null),
                $isEncrypted ? null : ($newVal !== null ? Str::limit((string) $newVal, 200) : null),
                $isEncrypted
                    ? "Updated encrypted cell ({$key})"
                    : "Updated {$key}: " . Str::limit((string) ($newVal ?? 'empty'), 60)
            );

            $logged++;
            if ($logged >= 15) {
                break; // Guard against massive paste storms flooding activity table
            }
        }
    }

    protected function logActivity(
        CompanyKnowledgeSheet $sheet,
        User $user,
        string $action,
        ?int $rowId,
        ?string $columnKey,
        ?string $oldValue,
        ?string $newValue,
        string $summary
    ): void {
        CompanyKnowledgeSheetActivity::create([
            'sheet_id' => $sheet->id,
            'user_id' => $user->id,
            'action' => $action,
            'row_id' => $rowId,
            'column_key' => $columnKey,
            'old_value' => $oldValue,
            'new_value' => $newValue,
            'summary' => Str::limit($summary, 255, ''),
            'created_at' => now(),
        ]);
    }

    /**
     * @param  array<int, array<string, mixed>>  $rawColumns
     * @return array<int, array<string, mixed>>
     */
    protected function normalizeColumns(array $rawColumns): array
    {
        $allowedTypes = ['text', 'number', 'currency', 'date', 'select', 'formula'];
        $normalized = [];

        foreach ($rawColumns as $idx => $col) {
            if (! is_array($col)) {
                continue;
            }

            $label = trim((string) ($col['label'] ?? ('Column ' . ($idx + 1))));
            $key = trim((string) ($col['key'] ?? Str::snake($label)));
            $key = preg_replace('/[^a-zA-Z0-9_]/', '_', $key) ?: ('col_' . ($idx + 1));
            $type = in_array($col['type'] ?? 'text', $allowedTypes, true) ? (string) $col['type'] : 'text';

            $normalized[] = [
                'key' => $key,
                'label' => $label,
                'type' => $type,
                'width' => max(90, min(420, (int) ($col['width'] ?? 160))),
                'options' => is_array($col['options'] ?? null) ? array_values($col['options']) : [],
                'formula' => isset($col['formula']) ? trim((string) $col['formula']) : null,
            ];
        }

        return $normalized !== [] ? $normalized : $this->defaultColumns();
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function defaultColumns(): array
    {
        return [
            ['key' => 'date', 'label' => 'Date', 'type' => 'date', 'width' => 140, 'options' => [], 'formula' => null],
            ['key' => 'item', 'label' => 'Item / Task', 'type' => 'text', 'width' => 240, 'options' => [], 'formula' => null],
            ['key' => 'qty', 'label' => 'Qty', 'type' => 'number', 'width' => 110, 'options' => [], 'formula' => null],
            ['key' => 'unit_price', 'label' => 'Unit Price', 'type' => 'currency', 'width' => 140, 'options' => [], 'formula' => null],
            ['key' => 'total', 'label' => 'Total', 'type' => 'formula', 'width' => 140, 'options' => [], 'formula' => '=qty * unit_price'],
            ['key' => 'status', 'label' => 'Status', 'type' => 'select', 'width' => 140, 'options' => ['Pending', 'In Progress', 'Completed'], 'formula' => null],
            ['key' => 'notes', 'label' => 'Notes', 'type' => 'text', 'width' => 220, 'options' => [], 'formula' => null],
        ];
    }
}
