<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentProcessingLog;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

class IndexingService
{
    public function __construct(
        protected DocumentExtractorManager $extractorManager,
        protected ChunkingService $chunkingService,
        protected EmbeddingService $embeddingService,
    ) {}

    public function indexRevision(CompanyDocumentRevision $revision): void
    {
        $startedAt = microtime(true);
        $document = $revision->document;

        if (! $document) {
            throw new RuntimeException('Parent document not found for revision.');
        }

        if (! $document->ai_enabled) {
            $revision->forceFill([
                'indexing_status' => CompanyDocumentRevision::INDEXING_SKIPPED,
                'indexing_error' => null,
            ])->save();

            return;
        }

        $revision->forceFill([
            'indexing_status' => CompanyDocumentRevision::INDEXING_PROCESSING,
            'indexing_error' => null,
        ])->save();

        $this->logStage($revision, 'extract', 'started', 0, $startedAt);

        try {
            // 1. Extract text (file-based PDF/DOCX/TXT OR rich-text editor HTML)
            $extracted = $this->extractRevisionContent($document, $revision);

            // 2. Chunk with page/section traceability
            $chunks = $this->chunkingService->chunk($extracted);
            if ($chunks === []) {
                throw new RuntimeException('No indexable text chunks could be created from this document.');
            }

            // 3. Reuse existing vectors for unchanged chunk hashes, and batch-embed only new/changed chunks
            $provider = $this->embeddingService->providerName();
            $model = $this->embeddingService->modelName();

            $chunkHashes = array_values(array_unique(array_map(static fn ($c): string => $c->contentHash, $chunks)));
            $reusableVectors = [];
            if ($chunkHashes !== []) {
                $existingRows = CompanyDocumentChunk::query()
                    ->join('company_document_embeddings as e', 'e.chunk_id', '=', 'company_document_chunks.id')
                    ->where('company_document_chunks.company_document_id', $document->id)
                    ->where('e.provider', $provider)
                    ->where('e.model', $model)
                    ->whereIn('company_document_chunks.content_hash', $chunkHashes)
                    ->get(['company_document_chunks.content_hash', 'e.vector']);

                foreach ($existingRows as $row) {
                    $vec = is_string($row->vector) ? json_decode($row->vector, true) : $row->vector;
                    if (is_array($vec) && $vec !== []) {
                        $reusableVectors[(string) $row->content_hash] = $vec;
                    }
                }
            }

            $vectors = [];
            $toEmbed = [];
            foreach ($chunks as $chunk) {
                if (isset($reusableVectors[$chunk->contentHash])) {
                    $vectors[$chunk->chunkIndex] = $reusableVectors[$chunk->contentHash];
                } else {
                    $toEmbed[$chunk->chunkIndex] = $chunk->content;
                }
            }

            if ($toEmbed !== []) {
                foreach ($this->embeddingService->embedMany($toEmbed) as $idx => $vec) {
                    $vectors[$idx] = $vec;
                }
            }

            // 4. Atomically replace chunks & embeddings for this revision
            DB::transaction(function () use ($document, $revision, $extracted, $chunks, $vectors): void {
                CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->delete();
                CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->delete();

                $provider = $this->embeddingService->providerName();
                $model = $this->embeddingService->modelName();

                foreach ($chunks as $dto) {
                    $chunkModel = CompanyDocumentChunk::create([
                        'company_document_id' => $document->id,
                        'company_document_revision_id' => $revision->id,
                        'chunk_index' => $dto->chunkIndex,
                        'page_number' => $dto->pageNumber,
                        'section_title' => $dto->sectionTitle,
                        'content' => $dto->content,
                        'token_estimate' => $dto->tokenEstimate,
                        'content_hash' => $dto->contentHash,
                    ]);

                    $vector = $vectors[$dto->chunkIndex] ?? [];
                    CompanyDocumentEmbedding::create([
                        'chunk_id' => $chunkModel->id,
                        'company_document_id' => $document->id,
                        'company_document_revision_id' => $revision->id,
                        'provider' => $provider,
                        'model' => $model,
                        'dimensions' => count($vector),
                        'vector' => $vector,
                    ]);
                }

                $revision->forceFill([
                    'page_count' => $extracted->pageCount,
                    'indexing_status' => CompanyDocumentRevision::INDEXING_COMPLETED,
                    'indexing_error' => null,
                    'indexed_at' => now(),
                ])->save();
            });

            $this->logStage($revision, 'index', 'completed', count($chunks), $startedAt);
        } catch (Throwable $e) {
            // Never leave partial chunks marked as completed
            CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->delete();
            CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->delete();

            $safeError = mb_substr($e->getMessage(), 0, 500);

            $revision->forceFill([
                'indexing_status' => CompanyDocumentRevision::INDEXING_FAILED,
                'indexing_error' => $safeError,
            ])->save();

            $this->logStage($revision, 'index', 'failed', 0, $startedAt, $safeError);

            Log::warning('Document Intelligence indexing failed', [
                'document_id' => $document->id,
                'revision_id' => $revision->id,
                'exception' => $e::class,
            ]);
        }
    }

    protected function extractRevisionContent(CompanyDocument $document, CompanyDocumentRevision $revision): ExtractedDocument
    {
        if ($revision->storage_path) {
            $disk = $revision->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');
            if (! Storage::disk($disk)->exists($revision->storage_path)) {
                throw new RuntimeException('Stored document file is missing from private storage.');
            }

            $absolutePath = Storage::disk($disk)->path($revision->storage_path);
            $ext = strtolower((string) $revision->file_extension);

            return $this->extractorManager->extract($absolutePath, $ext);
        }

        // Rich-text HTML document fallback
        $plain = trim(html_entity_decode(strip_tags((string) ($revision->body ?: $document->body)), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if ($plain === '') {
            throw new RuntimeException('Document has no extractable text content.');
        }

        return new ExtractedDocument(
            pages: [new ExtractedPage(1, $document->title, $plain)],
            pageCount: 1,
        );
    }

    protected function logStage(
        CompanyDocumentRevision $revision,
        string $stage,
        string $status,
        int $chunksCreated,
        float $startedAt,
        ?string $errorMessage = null
    ): void {
        CompanyDocumentProcessingLog::create([
            'company_document_revision_id' => $revision->id,
            'stage' => $stage,
            'status' => $status,
            'chunks_created' => $chunksCreated,
            'duration_ms' => (int) round((microtime(true) - $startedAt) * 1000),
            'error_message' => $errorMessage,
            'created_at' => now(),
        ]);
    }
}
