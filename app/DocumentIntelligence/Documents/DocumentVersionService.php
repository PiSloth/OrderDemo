<?php

namespace App\DocumentIntelligence\Documents;

use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class DocumentVersionService
{
    public function uploadNewVersion(
        CompanyDocument $document,
        UploadedFile $file,
        User $actor,
        ?string $status = null,
        ?string $changeNotes = null,
        bool $dispatchIndexing = true
    ): CompanyDocumentRevision {
        $extension = strtolower((string) $file->getClientOriginalExtension());
        $allowed = (array) config('document_intelligence.allowed_extensions', ['pdf', 'docx', 'txt']);
        if (! in_array($extension, $allowed, true)) {
            throw new InvalidArgumentException("Unsupported file type [.{$extension}].");
        }

        $disk = (string) config('document_intelligence.storage_disk', 'documents_private');
        $safeBase = Str::slug(pathinfo((string) $file->getClientOriginalName(), PATHINFO_FILENAME)) ?: 'document';
        $storedName = Str::uuid() . '_' . Str::limit($safeBase, 60, '') . '.' . $extension;
        $directory = 'doc_' . $document->uuid;
        $storedPath = $file->storeAs($directory, $storedName, $disk);

        if (! $storedPath) {
            throw new \RuntimeException('Failed to store document file privately.');
        }

        $realPath = Storage::disk($disk)->path($storedPath);
        $hash = is_file($realPath) ? hash_file('sha256', $realPath) : hash('sha256', $storedPath);
        $targetStatus = $status ?: $document->status ?: CompanyDocument::STATUS_DRAFT;

        $extractable = in_array($extension, (array) config('document_intelligence.ai_extractable_extensions', ['pdf', 'docx', 'txt']), true);
        $initialIndexingStatus = ($document->ai_enabled && $extractable)
            ? CompanyDocumentRevision::INDEXING_PENDING
            : CompanyDocumentRevision::INDEXING_SKIPPED;

        $revision = DB::transaction(function () use (
            $document,
            $file,
            $actor,
            $extension,
            $disk,
            $storedPath,
            $hash,
            $targetStatus,
            $changeNotes,
            $initialIndexingStatus
        ): CompanyDocumentRevision {
            $nextVersion = (int) (CompanyDocumentRevision::query()
                ->where('company_document_id', $document->id)
                ->max('version') ?? 0) + 1;

            // Mark previous current version as superseded when new version becomes current
            CompanyDocumentRevision::query()
                ->where('company_document_id', $document->id)
                ->where('is_current', true)
                ->update([
                    'is_current' => false,
                    'status' => CompanyDocument::STATUS_SUPERSEDED,
                ]);

            $rev = CompanyDocumentRevision::create([
                'company_document_id' => $document->id,
                'version' => $nextVersion,
                'status' => $targetStatus,
                'is_current' => true,
                'title' => $document->title,
                'body' => '',
                'original_filename' => Str::limit((string) $file->getClientOriginalName(), 255, ''),
                'mime_type' => (string) ($file->getMimeType() ?: $file->getClientMimeType() ?: 'application/octet-stream'),
                'file_extension' => $extension,
                'file_size_bytes' => (int) ($file->getSize() ?: 0),
                'file_hash_sha256' => $hash,
                'storage_disk' => $disk,
                'storage_path' => $storedPath,
                'indexing_status' => $initialIndexingStatus,
                'company_document_type_id' => $document->company_document_type_id,
                'department_id' => $document->department_id,
                'announced_at' => $document->announced_at,
                'edited_by' => $actor->id,
                'approved_by' => $targetStatus === CompanyDocument::STATUS_APPROVED ? $actor->id : null,
                'approved_at' => $targetStatus === CompanyDocument::STATUS_APPROVED ? now() : null,
                'change_notes' => $changeNotes,
            ]);

            CompanyDocument::withoutSyncingToSearch(function () use ($document, $rev, $targetStatus, $actor): void {
                $document->forceFill([
                    'current_revision_id' => $rev->id,
                    'source_type' => CompanyDocument::SOURCE_FILE,
                    'status' => $targetStatus,
                    'updated_by' => $actor->id,
                ])->save();
            });

            return $rev;
        });

        if ($dispatchIndexing && $initialIndexingStatus === CompanyDocumentRevision::INDEXING_PENDING && class_exists(ProcessDocumentVersionJob::class)) {
            ProcessDocumentVersionJob::dispatch($revision->id);
        }

        return $revision;
    }

    public function transitionStatus(CompanyDocument $document, string $newStatus, User $actor): CompanyDocument
    {
        $valid = [
            CompanyDocument::STATUS_DRAFT,
            CompanyDocument::STATUS_REVIEW,
            CompanyDocument::STATUS_APPROVED,
            CompanyDocument::STATUS_ARCHIVED,
            CompanyDocument::STATUS_SUPERSEDED,
        ];

        if (! in_array($newStatus, $valid, true)) {
            throw new InvalidArgumentException("Invalid document status [{$newStatus}].");
        }

        CompanyDocument::withoutSyncingToSearch(function () use ($document, $newStatus, $actor): void {
            DB::transaction(function () use ($document, $newStatus, $actor): void {
                $document->forceFill([
                    'status' => $newStatus,
                    'updated_by' => $actor->id,
                ])->save();

                if ($document->current_revision_id) {
                    $updates = ['status' => $newStatus];
                    if ($newStatus === CompanyDocument::STATUS_APPROVED) {
                        $updates['approved_by'] = $actor->id;
                        $updates['approved_at'] = now();
                    }

                    CompanyDocumentRevision::query()
                        ->where('id', $document->current_revision_id)
                        ->update($updates);
                }
            });
        });

        return $document->fresh(['currentRevision']);
    }

    public function streamFile(CompanyDocumentRevision $revision, bool $asDownload = false, bool $rawBinary = false): StreamedResponse
    {
        $disk = $revision->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');
        if (! $revision->storage_path || ! Storage::disk($disk)->exists($revision->storage_path)) {
            abort(404, 'Document file not found.');
        }

        $filename = $revision->original_filename ?: ('document-v' . $revision->version . '.' . ($revision->file_extension ?: 'bin'));
        $mime = $rawBinary ? 'application/octet-stream' : ($revision->mime_type ?: 'application/octet-stream');
        $disposition = $asDownload ? 'attachment' : 'inline';

        return Storage::disk($disk)->response($revision->storage_path, $filename, [
            'Content-Type' => $mime,
            'Content-Disposition' => "{$disposition}; filename=\"" . addslashes($filename) . '"',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
