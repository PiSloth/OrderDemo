<?php

namespace App\DocumentIntelligence\WordDocs;

use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentActivity;
use App\Models\Security\DocumentEncryptionKeyGrant;
use App\Models\User;
use App\Security\Encryption\DocumentEncryptionService;
use App\Security\Encryption\DTOs\ClientEncryptedEnvelope;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use DOMDocument;
use DOMElement;
use DOMNode;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use ZipArchive;

class WordDocumentService
{
    public function __construct(
        protected WordDocumentPermissionService $permissionService,
        protected DocumentEncryptionService $encryptionService,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return Collection<int, CompanyWordDocument>
     */
    public function listForUser(User $user, array $filters = []): Collection
    {
        $query = CompanyWordDocument::query()
            ->with(['department:id,name', 'folder:id,uuid,name', 'owner:id,name,profile_photo_path', 'permissions'])
            ->where('status', '!=', 'archived');

        $scope = (string) ($filters['scope'] ?? 'all');
        if (in_array($scope, ['drive', 'shared'], true)) {
            $this->permissionService->scopeByDriveSection($query, $user, $scope);
        } else {
            $this->permissionService->scopeViewable($query, $user);
        }

        if (! empty($filters['search'])) {
            $term = trim((string) $filters['search']);
            $query->where(function ($q) use ($term) {
                $q->where('title', 'like', "%{$term}%")
                    ->orWhere('description', 'like', "%{$term}%")
                    ->orWhere(function ($unenc) use ($term) {
                        // Requirement 3: Never search body plaintext for encrypted documents
                        $unenc->where('is_encrypted', false)
                            ->where('content_text', 'like', "%{$term}%");
                    });
            });
        }

        if (! empty($filters['folder_id'])) {
            $query->where('folder_id', (int) $filters['folder_id']);
        }

        if (! empty($filters['department_id'])) {
            $query->where('department_id', (int) $filters['department_id']);
        }

        return $query->orderByDesc('updated_at')->get();
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function create(User $user, array $data): CompanyWordDocument
    {
        $title = trim((string) ($data['title'] ?? '')) ?: 'Untitled Document';
        $template = (string) ($data['template'] ?? 'blank');
        $requestedMode = isset($data['encryption_mode']) ? (string) $data['encryption_mode'] : null;
        $isClientE2ee = $requestedMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;

        $html = isset($data['content_html']) && is_string($data['content_html'])
            ? $data['content_html']
            : $this->templateHtml($template, $title);

        $plainText = $isClientE2ee ? '' : $this->extractPlainText($html);
        $wordCount = $isClientE2ee
            ? max(0, (int) ($data['word_count'] ?? 0))
            : $this->countWords($plainText);

        // Option A: If caller explicitly requested client_passphrase_e2ee, use Method 2;
        // otherwise honor explicit is_encrypted (legacy Method 1 compatibility) or default false/server.
        $shouldEncrypt = $isClientE2ee || (array_key_exists('is_encrypted', $data)
            ? (bool) $data['is_encrypted']
            : $this->encryptionService->shouldEncryptNewByDefault());

        return DB::transaction(function () use ($user, $data, $title, $html, $plainText, $wordCount, $shouldEncrypt, $isClientE2ee): CompanyWordDocument {
            $uuid = ! empty($data['uuid']) && Str::isUuid((string) $data['uuid'])
                ? (string) $data['uuid']
                : (string) Str::uuid();
            $storedHtml = $html;
            $storedText = $plainText;
            $encMode = EncryptionMetadata::MODE_NONE;
            $encKeyVer = null;
            $encMeta = null;

            if ($isClientE2ee) {
                ClientEncryptedEnvelope::assertValidEnvelope($html);
                $encMeta = ClientEncryptedEnvelope::validateMetadata(
                    is_array($data['encryption_metadata'] ?? null) ? $data['encryption_metadata'] : []
                );
                $storedHtml = $html;
                $storedText = null;
                $encMode = EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
                $encKeyVer = 'e2ee-v2';
            } elseif ($shouldEncrypt) {
                $encrypted = $this->encryptionService->encryptString($html, $uuid, 1, 'word_html');
                $storedHtml = $encrypted['payload']->toJson();
                $storedText = null; // Requirement 3: No plaintext body search column for encrypted docs
                $encMode = $encrypted['metadata']->mode;
                $encKeyVer = $encrypted['metadata']->keyVersion;
                $encMeta = $encrypted['metadata']->toArray();
            }

            $doc = CompanyWordDocument::create([
                'uuid' => $uuid,
                'title' => $title,
                'description' => isset($data['description']) ? trim((string) $data['description']) : null,
                'folder_id' => $data['folder_id'] ?? null,
                'department_id' => $data['department_id'] ?? $user->department_id,
                'owner_id' => $user->id,
                'visibility' => (string) ($data['visibility'] ?? CompanyWordDocument::VISIBILITY_DEPARTMENT),
                'status' => 'active',
                'content_html' => $storedHtml,
                'content_text' => $storedText,
                'word_count' => $wordCount,
                'is_encrypted' => $shouldEncrypt,
                'encryption_mode' => $encMode,
                'encryption_key_version' => $encKeyVer,
                'encryption_metadata' => $encMeta,
                'ai_enabled' => $shouldEncrypt ? false : (bool) ($data['ai_enabled'] ?? false),
                'created_by' => $user->id,
                'updated_by' => $user->id,
            ]);

            $this->logActivity($doc, $user, 'created_document', "Created document \"{$doc->title}\"");

            return $doc->fresh(['department', 'folder', 'owner']);
        });
    }

    public function findByUuidOrFail(string $uuid): CompanyWordDocument
    {
        return CompanyWordDocument::query()
            ->with([
                'department:id,name',
                'folder:id,uuid,name',
                'owner:id,name,email',
                'permissions.grantedBy:id,name',
                'activities.user:id,name',
            ])
            ->where('uuid', $uuid)
            ->firstOrFail();
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    public function autoSave(CompanyWordDocument $doc, User $user, array $payload): CompanyWordDocument
    {
        return DB::transaction(function () use ($doc, $user, $payload): CompanyWordDocument {
            $changed = false;

            if (isset($payload['title']) && trim((string) $payload['title']) !== '' && trim((string) $payload['title']) !== $doc->title) {
                $doc->title = trim((string) $payload['title']);
                $changed = true;
                $this->logActivity($doc, $user, 'renamed_document', "Renamed document to \"{$doc->title}\"");
            }

            if (array_key_exists('description', $payload)) {
                $doc->description = $payload['description'] !== null ? trim((string) $payload['description']) : null;
                $changed = true;
            }

            if (array_key_exists('folder_id', $payload)) {
                $newFolderId = $payload['folder_id'] ? (int) $payload['folder_id'] : null;
                if ((int) $doc->folder_id !== (int) $newFolderId) {
                    $doc->folder_id = $newFolderId;
                    $changed = true;
                    $this->logActivity($doc, $user, 'moved_folder', 'Moved document to another folder');
                }
            }

            if (array_key_exists('content_html', $payload) && is_string($payload['content_html'])) {
                $newHtml = $payload['content_html'];
                $isClientE2ee = $doc->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;

                if ($isClientE2ee) {
                    ClientEncryptedEnvelope::assertValidEnvelope($newHtml);
                    $doc->content_html = $newHtml;
                    $doc->content_text = null;
                    if (isset($payload['word_count'])) {
                        $doc->word_count = max(0, (int) $payload['word_count']);
                    }
                    $changed = true;

                    $recentEdit = CompanyWordDocumentActivity::query()
                        ->where('word_document_id', $doc->id)
                        ->where('user_id', $user->id)
                        ->where('action', 'edited_content')
                        ->where('created_at', '>=', now()->subMinutes(3))
                        ->exists();

                    if (! $recentEdit) {
                        $this->logActivity($doc, $user, 'edited_content', 'Updated password-encrypted document');
                    }
                } else {
                    $currentPlainHtml = $this->decryptHtml($doc);
                    if ($newHtml !== $currentPlainHtml) {
                        $plainText = $this->extractPlainText($newHtml);
                        $wordCount = $this->countWords($plainText);

                        if ((bool) $doc->is_encrypted) {
                            $encrypted = $this->encryptionService->encryptString($newHtml, $doc->uuid, 1, 'word_html');
                            $doc->content_html = $encrypted['payload']->toJson();
                            $doc->content_text = null; // Never persist plaintext when encrypted
                            $doc->encryption_mode = $encrypted['metadata']->mode;
                            $doc->encryption_key_version = $encrypted['metadata']->keyVersion;
                            $doc->encryption_metadata = $encrypted['metadata']->toArray();
                        } else {
                            $doc->content_html = $newHtml;
                            $doc->content_text = $plainText;
                        }

                        $doc->word_count = $wordCount;
                        $changed = true;

                        // Avoid flooding activities if same user edited within last 3 minutes
                        $recentEdit = CompanyWordDocumentActivity::query()
                            ->where('word_document_id', $doc->id)
                            ->where('user_id', $user->id)
                            ->where('action', 'edited_content')
                            ->where('created_at', '>=', now()->subMinutes(3))
                            ->exists();

                        if (! $recentEdit) {
                            $this->logActivity($doc, $user, 'edited_content', "Edited document ({$wordCount} words)");
                        }
                    }
                }
            }

            if ($changed) {
                $doc->updated_by = $user->id;
                $doc->touch();
                $doc->save();
            }

            return $this->findByUuidOrFail($doc->uuid);
        });
    }

    /**
     * Atomically toggle or migrate encryption on an existing Live Word Document.
     * Supports:
     * - none / server_aes_256_gcm -> client_passphrase_e2ee (explicit password E2EE enable/upgrade)
     * - client_passphrase_e2ee -> none (explicit password-verified disable)
     * - legacy server_aes_256_gcm <-> none (backward compatible)
     *
     * @param  array<string, mixed>|null  $encryptionMetadata
     */
    public function setEncryption(
        CompanyWordDocument $doc,
        User $user,
        bool $encrypt,
        ?string $targetMode = null,
        ?string $submittedHtml = null,
        ?array $encryptionMetadata = null,
        bool $confirmed = false,
        ?int $wordCount = null,
    ): CompanyWordDocument {
        $currentMode = (string) ($doc->encryption_mode ?? EncryptionMetadata::MODE_NONE);
        $resolvedMode = $targetMode ?? ($encrypt ? EncryptionMetadata::MODE_SERVER_AES_256_GCM : EncryptionMetadata::MODE_NONE);

        if ($currentMode === $resolvedMode && $resolvedMode !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return $this->findByUuidOrFail($doc->uuid);
        }

        // Legacy Method 1 safety: never silently convert server_aes_256_gcm without explicit confirmation
        if ($currentMode === EncryptionMetadata::MODE_SERVER_AES_256_GCM && $resolvedMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE && ! $confirmed) {
            throw new EncryptionException('CONFIRMATION_REQUIRED', 'Explicit confirmation is required to upgrade legacy server encryption to password-protected E2EE.');
        }

        return DB::transaction(function () use ($doc, $user, $currentMode, $resolvedMode, $submittedHtml, $encryptionMetadata, $wordCount): CompanyWordDocument {
            if ($resolvedMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
                ClientEncryptedEnvelope::assertValidEnvelope($submittedHtml);
                $validMeta = ClientEncryptedEnvelope::validateMetadata($encryptionMetadata ?? []);

                $doc->content_html = (string) $submittedHtml;
                $doc->content_text = null;
                $doc->is_encrypted = true;
                $doc->encryption_mode = EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;
                $doc->encryption_key_version = 'e2ee-v2';
                $doc->encryption_metadata = $validMeta;
                $doc->ai_enabled = false;
                if ($wordCount !== null) {
                    $doc->word_count = max(0, $wordCount);
                }
                $summary = $currentMode === EncryptionMetadata::MODE_SERVER_AES_256_GCM
                    ? 'Upgraded from server encryption to password-protected E2EE'
                    : 'Enabled password-protected E2EE';
            } elseif ($resolvedMode === EncryptionMetadata::MODE_SERVER_AES_256_GCM) {
                $plainHtml = $currentMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE
                    ? (string) $submittedHtml
                    : $this->decryptHtml($doc);
                $encrypted = $this->encryptionService->encryptString($plainHtml, $doc->uuid, 1, 'word_html');
                $doc->content_html = $encrypted['payload']->toJson();
                $doc->content_text = null;
                $doc->is_encrypted = true;
                $doc->encryption_mode = $encrypted['metadata']->mode;
                $doc->encryption_key_version = $encrypted['metadata']->keyVersion;
                $doc->encryption_metadata = $encrypted['metadata']->toArray();
                $doc->ai_enabled = false;
                $summary = 'Enabled AES-256-GCM encryption at rest';
            } else {
                // Switching to unencrypted ('none')
                if ($currentMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
                    if ($submittedHtml === null) {
                        throw new EncryptionException('DECRYPTED_CONTENT_REQUIRED', 'Decrypted content is required to disable password-protected encryption.');
                    }
                    $plainHtml = $submittedHtml;
                } else {
                    $plainHtml = $this->decryptHtml($doc);
                }
                $plainText = $this->extractPlainText($plainHtml);
                $doc->content_html = $plainHtml;
                $doc->content_text = $plainText;
                $doc->word_count = $this->countWords($plainText);
                $doc->is_encrypted = false;
                $doc->encryption_mode = EncryptionMetadata::MODE_NONE;
                $doc->encryption_key_version = null;
                $doc->encryption_metadata = null;

                // Clean up any collaborator E2EE key grants when encryption is disabled
                DocumentEncryptionKeyGrant::query()
                    ->where('target_type', DocumentEncryptionKeyGrant::TARGET_WORD)
                    ->where('target_id', $doc->id)
                    ->delete();

                $summary = $currentMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE
                    ? 'Disabled password-protected E2EE'
                    : 'Disabled encryption at rest';
            }

            $doc->updated_by = $user->id;
            $doc->touch();
            $doc->save();

            $this->logActivity($doc, $user, 'updated_encryption', $summary);

            return $this->findByUuidOrFail($doc->uuid);
        });
    }

    public function decryptHtml(CompanyWordDocument $doc): string
    {
        // Method 2 (client_passphrase_e2ee): server never decrypts; return raw ciphertext envelope to browser
        if ($doc->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return (string) ($doc->content_html ?? '');
        }

        return $this->encryptionService->decryptString(
            storedValue: $doc->content_html,
            documentUuid: $doc->uuid,
            versionId: 1,
            contentType: 'word_html',
            requireEncrypted: (bool) $doc->is_encrypted,
        );
    }

    /**
     * Generate a valid Office Open XML (.docx) binary from the document's HTML using PHP ZipArchive.
     */
    public function buildDocxBinary(CompanyWordDocument $doc): string
    {
        $tmpFile = tempnam(sys_get_temp_dir(), 'stt_docx_');
        if ($tmpFile === false) {
            throw new \RuntimeException('Unable to allocate temporary file for DOCX export.');
        }
        @chmod($tmpFile, 0600);

        try {
            $zip = new ZipArchive;
            if ($zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new \RuntimeException('Unable to create DOCX archive.');
            }

            $contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                . '<Default Extension="xml" ContentType="application/xml"/>'
                . '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                . '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
                . '</Types>';

            $rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                . '</Relationships>';

            $docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
                . '</Relationships>';

            $stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                . '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style>'
                . '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="1E293B"/></w:rPr></w:style>'
                . '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="334155"/></w:rPr></w:style>'
                . '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="475569"/></w:rPr></w:style>'
                . '</w:styles>';

            $plainHtml = $this->decryptHtml($doc);
            $bodyXml = $this->htmlToWordprocessingMl($plainHtml, $doc->title);

            $documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                . '<w:body>' . $bodyXml
                . '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
                . '</w:body></w:document>';

            $zip->addFromString('[Content_Types].xml', $contentTypes);
            $zip->addFromString('_rels/.rels', $rootRels);
            $zip->addFromString('word/_rels/document.xml.rels', $docRels);
            $zip->addFromString('word/styles.xml', $stylesXml);
            $zip->addFromString('word/document.xml', $documentXml);
            $zip->close();

            return (string) file_get_contents($tmpFile);
        } finally {
            @unlink($tmpFile);
        }
    }

    protected function htmlToWordprocessingMl(string $html, string $fallbackTitle): string
    {
        $trimmed = trim($html);
        if ($trimmed === '') {
            return '<w:p><w:r><w:t>' . $this->xmlEscape($fallbackTitle) . '</w:t></w:r></w:p>';
        }

        $dom = new DOMDocument('1.0', 'UTF-8');
        $prev = libxml_use_internal_errors(true);
        $dom->loadHTML('<?xml encoding="utf-8" ?><body>' . $trimmed . '</body>', LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);

        $body = $dom->getElementsByTagName('body')->item(0);
        if (! $body) {
            return '<w:p><w:r><w:t>' . $this->xmlEscape(strip_tags($trimmed)) . '</w:t></w:r></w:p>';
        }

        $xml = '';
        foreach ($body->childNodes as $child) {
            $xml .= $this->renderBlockNode($child);
        }

        return $xml !== '' ? $xml : '<w:p/>';
    }

    protected function renderBlockNode(DOMNode $node): string
    {
        if ($node->nodeType === XML_TEXT_NODE) {
            $text = trim($node->nodeValue ?? '');
            return $text !== '' ? '<w:p><w:r><w:t xml:space="preserve">' . $this->xmlEscape($text) . '</w:t></w:r></w:p>' : '';
        }

        if (! $node instanceof DOMElement) {
            return '';
        }

        $tag = strtolower($node->tagName);

        if (in_array($tag, ['h1', 'h2', 'h3'], true)) {
            $style = 'Heading' . substr($tag, 1);
            $runs = $this->renderInlineRuns($node, ['b' => true]);
            return '<w:p><w:pPr><w:pStyle w:val="' . $style . '"/></w:pPr>' . $runs . '</w:p>';
        }

        if ($tag === 'p' || $tag === 'blockquote') {
            $pPr = $tag === 'blockquote'
                ? '<w:pPr><w:ind w:left="720"/><w:spacing w:after="120"/></w:pPr>'
                : '<w:pPr><w:spacing w:after="120"/></w:pPr>';
            $runs = $this->renderInlineRuns($node);
            return '<w:p>' . $pPr . ($runs !== '' ? $runs : '<w:r><w:t></w:t></w:r>') . '</w:p>';
        }

        if ($tag === 'ul' || $tag === 'ol') {
            $xml = '';
            $idx = 1;
            foreach ($node->childNodes as $li) {
                if ($li instanceof DOMElement && strtolower($li->tagName) === 'li') {
                    $prefix = $tag === 'ol' ? "{$idx}. " : "• ";
                    $runs = '<w:r><w:t xml:space="preserve">' . $this->xmlEscape($prefix) . '</w:t></w:r>' . $this->renderInlineRuns($li);
                    $xml .= '<w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="80"/></w:pPr>' . $runs . '</w:p>';
                    $idx++;
                }
            }
            return $xml;
        }

        if ($tag === 'table') {
            $rowsXml = '';
            foreach ($node->getElementsByTagName('tr') as $tr) {
                $cellsXml = '';
                foreach ($tr->childNodes as $cell) {
                    if ($cell instanceof DOMElement && in_array(strtolower($cell->tagName), ['td', 'th'], true)) {
                        $isHeader = strtolower($cell->tagName) === 'th';
                        $runs = $this->renderInlineRuns($cell, $isHeader ? ['b' => true] : []);
                        $shd = $isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : '';
                        $cellsXml .= '<w:tc><w:tcPr>' . $shd . '<w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p>' . $runs . '</w:p></w:tc>';
                    }
                }
                if ($cellsXml !== '') {
                    $rowsXml .= '<w:tr>' . $cellsXml . '</w:tr>';
                }
            }
            return '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>'
                . '<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
                . '<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
                . '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
                . '<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
                . '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
                . '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
                . '</w:tblBorders></w:tblPr>' . $rowsXml . '</w:tbl><w:p/>';
        }

        if ($tag === 'hr') {
            return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="CBD5E1"/></w:pBdr></w:pPr></w:p>';
        }

        $xml = '';
        foreach ($node->childNodes as $child) {
            $xml .= $this->renderBlockNode($child);
        }
        return $xml;
    }

    /**
     * @param  array<string, bool>  $format
     */
    protected function renderInlineRuns(DOMNode $node, array $format = []): string
    {
        $xml = '';
        foreach ($node->childNodes as $child) {
            if ($child->nodeType === XML_TEXT_NODE) {
                $text = $child->nodeValue ?? '';
                if ($text === '') {
                    continue;
                }
                $rPr = '';
                if (! empty($format['b'])) {
                    $rPr .= '<w:b/>';
                }
                if (! empty($format['i'])) {
                    $rPr .= '<w:i/>';
                }
                if (! empty($format['u'])) {
                    $rPr .= '<w:u w:val="single"/>';
                }
                if (! empty($format['strike'])) {
                    $rPr .= '<w:strike/>';
                }
                $rPrTag = $rPr !== '' ? '<w:rPr>' . $rPr . '</w:rPr>' : '';
                $xml .= '<w:r>' . $rPrTag . '<w:t xml:space="preserve">' . $this->xmlEscape($text) . '</w:t></w:r>';
            } elseif ($child instanceof DOMElement) {
                $tag = strtolower($child->tagName);
                if ($tag === 'br') {
                    $xml .= '<w:r><w:br/></w:r>';
                    continue;
                }
                $nextFormat = $format;
                if ($tag === 'strong' || $tag === 'b') {
                    $nextFormat['b'] = true;
                } elseif ($tag === 'em' || $tag === 'i') {
                    $nextFormat['i'] = true;
                } elseif ($tag === 'u') {
                    $nextFormat['u'] = true;
                } elseif ($tag === 's' || $tag === 'del' || $tag === 'strike') {
                    $nextFormat['strike'] = true;
                }
                $xml .= $this->renderInlineRuns($child, $nextFormat);
            }
        }
        return $xml;
    }

    protected function xmlEscape(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    protected function extractPlainText(string $html): string
    {
        $withSpaces = preg_replace('/<\/(p|div|h1|h2|h3|h4|li|tr|blockquote)>/i', "\n", $html) ?? $html;
        $decoded = html_entity_decode(strip_tags($withSpaces), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        return trim(preg_replace("/\n{3,}/", "\n\n", $decoded) ?? $decoded);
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

    protected function templateHtml(string $template, string $title): string
    {
        $safeTitle = e($title);
        $today = now()->format('F j, Y');

        return match ($template) {
            'meeting' => "<h1>{$safeTitle}</h1><p><strong>Date:</strong> {$today} &nbsp;|&nbsp; <strong>Facilitator:</strong> &nbsp;|&nbsp; <strong>Attendees:</strong> </p><h2>1. Agenda</h2><ul><li>Review key milestones and progress</li><li>Discuss blockers and decisions needed</li><li>Next week priorities</li></ul><h2>2. Discussion Notes</h2><p></p><h2>3. Action Items</h2><table><thead><tr><th>Task</th><th>Owner</th><th>Due Date</th><th>Status</th></tr></thead><tbody><tr><td></td><td></td><td></td><td>Open</td></tr></tbody></table>",
            'sop' => "<h1>{$safeTitle}</h1><p><strong>Document Version:</strong> 1.0 &nbsp;|&nbsp; <strong>Effective Date:</strong> {$today}</p><h2>1. Purpose</h2><p>Describe the objective and business goal of this Standard Operating Procedure.</p><h2>2. Scope</h2><p>Identify departments, teams, and roles covered by this procedure.</p><h2>3. Step-by-Step Procedure</h2><ol><li>First operational step</li><li>Verification and approval step</li><li>Recording and completion step</li></ol><h2>4. Responsibilities</h2><p></p>",
            'proposal' => "<h1>{$safeTitle}</h1><p><strong>Prepared Date:</strong> {$today}</p><h2>Executive Summary</h2><p>Summarize the business opportunity, proposed solution, and expected impact.</p><h2>Problem Statement</h2><p></p><h2>Proposed Solution &amp; Timeline</h2><table><thead><tr><th>Phase</th><th>Deliverable</th><th>Target Date</th></tr></thead><tbody><tr><td>Phase 1</td><td></td><td></td></tr></tbody></table><h2>Budget &amp; Resources</h2><p></p>",
            default => "<h1>{$safeTitle}</h1><p></p>",
        };
    }

    protected function logActivity(CompanyWordDocument $doc, User $user, string $action, string $summary): void
    {
        CompanyWordDocumentActivity::create([
            'word_document_id' => $doc->id,
            'user_id' => $user->id,
            'action' => $action,
            'summary' => Str::limit($summary, 255, ''),
            'created_at' => now(),
        ]);
    }
}
