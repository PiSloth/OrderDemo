<?php

namespace App\DocumentIntelligence\OnlyOffice;

use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Ingestion\Extractors\DocxExtractor;
use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetActivity;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentActivity;
use App\Models\User;
use App\Security\Encryption\DocumentEncryptionService;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use RuntimeException;

class OnlyOfficeDocumentService
{
    public const TYPE_WORD = 'word';

    public const TYPE_SHEET = 'sheet';

    public const TYPE_DOCUMENT = 'document';

    /** @var array<string, list<string>> */
    public const UPLOADED_DOCUMENT_TYPES = [
        'word' => ['docx', 'doc', 'odt', 'rtf', 'txt'],
        'cell' => ['xlsx', 'xls', 'ods', 'csv'],
        'slide' => ['pptx', 'ppt', 'odp'],
        'pdf' => ['pdf'],
    ];

    /** @var list<string> */
    public const UPLOADED_EDITABLE_EXTENSIONS = ['docx', 'xlsx', 'pptx'];

    public function __construct(
        protected OnlyOfficeJwtService $jwtService,
        protected WordDocumentService $wordService,
        protected KnowledgeSheetService $sheetService,
        protected DocumentVersionService $documentVersionService,
        protected WorkbookToXlsxConverter $xlsxConverter,
        protected DocumentEncryptionService $encryptionService,
        protected DocxExtractor $docxExtractor,
    ) {}

    public function isEnabled(): bool
    {
        return (bool) config('onlyoffice.enabled', false)
            && trim((string) config('onlyoffice.url', '')) !== '';
    }

    public function documentServerUrl(): string
    {
        return rtrim((string) config('onlyoffice.url', ''), '/');
    }

    public function canUseForWord(CompanyWordDocument $doc): bool
    {
        return $this->isEnabled()
            && (string) ($doc->encryption_mode ?? EncryptionMetadata::MODE_NONE) !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
    }

    public function canUseForSheet(CompanyKnowledgeSheet $sheet): bool
    {
        return $this->isEnabled()
            && (string) ($sheet->encryption_mode ?? EncryptionMetadata::MODE_NONE) !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
    }

    public function resolveUploadedDocumentType(string $extension): ?string
    {
        $ext = strtolower(trim($extension));
        foreach (self::UPLOADED_DOCUMENT_TYPES as $docType => $extensions) {
            if (in_array($ext, $extensions, true)) {
                return $docType;
            }
        }

        return null;
    }

    public function canEditDocumentExtension(string $extension): bool
    {
        return in_array(strtolower(trim($extension)), self::UPLOADED_EDITABLE_EXTENSIONS, true);
    }

    public function canUseForDocument(CompanyDocument $doc): bool
    {
        if (! $this->isEnabled()) {
            return false;
        }

        $rev = $doc->currentRevision;
        if (! $rev || ! $rev->storage_path) {
            return false;
        }

        if ($this->resolveUploadedDocumentType((string) $rev->file_extension) === null) {
            return false;
        }

        $disk = $rev->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');

        return Storage::disk($disk)->exists($rev->storage_path);
    }

    public function buildDocumentKey(string $type, string $uuid, int $revision, ?string $viewVersion = null): string
    {
        $rev = max(1, $revision);

        // Editors share the exact same key per revision for real-time co-editing.
        // View-only sessions append the latest updated_at timestamp so reloading after
        // a force-save (status=6) always fetches the newest binary instead of a cached copy.
        if ($viewVersion !== null && $viewVersion !== '') {
            return "{$type}_{$uuid}_r{$rev}_v{$viewVersion}";
        }

        // OnlyOffice key must be <= 128 chars using [0-9a-zA-Z-._=]
        return "{$type}_{$uuid}_r{$rev}";
    }

    /**
     * Ensure a backing .docx file exists on private storage for the Live Word Document.
     */
    public function ensureWordFileExists(CompanyWordDocument $doc): string
    {
        $disk = $this->storageDisk();
        $path = $doc->onlyoffice_file_path ?: "onlyoffice/word/{$doc->uuid}.docx";

        if (! Storage::disk($disk)->exists($path)) {
            $binary = $this->wordService->buildDocxBinary($doc);
            $this->writeBinary($disk, $path, $binary, $doc->uuid, $this->isServerEncrypted($doc), 'onlyoffice_docx');
        }

        if ($doc->onlyoffice_file_path !== $path) {
            $doc->forceFill([
                'onlyoffice_file_path' => $path,
                'onlyoffice_revision' => max(1, (int) ($doc->onlyoffice_revision ?? 1)),
            ])->save();
        }

        return $path;
    }

    /**
     * Ensure a backing .xlsx file exists on private storage for the Live Knowledge Sheet.
     */
    public function ensureSheetFileExists(CompanyKnowledgeSheet $sheet): string
    {
        $disk = $this->storageDisk();
        $path = $sheet->onlyoffice_file_path ?: "onlyoffice/sheets/{$sheet->uuid}.xlsx";

        if (! Storage::disk($disk)->exists($path)) {
            $workbookData = $this->sheetService->decryptWorkbook($sheet);
            $sheet->loadMissing('rows');
            $plainRows = [];
            foreach ($sheet->rows as $row) {
                $plainRows[] = [
                    'cells' => $this->sheetService->decryptRowCells($sheet, $row),
                ];
            }

            $binary = $this->xlsxConverter->convert(
                workbookData: $workbookData,
                columnsSchema: is_array($sheet->columns_schema) ? $sheet->columns_schema : [],
                rows: $plainRows,
                title: $sheet->title ?: 'Sheet 1',
            );

            $this->writeBinary($disk, $path, $binary, $sheet->uuid, $this->isServerEncrypted($sheet), 'onlyoffice_xlsx');
        }

        if ($sheet->onlyoffice_file_path !== $path) {
            $sheet->forceFill([
                'onlyoffice_file_path' => $path,
                'onlyoffice_revision' => max(1, (int) ($sheet->onlyoffice_revision ?? 1)),
            ])->save();
        }

        return $path;
    }

    /**
     * Read decrypted binary for streaming to OnlyOffice or user download.
     */
    public function readWordBinary(CompanyWordDocument $doc): string
    {
        $path = $this->ensureWordFileExists($doc);

        return $this->readBinary($this->storageDisk(), $path, $doc->uuid, $this->isServerEncrypted($doc), 'onlyoffice_docx');
    }

    /**
     * Read decrypted binary for streaming to OnlyOffice or user download.
     */
    public function readSheetBinary(CompanyKnowledgeSheet $sheet): string
    {
        $path = $this->ensureSheetFileExists($sheet);

        return $this->readBinary($this->storageDisk(), $path, $sheet->uuid, $this->isServerEncrypted($sheet), 'onlyoffice_xlsx');
    }

    /**
     * Read raw binary and metadata for an uploaded CompanyDocument's current revision.
     *
     * @return array{binary: string, filename: string, mime: string, extension: string}
     */
    public function readUploadedDocumentFile(CompanyDocument $doc): array
    {
        $rev = $doc->currentRevision;
        if (! $rev || ! $rev->storage_path) {
            throw new RuntimeException('Uploaded document file revision not found.');
        }

        $disk = $rev->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');
        if (! Storage::disk($disk)->exists($rev->storage_path)) {
            throw new RuntimeException('Uploaded document binary is missing from private storage.');
        }

        $ext = strtolower((string) $rev->file_extension);
        $binary = (string) Storage::disk($disk)->get($rev->storage_path);
        $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '_', $doc->title ?: 'document') ?: 'document';
        $filename = $rev->original_filename ?: "{$safeBase}.{$ext}";
        $mime = $rev->mime_type ?: $this->mimeTypeForExtension($ext);

        return [
            'binary' => $binary,
            'filename' => $filename,
            'mime' => $mime,
            'extension' => $ext,
        ];
    }

    /**
     * Build the full DocsAPI.DocEditor configuration array (including JWT token when configured).
     *
     * @return array<string, mixed>
     */
    public function buildWordEditorConfig(
        CompanyWordDocument $doc,
        User $user,
        bool $canEdit,
        bool $canDownload,
        bool $canComment = false,
        array $granularPermissions = [],
    ): array {
        $this->ensureWordFileExists($doc);
        $revision = max(1, (int) ($doc->onlyoffice_revision ?? 1));
        $interactive = $canEdit || $canComment
            || (bool) ($granularPermissions['review'] ?? false)
            || (bool) ($granularPermissions['fill_forms'] ?? false);
        $viewVersion = ! $interactive ? (string) ($doc->updated_at?->timestamp ?? 0) : null;
        $key = $this->buildDocumentKey(self::TYPE_WORD, $doc->uuid, $revision, $viewVersion);

        return $this->buildConfigPayload(
            type: self::TYPE_WORD,
            uuid: $doc->uuid,
            title: $this->ensureExtension($doc->title ?: 'Untitled Document', 'docx'),
            fileType: 'docx',
            documentType: 'word',
            documentKey: $key,
            user: $user,
            canEdit: $canEdit,
            canDownload: $canDownload,
            canComment: $canComment,
            granularPermissions: $granularPermissions,
        );
    }

    /**
     * Build the full DocsAPI.DocEditor configuration array for a Live Knowledge Sheet.
     *
     * @return array<string, mixed>
     */
    public function buildSheetEditorConfig(
        CompanyKnowledgeSheet $sheet,
        User $user,
        bool $canEdit,
        bool $canDownload,
        bool $canComment = false,
        array $granularPermissions = [],
    ): array {
        $this->ensureSheetFileExists($sheet);
        $revision = max(1, (int) ($sheet->onlyoffice_revision ?? 1));
        $interactive = $canEdit || $canComment
            || (bool) ($granularPermissions['review'] ?? false)
            || (bool) ($granularPermissions['fill_forms'] ?? false);
        $viewVersion = ! $interactive ? (string) ($sheet->updated_at?->timestamp ?? 0) : null;
        $key = $this->buildDocumentKey(self::TYPE_SHEET, $sheet->uuid, $revision, $viewVersion);

        return $this->buildConfigPayload(
            type: self::TYPE_SHEET,
            uuid: $sheet->uuid,
            title: $this->ensureExtension($sheet->title ?: 'Untitled Sheet', 'xlsx'),
            fileType: 'xlsx',
            documentType: 'cell',
            documentKey: $key,
            user: $user,
            canEdit: $canEdit,
            canDownload: $canDownload,
            canComment: $canComment,
            granularPermissions: $granularPermissions,
        );
    }

    /**
     * Build the full DocsAPI.DocEditor configuration array for an uploaded CompanyDocument.
     *
     * @return array<string, mixed>
     */
    public function buildUploadedDocumentEditorConfig(
        CompanyDocument $doc,
        User $user,
        bool $canEdit,
        bool $canDownload,
        bool $canComment = false,
        array $granularPermissions = [],
    ): array {
        $rev = $doc->currentRevision;
        if (! $rev) {
            throw new RuntimeException('Document has no current file revision.');
        }

        $ext = strtolower((string) $rev->file_extension);
        $documentType = $this->resolveUploadedDocumentType($ext);
        if ($documentType === null) {
            throw new RuntimeException("Unsupported OnlyOffice file extension [.{$ext}].");
        }

        $effectiveCanEdit = $canEdit && $this->canEditDocumentExtension($ext);
        $effectiveCanComment = $canComment && $this->canEditDocumentExtension($ext);
        $docVersion = max(1, (int) ($rev->version ?? 1));
        $ooRevision = max(1, (int) ($doc->onlyoffice_revision ?? 1));
        $interactive = $effectiveCanEdit || $effectiveCanComment
            || (bool) ($granularPermissions['review'] ?? false)
            || (bool) ($granularPermissions['fill_forms'] ?? false);
        $viewVersion = ! $interactive ? (string) ($doc->updated_at?->timestamp ?? 0) : null;
        $key = $this->buildUploadedDocumentKey($doc->uuid, $docVersion, $ooRevision, $viewVersion);

        return $this->buildConfigPayload(
            type: self::TYPE_DOCUMENT,
            uuid: $doc->uuid,
            title: $this->ensureExtension($doc->title ?: ($rev->original_filename ?: 'Untitled Document'), $ext),
            fileType: $ext,
            documentType: $documentType,
            documentKey: $key,
            user: $user,
            canEdit: $effectiveCanEdit,
            canDownload: $canDownload,
            canComment: $effectiveCanComment,
            granularPermissions: $granularPermissions,
        );
    }

    public function buildUploadedDocumentKey(
        string $uuid,
        int $version,
        int $ooRevision,
        ?string $viewVersion = null,
    ): string {
        $v = max(1, $version);
        $r = max(1, $ooRevision);

        if ($viewVersion !== null && $viewVersion !== '') {
            return "doc_{$uuid}_v{$v}_r{$r}_t{$viewVersion}";
        }

        return "doc_{$uuid}_v{$v}_r{$r}";
    }

    /**
     * Download the saved document from OnlyOffice and persist it back to private storage.
     */
    public function saveWordFromCallback(
        CompanyWordDocument $doc,
        string $downloadUrl,
        ?int $actorUserId,
        bool $isForceSave = false,
    ): void {
        $binary = $this->downloadFromOnlyOffice($downloadUrl);
        $disk = $this->storageDisk();
        $path = $doc->onlyoffice_file_path ?: "onlyoffice/word/{$doc->uuid}.docx";

        $this->writeBinary($disk, $path, $binary, $doc->uuid, $this->isServerEncrypted($doc), 'onlyoffice_docx');

        $updates = [
            'onlyoffice_file_path' => $path,
            'updated_by' => $actorUserId ?: $doc->updated_by,
        ];

        // Only bump the document key revision on final save (status 2), never mid-session force-save (status 6)
        if (! $isForceSave) {
            $updates['onlyoffice_revision'] = max(1, (int) ($doc->onlyoffice_revision ?? 1)) + 1;
        }

        // Keep plain text & word count in sync for unencrypted docs (search & UI stats)
        if (! (bool) $doc->is_encrypted) {
            $extractedText = $this->extractDocxTextSafe($binary);
            if ($extractedText !== null) {
                $updates['content_text'] = $extractedText;
                $updates['word_count'] = $this->countWords($extractedText);
            }
        }

        $doc->forceFill($updates);
        $doc->touch();
        $doc->save();

        if ($actorUserId) {
            $recentEdit = CompanyWordDocumentActivity::query()
                ->where('word_document_id', $doc->id)
                ->where('user_id', $actorUserId)
                ->where('action', 'edited_content')
                ->where('created_at', '>=', now()->subMinutes(3))
                ->exists();

            if (! $recentEdit) {
                CompanyWordDocumentActivity::create([
                    'word_document_id' => $doc->id,
                    'user_id' => $actorUserId,
                    'action' => 'edited_content',
                    'summary' => $isForceSave ? 'Saved document in OnlyOffice' : 'Updated document in OnlyOffice',
                    'created_at' => now(),
                ]);
            }
        }
    }

    /**
     * Download the saved spreadsheet from OnlyOffice and persist it back to private storage.
     */
    public function saveSheetFromCallback(
        CompanyKnowledgeSheet $sheet,
        string $downloadUrl,
        ?int $actorUserId,
        bool $isForceSave = false,
    ): void {
        $binary = $this->downloadFromOnlyOffice($downloadUrl);
        $disk = $this->storageDisk();
        $path = $sheet->onlyoffice_file_path ?: "onlyoffice/sheets/{$sheet->uuid}.xlsx";

        $this->writeBinary($disk, $path, $binary, $sheet->uuid, $this->isServerEncrypted($sheet), 'onlyoffice_xlsx');

        $updates = [
            'onlyoffice_file_path' => $path,
            'updated_by' => $actorUserId ?: $sheet->updated_by,
        ];

        if (! $isForceSave) {
            $updates['onlyoffice_revision'] = max(1, (int) ($sheet->onlyoffice_revision ?? 1)) + 1;
        }

        $sheet->forceFill($updates);
        $sheet->touch();
        $sheet->save();

        if ($actorUserId) {
            $recentEdit = CompanyKnowledgeSheetActivity::query()
                ->where('sheet_id', $sheet->id)
                ->where('user_id', $actorUserId)
                ->where('action', 'updated_workbook')
                ->where('created_at', '>=', now()->subMinutes(3))
                ->exists();

            if (! $recentEdit) {
                CompanyKnowledgeSheetActivity::create([
                    'sheet_id' => $sheet->id,
                    'user_id' => $actorUserId,
                    'action' => 'updated_workbook',
                    'row_id' => null,
                    'column_key' => null,
                    'old_value' => null,
                    'new_value' => null,
                    'summary' => $isForceSave ? 'Saved spreadsheet in OnlyOffice' : 'Updated spreadsheet in OnlyOffice',
                    'created_at' => now(),
                ]);
            }
        }
    }

    public function bumpWordRevision(CompanyWordDocument $doc): void
    {
        $doc->forceFill([
            'onlyoffice_revision' => max(1, (int) ($doc->onlyoffice_revision ?? 1)) + 1,
        ])->save();
    }

    public function bumpSheetRevision(CompanyKnowledgeSheet $sheet): void
    {
        $sheet->forceFill([
            'onlyoffice_revision' => max(1, (int) ($sheet->onlyoffice_revision ?? 1)) + 1,
        ])->save();
    }

    /**
     * Download the saved uploaded file from OnlyOffice and persist it back to private storage.
     * - Force-save (status=6): updates current revision binary in-place without breaking active co-editing key.
     * - Final save (status=2): creates a new CompanyDocumentRevision and bumps onlyoffice_revision.
     */
    public function saveDocumentFromCallback(
        CompanyDocument $doc,
        string $downloadUrl,
        ?int $actorUserId,
        bool $isForceSave = false,
    ): void {
        $rev = $doc->currentRevision;
        if (! $rev) {
            throw new RuntimeException('Uploaded document has no current revision to save.');
        }

        $ext = strtolower((string) $rev->file_extension);
        if (! $this->canEditDocumentExtension($ext)) {
            throw new RuntimeException("Uploaded file extension [.{$ext}] is read-only in OnlyOffice.");
        }

        $binary = $this->downloadFromOnlyOffice($downloadUrl);
        $disk = $rev->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');

        if ($isForceSave) {
            if (! $rev->storage_path) {
                throw new RuntimeException('Current revision has no storage path.');
            }

            Storage::disk($disk)->put($rev->storage_path, $binary);

            $rev->forceFill([
                'file_size_bytes' => strlen($binary),
                'file_hash_sha256' => hash('sha256', $binary),
                'edited_by' => $actorUserId ?: $rev->edited_by,
            ])->save();

            CompanyDocument::withoutSyncingToSearch(function () use ($doc, $actorUserId): void {
                $doc->forceFill([
                    'updated_by' => $actorUserId ?: $doc->updated_by,
                ]);
                $doc->touch();
                $doc->save();
            });

            return;
        }

        $actor = ($actorUserId ? User::find($actorUserId) : null)
            ?: $doc->owner
            ?: $doc->author
            ?: User::query()->orderBy('id')->first();

        if (! $actor) {
            throw new RuntimeException('Unable to resolve user for OnlyOffice document save.');
        }

        $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '_', $doc->title ?: 'document') ?: 'document';
        $originalName = $rev->original_filename ?: "{$safeBase}.{$ext}";
        $mime = $rev->mime_type ?: $this->mimeTypeForExtension($ext);

        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_oo_doc_') . '.' . $ext;
        file_put_contents($tmpPath, $binary);

        try {
            $uploaded = new UploadedFile(
                $tmpPath,
                $originalName,
                $mime,
                UPLOAD_ERR_OK,
                true,
            );

            $this->documentVersionService->uploadNewVersion(
                document: $doc,
                file: $uploaded,
                actor: $actor,
                status: $doc->status,
                changeNotes: 'Edited live in OnlyOffice',
                dispatchIndexing: (bool) $doc->ai_enabled,
            );
        } finally {
            @unlink($tmpPath);
        }

        CompanyDocument::withoutSyncingToSearch(function () use ($doc): void {
            $doc->refresh();
            $doc->forceFill([
                'onlyoffice_revision' => max(1, (int) ($doc->onlyoffice_revision ?? 1)) + 1,
            ])->save();
        });
    }

    public function bumpDocumentRevision(CompanyDocument $doc): void
    {
        CompanyDocument::withoutSyncingToSearch(function () use ($doc): void {
            $doc->forceFill([
                'onlyoffice_revision' => max(1, (int) ($doc->onlyoffice_revision ?? 1)) + 1,
            ])->save();
        });

        // If AI indexing is enabled, ensure any force-saved changes get re-indexed after editors close
        $rev = $doc->currentRevision;
        if (
            (bool) $doc->ai_enabled
            && $rev
            && in_array(strtolower((string) $rev->file_extension), (array) config('document_intelligence.ai_extractable_extensions', ['pdf', 'docx', 'txt']), true)
            && class_exists(ProcessDocumentVersionJob::class)
        ) {
            $rev->forceFill([
                'indexing_status' => CompanyDocumentRevision::INDEXING_PENDING,
                'indexing_error' => null,
            ])->save();
            ProcessDocumentVersionJob::dispatch($rev->id);
        }
    }

    protected function mimeTypeForExtension(string $extension): string
    {
        return match (strtolower($extension)) {
            'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'doc' => 'application/msword',
            'odt' => 'application/vnd.oasis.opendocument.text',
            'rtf' => 'application/rtf',
            'txt' => 'text/plain',
            'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'xls' => 'application/vnd.ms-excel',
            'ods' => 'application/vnd.oasis.opendocument.spreadsheet',
            'csv' => 'text/csv',
            'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'ppt' => 'application/vnd.ms-powerpoint',
            'odp' => 'application/vnd.oasis.opendocument.presentation',
            'pdf' => 'application/pdf',
            default => 'application/octet-stream',
        };
    }

    /**
     * @return array<string, mixed>
     */
    protected function buildConfigPayload(
        string $type,
        string $uuid,
        string $title,
        string $fileType,
        string $documentType,
        string $documentKey,
        User $user,
        bool $canEdit,
        bool $canDownload,
        bool $canComment = false,
        array $granularPermissions = [],
    ): array {
        $ttlMinutes = max(15, (int) config('onlyoffice.signed_url_ttl_minutes', 120));
        $expiresAt = now()->addMinutes($ttlMinutes);

        $fileUrl = $this->buildSignedServerUrl('api.onlyoffice.file', [
            'type' => $type,
            'uuid' => $uuid,
            'rev' => $documentKey,
        ], $expiresAt);

        $callbackUrl = $this->buildSignedServerUrl('api.onlyoffice.callback', [
            'type' => $type,
            'uuid' => $uuid,
        ], $expiresAt);

        $allowComment = $canEdit || $canComment;
        $allowReview = $canEdit || (bool) ($granularPermissions['review'] ?? false);
        $allowFillForms = $canEdit || (bool) ($granularPermissions['fill_forms'] ?? false);
        $allowModifyFilter = $canEdit || (bool) ($granularPermissions['modify_filter'] ?? true);
        $allowExport = (bool) ($granularPermissions['export'] ?? $canDownload);
        $allowPrint = (bool) ($granularPermissions['print'] ?? $canDownload);
        $allowCopy = (bool) ($granularPermissions['copy'] ?? true);
        $allowChat = (bool) ($granularPermissions['chat'] ?? true);
        $interactiveMode = $canEdit || $canComment || $allowReview || $allowFillForms;

        $config = [
            'type' => 'desktop',
            'documentType' => $documentType,
            'width' => '100%',
            'height' => '100%',
            'document' => [
                'fileType' => $fileType,
                'key' => $documentKey,
                'title' => $title,
                'url' => $fileUrl,
                'permissions' => [
                    'chat' => $allowChat,
                    'comment' => $allowComment,
                    'copy' => $allowCopy,
                    'download' => $allowExport,
                    'edit' => $canEdit,
                    'fillForms' => $allowFillForms,
                    'modifyContentControl' => $canEdit,
                    'modifyFilter' => $allowModifyFilter,
                    'print' => $allowPrint,
                    'review' => $allowReview,
                ],
            ],
            'editorConfig' => [
                'mode' => $interactiveMode ? 'edit' : 'view',
                'lang' => 'en',
                'callbackUrl' => $callbackUrl,
                'user' => [
                    'id' => (string) $user->id,
                    'name' => $user->name ?: $user->email ?: "User #{$user->id}",
                ],
                'customization' => [
                    'autosave' => true,
                    'forcesave' => true,
                    'compactHeader' => true,
                    'compactToolbar' => false,
                    'hideRightMenu' => false,
                    'goback' => false,
                    'help' => false,
                    'feedback' => false,
                ],
            ],
        ];

        if ($this->jwtService->isConfigured()) {
            $config['token'] = $this->jwtService->encode($config);
        }

        return $config;
    }

    /**
     * Generate a temporary signed URL using ONLYOFFICE_CALLBACK_BASE_URL (so OnlyOffice VPS can reach this app).
     * Uses a relative signature so reverse proxies (Cloudflare/Nginx TLS termination) never break verification.
     *
     * @param  array<string, mixed>  $params
     */
    protected function buildSignedServerUrl(string $routeName, array $params, \DateTimeInterface $expiresAt): string
    {
        $callbackBase = rtrim((string) config('onlyoffice.callback_base_url', ''), '/');
        if ($callbackBase === '') {
            $callbackBase = rtrim((string) config('app.url', 'http://localhost'), '/');
        }

        $relativeSigned = URL::temporarySignedRoute($routeName, $expiresAt, $params, false);

        return $callbackBase . '/' . ltrim($relativeSigned, '/');
    }

    protected function downloadFromOnlyOffice(string $downloadUrl): string
    {
        $allowedBase = strtolower($this->documentServerUrl());
        $targetHost = strtolower((string) parse_url($downloadUrl, PHP_URL_HOST));
        $allowedHost = strtolower((string) parse_url($allowedBase, PHP_URL_HOST));

        if ($targetHost === '' || $allowedHost === '' || $targetHost !== $allowedHost) {
            throw new RuntimeException('Rejected OnlyOffice callback download URL from unexpected host: ' . $targetHost);
        }

        // If OnlyOffice is behind HTTPS proxy but generated an http:// link for the same host, upgrade to https://
        $effectiveUrl = $downloadUrl;
        if (str_starts_with($allowedBase, 'https://') && str_starts_with(strtolower($effectiveUrl), 'http://')) {
            $effectiveUrl = 'https://' . substr($effectiveUrl, 7);
        }

        $verifySsl = (bool) config('onlyoffice.verify_ssl', true);
        $timeout = max(10, (int) config('onlyoffice.download_timeout_seconds', 60));

        $response = Http::withOptions(['verify' => $verifySsl])
            ->timeout($timeout)
            ->get($effectiveUrl);

        if (! $response->successful()) {
            throw new RuntimeException('Failed to download saved document from OnlyOffice (HTTP ' . $response->status() . ').');
        }

        $binary = $response->body();
        if (strlen($binary) < 4 || substr($binary, 0, 2) !== 'PK') {
            throw new RuntimeException('Downloaded OnlyOffice payload is not a valid Office Open XML archive.');
        }

        return $binary;
    }

    protected function storageDisk(): string
    {
        return (string) config('onlyoffice.storage_disk', 'documents_private');
    }

    protected function isServerEncrypted(CompanyWordDocument|CompanyKnowledgeSheet $model): bool
    {
        return (bool) $model->is_encrypted
            && (string) ($model->encryption_mode ?? '') === EncryptionMetadata::MODE_SERVER_AES_256_GCM;
    }

    protected function writeBinary(
        string $disk,
        string $path,
        string $binary,
        string $uuid,
        bool $serverEncrypted,
        string $contentType,
    ): void {
        $toStore = $binary;
        if ($serverEncrypted) {
            $encrypted = $this->encryptionService->encryptString($binary, $uuid, 1, $contentType);
            $toStore = $encrypted['payload']->toJson();
        }

        Storage::disk($disk)->put($path, $toStore);
    }

    protected function readBinary(
        string $disk,
        string $path,
        string $uuid,
        bool $serverEncrypted,
        string $contentType,
    ): string {
        $raw = (string) Storage::disk($disk)->get($path);

        if ($serverEncrypted) {
            return $this->encryptionService->decryptString($raw, $uuid, 1, $contentType, false);
        }

        return $raw;
    }

    protected function extractDocxTextSafe(string $binary): ?string
    {
        $tmpFile = tempnam(sys_get_temp_dir(), 'stt_oo_docx_');
        if ($tmpFile === false) {
            return null;
        }

        try {
            file_put_contents($tmpFile, $binary);
            $extracted = $this->docxExtractor->extract($tmpFile);
            $parts = [];
            foreach ($extracted->pages as $page) {
                if (! empty($page->sectionHeading)) {
                    $parts[] = $page->sectionHeading;
                }
                if (! empty($page->text)) {
                    $parts[] = $page->text;
                }
            }

            return trim(implode("\n\n", $parts));
        } catch (\Throwable $e) {
            Log::debug('OnlyOffice DOCX text extraction skipped: ' . $e->getMessage());

            return null;
        } finally {
            @unlink($tmpFile);
        }
    }

    protected function countWords(string $plainText): int
    {
        $trimmed = trim($plainText);
        if ($trimmed === '') {
            return 0;
        }
        $parts = preg_split('/\s+/u', $trimmed, -1, PREG_SPLIT_NO_EMPTY);

        return is_array($parts) ? count($parts) : 0;
    }

    protected function ensureExtension(string $title, string $ext): string
    {
        $trimmed = trim($title);
        if ($trimmed === '') {
            $trimmed = 'Untitled';
        }

        return Str::endsWith(strtolower($trimmed), '.' . strtolower($ext))
            ? $trimmed
            : "{$trimmed}.{$ext}";
    }
}
