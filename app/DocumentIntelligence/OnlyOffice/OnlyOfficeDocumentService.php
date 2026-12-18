<?php

namespace App\DocumentIntelligence\OnlyOffice;

use App\DocumentIntelligence\Ingestion\Extractors\DocxExtractor;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetActivity;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentActivity;
use App\Models\User;
use App\Security\Encryption\DocumentEncryptionService;
use App\Security\Encryption\DTOs\EncryptionMetadata;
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

    public function __construct(
        protected OnlyOfficeJwtService $jwtService,
        protected WordDocumentService $wordService,
        protected KnowledgeSheetService $sheetService,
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
     * Build the full DocsAPI.DocEditor configuration array (including JWT token when configured).
     *
     * @return array<string, mixed>
     */
    public function buildWordEditorConfig(
        CompanyWordDocument $doc,
        User $user,
        bool $canEdit,
        bool $canDownload,
    ): array {
        $this->ensureWordFileExists($doc);
        $revision = max(1, (int) ($doc->onlyoffice_revision ?? 1));
        $viewVersion = ! $canEdit ? (string) ($doc->updated_at?->timestamp ?? 0) : null;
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
    ): array {
        $this->ensureSheetFileExists($sheet);
        $revision = max(1, (int) ($sheet->onlyoffice_revision ?? 1));
        $viewVersion = ! $canEdit ? (string) ($sheet->updated_at?->timestamp ?? 0) : null;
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
        );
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
                    'chat' => true,
                    'comment' => $canEdit,
                    'copy' => true,
                    'download' => $canDownload,
                    'edit' => $canEdit,
                    'fillForms' => $canEdit,
                    'modifyContentControl' => $canEdit,
                    'modifyFilter' => $canEdit,
                    'print' => $canDownload,
                    'review' => $canEdit,
                ],
            ],
            'editorConfig' => [
                'mode' => $canEdit ? 'edit' : 'view',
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
