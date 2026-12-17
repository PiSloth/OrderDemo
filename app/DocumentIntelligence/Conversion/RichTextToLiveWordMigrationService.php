<?php

namespace App\DocumentIntelligence\Conversion;

use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentActivity;
use App\Models\DocumentIntelligence\CompanyWordDocumentPermission;
use App\Models\User;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

class RichTextToLiveWordMigrationService
{
    /**
     * Query rich-text CompanyDocuments eligible for direct migration into MySQL company_word_documents.
     *
     * @param  array<int, int>  $ids
     * @return Builder<CompanyDocument>
     */
    public function eligibleQuery(array $ids = [], bool $force = false): Builder
    {
        $query = CompanyDocument::query()
            ->with([
                'author',
                'lastEditor',
                'owner',
                'permissions',
                'currentRevision',
                'revisions' => fn ($q) => $q->orderByDesc('version'),
            ]);

        if ($ids !== []) {
            $query->whereIn('id', $ids);
        } else {
            $query->where(function (Builder $q): void {
                $q->where('source_type', CompanyDocument::SOURCE_EDITOR)
                    ->orWhereNull('source_type')
                    ->orWhere(function (Builder $sub): void {
                        $sub->whereNotNull('body')->where('body', '!=', '');
                    });
            });
        }

        if (! $force) {
            $query->whereNotIn('uuid', CompanyWordDocument::withTrashed()->select('uuid'));
        }

        return $query->orderBy('id');
    }

    /**
     * Migrate a single rich-text CompanyDocument directly into company_word_documents (MySQL Live Word).
     *
     * @return array{
     *     id: int,
     *     uuid: string,
     *     title: string,
     *     status: string,
     *     word_doc_id: ?int,
     *     word_count: int,
     *     images_count: int,
     *     archived_source: bool,
     *     warnings: array<int, string>,
     *     error: ?string
     * }
     */
    public function migrateDocument(
        CompanyDocument $document,
        bool $dryRun = false,
        bool $force = false,
        bool $archiveSource = false,
        ?User $fallbackActor = null,
    ): array {
        $result = [
            'id' => (int) $document->id,
            'uuid' => (string) $document->uuid,
            'title' => (string) $document->title,
            'status' => 'skipped',
            'word_doc_id' => null,
            'word_count' => 0,
            'images_count' => 0,
            'archived_source' => false,
            'warnings' => [],
            'error' => null,
        ];

        $existing = CompanyWordDocument::withTrashed()->where('uuid', $document->uuid)->first();
        if ($existing && ! $force) {
            $result['status'] = 'skipped';
            $result['word_doc_id'] = (int) $existing->id;
            $result['warnings'][] = 'Already migrated to Live Word (use --force to update)';

            return $result;
        }

        $html = trim((string) ($document->body ?? ''));
        if ($html === '') {
            $latestHtmlRev = $document->revisions->first(fn ($rev) => filled($rev->body));
            $html = trim((string) ($latestHtmlRev?->body ?? ''));
        }

        if ($html === '') {
            $result['status'] = 'skipped';
            $result['warnings'][] = 'No HTML body content to migrate';

            return $result;
        }

        $plainText = $this->extractPlainText($html);
        $wordCount = $this->countWords($plainText);
        $imagesCount = preg_match_all('/<img\b[^>]*>/i', $html) ?: 0;

        $result['word_count'] = $wordCount;
        $result['images_count'] = $imagesCount;

        if ($dryRun) {
            $result['status'] = 'dry_run';

            return $result;
        }

        $actor = $document->lastEditor
            ?? $document->author
            ?? $document->owner
            ?? $fallbackActor
            ?? User::query()->orderBy('id')->first();

        if (! $actor) {
            $result['status'] = 'failed';
            $result['error'] = 'No user record available to attribute the migrated Live Word document.';

            return $result;
        }

        try {
            $wordDoc = DB::transaction(function () use ($document, $existing, $actor, $html, $plainText, $wordCount, $archiveSource, &$result): CompanyWordDocument {
                $ownerId = $document->owner_id ?: ($document->created_by ?: $actor->id);
                $visibility = in_array($document->visibility, [
                    CompanyWordDocument::VISIBILITY_COMPANY,
                    CompanyWordDocument::VISIBILITY_DEPARTMENT,
                    CompanyWordDocument::VISIBILITY_RESTRICTED,
                ], true) ? $document->visibility : CompanyWordDocument::VISIBILITY_COMPANY;

                $attributes = [
                    'title' => (string) $document->title,
                    'description' => $document->description,
                    'folder_id' => $document->folder_id,
                    'department_id' => $document->department_id,
                    'owner_id' => $ownerId,
                    'visibility' => $visibility,
                    'status' => 'active',
                    'content_html' => $html,
                    'content_text' => $plainText,
                    'word_count' => $wordCount,
                    'is_encrypted' => false,
                    'encryption_mode' => EncryptionMetadata::MODE_NONE,
                    'encryption_key_version' => null,
                    'encryption_metadata' => null,
                    'ai_enabled' => true,
                    'updated_by' => $actor->id,
                ];

                if ($existing) {
                    if ($existing->trashed()) {
                        $existing->restore();
                    }
                    $existing->fill($attributes)->save();
                    $wordDoc = $existing;
                } else {
                    $wordDoc = CompanyWordDocument::create([
                        ...$attributes,
                        'uuid' => (string) $document->uuid,
                        'created_by' => $document->created_by ?: $actor->id,
                    ]);
                }

                // Copy granular permissions if any exist on the source CompanyDocument
                if ($document->permissions->isNotEmpty()) {
                    CompanyWordDocumentPermission::where('word_document_id', $wordDoc->id)->delete();
                    foreach ($document->permissions as $perm) {
                        CompanyWordDocumentPermission::create([
                            'word_document_id' => $wordDoc->id,
                            'grantee_type' => $perm->grantee_type,
                            'grantee_id' => (int) $perm->grantee_id,
                            'can_view' => (bool) $perm->can_view,
                            'can_edit' => (bool) $perm->can_manage,
                            'can_download' => (bool) $perm->can_download,
                            'can_manage' => (bool) $perm->can_manage,
                            'granted_by' => $perm->granted_by ?: $actor->id,
                        ]);
                    }
                }

                CompanyWordDocumentActivity::create([
                    'word_document_id' => $wordDoc->id,
                    'user_id' => $actor->id,
                    'action' => 'migrated_from_richtext',
                    'summary' => Str::limit("Migrated directly from rich-text document #{$document->id}", 255, ''),
                    'created_at' => now(),
                ]);

                // Carry over any existing Test Questions linked to the source CompanyDocument
                \App\Models\Training\TestQuestion::query()
                    ->where('company_document_id', $document->id)
                    ->whereNull('word_document_id')
                    ->update(['word_document_id' => $wordDoc->id]);

                if ($archiveSource) {
                    // Clean up any previously generated .docx files on disk if this doc was converted before
                    foreach ($document->revisions as $rev) {
                        if ($rev->storage_path && strtolower((string) $rev->file_extension) === 'docx') {
                            $disk = $rev->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');
                            if (Storage::disk($disk)->exists($rev->storage_path)) {
                                Storage::disk($disk)->delete($rev->storage_path);
                            }
                        }
                    }

                    CompanyDocument::withoutSyncingToSearch(function () use ($document, $actor): void {
                        $document->forceFill(['updated_by' => $actor->id])->save();
                        $document->delete();
                    });
                    $result['archived_source'] = true;
                }

                return $wordDoc;
            });

            $result['status'] = 'migrated';
            $result['word_doc_id'] = (int) $wordDoc->id;

            return $result;
        } catch (Throwable $e) {
            $result['status'] = 'failed';
            $result['error'] = $e->getMessage();

            return $result;
        }
    }

    protected function extractPlainText(string $html): string
    {
        $withSpaces = preg_replace('/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|blockquote)>/i', "\n", $html) ?? $html;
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
}
