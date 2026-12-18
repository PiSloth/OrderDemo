<?php

namespace App\DocumentIntelligence\Conversion;

use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService;
use App\DocumentIntelligence\OnlyOffice\WorkbookToXlsxConverter;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Training\TestQuestion;
use App\Models\User;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

class LiveItemsToStorageMigrationService
{
    public function __construct(
        protected DocumentService $documentService,
        protected WordDocumentService $wordService,
        protected KnowledgeSheetService $sheetService,
        protected OnlyOfficeDocumentService $onlyOfficeService,
        protected WorkbookToXlsxConverter $xlsxConverter,
    ) {}

    /**
     * Convert a MySQL-backed CompanyWordDocument into a storage-backed .docx CompanyDocument.
     *
     * @return array{
     *     type: string,
     *     source_id: int,
     *     source_uuid: string,
     *     target_uuid: ?string,
     *     title: string,
     *     status: string,
     *     file_size_bytes: int,
     *     notes: string
     * }
     */
    public function convertWordDocument(
        CompanyWordDocument $wordDoc,
        bool $dryRun = false,
        bool $keepSource = false,
        ?User $fallbackActor = null,
    ): array {
        $result = [
            'type' => 'docx',
            'source_id' => (int) $wordDoc->id,
            'source_uuid' => (string) $wordDoc->uuid,
            'target_uuid' => null,
            'title' => (string) $wordDoc->title,
            'status' => 'skipped',
            'file_size_bytes' => 0,
            'notes' => '',
        ];

        if ((string) ($wordDoc->encryption_mode ?? EncryptionMetadata::MODE_NONE) === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            $result['notes'] = 'Skipped: client-passphrase E2EE cannot be decrypted server-side';

            return $result;
        }

        try {
            $binary = $this->extractWordDocxBinary($wordDoc);
            if (strlen($binary) < 4 || substr($binary, 0, 2) !== 'PK') {
                throw new RuntimeException('Generated DOCX payload is not a valid ZIP archive.');
            }

            $result['file_size_bytes'] = strlen($binary);

            if ($dryRun) {
                $result['status'] = 'dry_run';
                $result['notes'] = 'Ready to convert to .docx';

                return $result;
            }

            $actor = $wordDoc->owner
                ?: ($wordDoc->created_by ? User::find($wordDoc->created_by) : null)
                ?: $fallbackActor
                ?: User::query()->orderBy('id')->first();

            if (! $actor) {
                throw new RuntimeException('No user available to own migrated document.');
            }

            $wordDoc->loadMissing('permissions');

            $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '_', $wordDoc->title ?: 'document') ?: 'document';
            $tmpPath = tempnam(sys_get_temp_dir(), 'stt_mig_word_') . '.docx';
            file_put_contents($tmpPath, $binary);

            try {
                $uploaded = new UploadedFile(
                    $tmpPath,
                    "{$safeBase}.docx",
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                    UPLOAD_ERR_OK,
                    true,
                );

                $created = DB::transaction(function () use ($wordDoc, $actor, $uploaded, $keepSource): CompanyDocument {
                    $status = $wordDoc->status === 'archived'
                        ? CompanyDocument::STATUS_ARCHIVED
                        : CompanyDocument::STATUS_APPROVED;

                    $doc = $this->documentService->createFileDocument(
                        $actor,
                        [
                            'title' => $wordDoc->title ?: 'Untitled Document',
                            'description' => $wordDoc->description,
                            'folder_id' => $wordDoc->folder_id,
                            'department_id' => $wordDoc->department_id,
                            'owner_id' => $wordDoc->owner_id ?: $actor->id,
                            'visibility' => $wordDoc->visibility ?: CompanyDocument::VISIBILITY_DEPARTMENT,
                            'status' => $status,
                            'ai_enabled' => (bool) $wordDoc->ai_enabled,
                            'live_edit_enabled' => true,
                            'created_by' => $wordDoc->created_by ?: $actor->id,
                            'updated_by' => $wordDoc->updated_by ?: $actor->id,
                            'change_notes' => 'Migrated from Live Word Document to .docx storage',
                        ],
                        $uploaded,
                        (bool) $wordDoc->ai_enabled,
                    );

                    foreach ($wordDoc->permissions as $perm) {
                        CompanyDocumentPermission::updateOrCreate(
                            [
                                'company_document_id' => $doc->id,
                                'grantee_type' => $perm->grantee_type,
                                'grantee_id' => (int) $perm->grantee_id,
                            ],
                            [
                                'can_view' => (bool) ($perm->can_view || $perm->can_edit || $perm->can_manage),
                                'can_download' => (bool) $perm->can_download,
                                'can_summarize' => (bool) ($perm->can_view || $perm->can_edit || $perm->can_manage),
                                'can_manage' => (bool) ($perm->can_manage || $perm->can_edit),
                                'granted_by' => $perm->granted_by ?: $actor->id,
                            ]
                        );
                    }

                    TestQuestion::query()
                        ->where('word_document_id', $wordDoc->id)
                        ->whereNull('company_document_id')
                        ->update(['company_document_id' => $doc->id]);

                    if (! $keepSource) {
                        $wordDoc->delete();
                    }

                    return $doc;
                });
            } finally {
                @unlink($tmpPath);
            }

            $result['target_uuid'] = (string) $created->uuid;
            $result['status'] = 'converted';
            $result['notes'] = $keepSource ? 'Converted (source kept)' : 'Converted & source archived';
        } catch (Throwable $e) {
            $result['status'] = 'failed';
            $result['notes'] = $e->getMessage();
        }

        return $result;
    }

    /**
     * Convert a MySQL-backed CompanyKnowledgeSheet into a storage-backed .xlsx CompanyDocument.
     *
     * @return array{
     *     type: string,
     *     source_id: int,
     *     source_uuid: string,
     *     target_uuid: ?string,
     *     title: string,
     *     status: string,
     *     file_size_bytes: int,
     *     notes: string
     * }
     */
    public function convertKnowledgeSheet(
        CompanyKnowledgeSheet $sheet,
        bool $dryRun = false,
        bool $keepSource = false,
        ?User $fallbackActor = null,
    ): array {
        $result = [
            'type' => 'xlsx',
            'source_id' => (int) $sheet->id,
            'source_uuid' => (string) $sheet->uuid,
            'target_uuid' => null,
            'title' => (string) $sheet->title,
            'status' => 'skipped',
            'file_size_bytes' => 0,
            'notes' => '',
        ];

        if ((string) ($sheet->encryption_mode ?? EncryptionMetadata::MODE_NONE) === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            $result['notes'] = 'Skipped: client-passphrase E2EE cannot be decrypted server-side';

            return $result;
        }

        try {
            $binary = $this->extractSheetXlsxBinary($sheet);
            if (strlen($binary) < 4 || substr($binary, 0, 2) !== 'PK') {
                throw new RuntimeException('Generated XLSX payload is not a valid ZIP archive.');
            }

            $result['file_size_bytes'] = strlen($binary);

            if ($dryRun) {
                $result['status'] = 'dry_run';
                $result['notes'] = 'Ready to convert to .xlsx';

                return $result;
            }

            $actor = $sheet->owner
                ?: ($sheet->created_by ? User::find($sheet->created_by) : null)
                ?: $fallbackActor
                ?: User::query()->orderBy('id')->first();

            if (! $actor) {
                throw new RuntimeException('No user available to own migrated spreadsheet.');
            }

            $sheet->loadMissing('permissions');

            $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '_', $sheet->title ?: 'spreadsheet') ?: 'spreadsheet';
            $tmpPath = tempnam(sys_get_temp_dir(), 'stt_mig_sheet_') . '.xlsx';
            file_put_contents($tmpPath, $binary);

            try {
                $uploaded = new UploadedFile(
                    $tmpPath,
                    "{$safeBase}.xlsx",
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    UPLOAD_ERR_OK,
                    true,
                );

                $created = DB::transaction(function () use ($sheet, $actor, $uploaded, $keepSource): CompanyDocument {
                    $status = $sheet->status === 'archived'
                        ? CompanyDocument::STATUS_ARCHIVED
                        : CompanyDocument::STATUS_APPROVED;

                    $doc = $this->documentService->createFileDocument(
                        $actor,
                        [
                            'title' => $sheet->title ?: 'Untitled Sheet',
                            'description' => $sheet->description,
                            'folder_id' => $sheet->folder_id,
                            'department_id' => $sheet->department_id,
                            'owner_id' => $sheet->owner_id ?: $actor->id,
                            'visibility' => $sheet->visibility ?: CompanyDocument::VISIBILITY_DEPARTMENT,
                            'status' => $status,
                            'ai_enabled' => false,
                            'live_edit_enabled' => true,
                            'created_by' => $sheet->created_by ?: $actor->id,
                            'updated_by' => $sheet->updated_by ?: $actor->id,
                            'change_notes' => 'Migrated from Live Knowledge Sheet to .xlsx storage',
                        ],
                        $uploaded,
                        false,
                    );

                    foreach ($sheet->permissions as $perm) {
                        CompanyDocumentPermission::updateOrCreate(
                            [
                                'company_document_id' => $doc->id,
                                'grantee_type' => $perm->grantee_type,
                                'grantee_id' => (int) $perm->grantee_id,
                            ],
                            [
                                'can_view' => (bool) ($perm->can_view || $perm->can_edit || $perm->can_manage),
                                'can_download' => (bool) $perm->can_download,
                                'can_summarize' => (bool) ($perm->can_view || $perm->can_edit || $perm->can_manage),
                                'can_manage' => (bool) ($perm->can_manage || $perm->can_edit),
                                'granted_by' => $perm->granted_by ?: $actor->id,
                            ]
                        );
                    }

                    if (! $keepSource) {
                        $sheet->delete();
                    }

                    return $doc;
                });
            } finally {
                @unlink($tmpPath);
            }

            $result['target_uuid'] = (string) $created->uuid;
            $result['status'] = 'converted';
            $result['notes'] = $keepSource ? 'Converted (source kept)' : 'Converted & source archived';
        } catch (Throwable $e) {
            $result['status'] = 'failed';
            $result['notes'] = $e->getMessage();
        }

        return $result;
    }

    protected function extractWordDocxBinary(CompanyWordDocument $wordDoc): string
    {
        $disk = (string) config('onlyoffice.storage_disk', 'documents_private');
        if ($wordDoc->onlyoffice_file_path && Storage::disk($disk)->exists($wordDoc->onlyoffice_file_path)) {
            return $this->onlyOfficeService->readWordBinary($wordDoc);
        }

        return $this->wordService->buildDocxBinary($wordDoc);
    }

    protected function extractSheetXlsxBinary(CompanyKnowledgeSheet $sheet): string
    {
        $disk = (string) config('onlyoffice.storage_disk', 'documents_private');
        if ($sheet->onlyoffice_file_path && Storage::disk($disk)->exists($sheet->onlyoffice_file_path)) {
            return $this->onlyOfficeService->readSheetBinary($sheet);
        }

        $workbookData = $this->sheetService->decryptWorkbook($sheet);
        $sheet->loadMissing('rows');
        $plainRows = [];
        foreach ($sheet->rows as $row) {
            $plainRows[] = [
                'cells' => $this->sheetService->decryptRowCells($sheet, $row),
            ];
        }

        return $this->xlsxConverter->convert(
            workbookData: $workbookData,
            columnsSchema: is_array($sheet->columns_schema) ? $sheet->columns_schema : [],
            rows: $plainRows,
            title: $sheet->title ?: 'Sheet 1',
        );
    }
}
