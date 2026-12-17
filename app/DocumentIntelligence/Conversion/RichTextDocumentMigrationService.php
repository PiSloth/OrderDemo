<?php

namespace App\DocumentIntelligence\Conversion;

use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\Models\CompanyDocument;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

class RichTextDocumentMigrationService
{
    public function __construct(
        protected HtmlToDocxConverter $converter,
        protected DocumentVersionService $versionService,
    ) {}

    /**
     * Query rich-text editor CompanyDocuments eligible for conversion to Univer Docs (.docx).
     *
     * @param  array<int, int>  $ids
     * @return Builder<CompanyDocument>
     */
    public function eligibleQuery(array $ids = [], bool $force = false): Builder
    {
        $query = CompanyDocument::query()
            ->with(['author', 'lastEditor', 'owner', 'currentRevision', 'revisions' => fn ($q) => $q->orderByDesc('version')]);

        if ($ids !== []) {
            $query->whereIn('id', $ids);
        } elseif (! $force) {
            $query->where(function (Builder $q): void {
                $q->where('source_type', CompanyDocument::SOURCE_EDITOR)
                    ->orWhereNull('source_type')
                    ->orWhere(function (Builder $sub): void {
                        $sub->whereNull('current_revision_id')
                            ->whereNotNull('body')
                            ->where('body', '!=', '');
                    });
            });
        } else {
            $query->whereNotNull('body')->where('body', '!=', '');
        }

        return $query->orderBy('id');
    }

    /**
     * Convert a single rich-text CompanyDocument in-place into a Univer Docs (.docx) file revision
     * with live_edit_enabled = true and ai_enabled = true.
     *
     * @return array{
     *     id: int,
     *     uuid: string,
     *     title: string,
     *     status: string,
     *     version: ?int,
     *     file_size_bytes: int,
     *     embedded_images: int,
     *     warnings: array<int, string>,
     *     error: ?string
     * }
     */
    public function convertDocument(
        CompanyDocument $document,
        bool $dryRun = false,
        bool $force = false,
        bool $syncIndex = false,
        ?User $fallbackActor = null,
    ): array {
        $base = [
            'id' => (int) $document->id,
            'uuid' => (string) $document->uuid,
            'title' => (string) $document->title,
            'status' => 'skipped',
            'version' => $document->currentRevision?->version,
            'file_size_bytes' => (int) ($document->currentRevision?->file_size_bytes ?? 0),
            'embedded_images' => 0,
            'warnings' => [],
            'error' => null,
        ];

        // Idempotency check: skip if already a valid .docx file document unless --force is passed
        if (! $force && $this->alreadyHasCurrentDocx($document)) {
            $base['status'] = 'skipped';
            $base['warnings'][] = 'Already converted to DOCX (use --force to re-convert)';

            return $base;
        }

        $html = trim((string) ($document->body ?? ''));
        if ($html === '') {
            $latestHtmlRev = $document->revisions->first(fn ($rev) => filled($rev->body));
            $html = trim((string) ($latestHtmlRev?->body ?? ''));
        }

        if ($html === '' && $document->source_type === CompanyDocument::SOURCE_FILE) {
            $base['status'] = 'skipped';
            $base['warnings'][] = 'Document is already file-based with no HTML body';

            return $base;
        }

        try {
            $converted = $this->converter->convert($html, (string) $document->title, true);
            $binary = $converted['binary'];
            $base['file_size_bytes'] = strlen($binary);
            $base['embedded_images'] = $converted['embedded_images'];
            $base['warnings'] = $converted['warnings'];

            if ($dryRun) {
                $base['status'] = 'dry_run';

                return $base;
            }

            $actor = $document->lastEditor
                ?? $document->author
                ?? $document->owner
                ?? $fallbackActor
                ?? User::query()->orderBy('id')->first();

            if (! $actor) {
                $base['status'] = 'failed';
                $base['error'] = 'No user record available to attribute the converted revision.';

                return $base;
            }

            $safeBase = Str::slug((string) $document->title) ?: 'document-' . $document->id;
            $safeBase = Str::limit($safeBase, 80, '');
            $tmpPath = tempnam(sys_get_temp_dir(), 'stt_rt2docx_') . '.docx';
            file_put_contents($tmpPath, $binary);

            try {
                $revision = DB::transaction(function () use ($document, $actor, $tmpPath, $safeBase, $syncIndex) {
                    // Enable AI and Univer Docs live editing BEFORE uploadNewVersion so indexing_status is set to pending
                    CompanyDocument::withoutSyncingToSearch(function () use ($document, $actor): void {
                        $document->forceFill([
                            'ai_enabled' => true,
                            'live_edit_enabled' => true,
                            'owner_id' => $document->owner_id ?: $actor->id,
                            'status' => $document->status ?: CompanyDocument::STATUS_APPROVED,
                            'updated_by' => $actor->id,
                        ])->save();
                    });

                    $uploaded = new UploadedFile(
                        $tmpPath,
                        "{$safeBase}.docx",
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        UPLOAD_ERR_OK,
                        true
                    );

                    return $this->versionService->uploadNewVersion(
                        document: $document,
                        file: $uploaded,
                        actor: $actor,
                        status: $document->status ?: CompanyDocument::STATUS_APPROVED,
                        changeNotes: 'Converted from rich-text editor to Univer Docs (.docx)',
                        dispatchIndexing: ! $syncIndex,
                    );
                });

                if ($syncIndex && class_exists(ProcessDocumentVersionJob::class)) {
                    ProcessDocumentVersionJob::dispatchSync($revision->id);
                }

                $base['status'] = 'converted';
                $base['version'] = (int) $revision->version;

                return $base;
            } finally {
                @unlink($tmpPath);
            }
        } catch (Throwable $e) {
            $base['status'] = 'failed';
            $base['error'] = $e->getMessage();

            return $base;
        }
    }

    protected function alreadyHasCurrentDocx(CompanyDocument $document): bool
    {
        if ($document->source_type !== CompanyDocument::SOURCE_FILE) {
            return false;
        }

        $rev = $document->currentRevision;
        if (! $rev || strtolower((string) $rev->file_extension) !== 'docx' || empty($rev->storage_path)) {
            return false;
        }

        $disk = $rev->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');

        return Storage::disk($disk)->exists($rev->storage_path);
    }
}
