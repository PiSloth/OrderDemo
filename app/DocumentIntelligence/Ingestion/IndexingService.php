<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentEmbeddingBatch;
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
        protected ?DocumentClassifierService $classifierService = null,
        protected ?MyanmarTextEncodingService $encodingService = null,
    ) {
        $this->classifierService ??= new DocumentClassifierService;
        $this->encodingService ??= new MyanmarTextEncodingService;
    }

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

        $extractMs = 0;
        $embedMs = 0;
        $reusedCount = 0;
        $embeddedCount = 0;
        $provider = $this->embeddingService->providerName();
        $model = $this->embeddingService->modelName();

        try {
            // 1. Extract text (structure-aware PDF/DOCX/TXT/XLSX OR rich-text editor HTML)
            $extractStarted = microtime(true);
            $extracted = $this->extractRevisionContent($document, $revision);
            $extractMs = (int) round((microtime(true) - $extractStarted) * 1000);
            $this->logStage($revision, 'extract', 'completed', (int) ($extracted->pageCount ?? 0), $extractStarted);

            $encodingMeta = $extracted->extractionMetadata;
            if ($encodingMeta === []) {
                $inspected = $this->encodingService->inspect($extracted->fullText());
                $encodingMeta = [
                    'stripped_header_footer_lines' => 0,
                    'headings_detected' => 0,
                    'detected_language' => $inspected['language'],
                    'detected_encoding' => $inspected['encoding'],
                    'encoding_warnings' => $inspected['warnings'],
                ];
            }

            // 2. Structure-aware chunking with cross-page traceability & section_path metadata
            $chunkStarted = microtime(true);
            $chunks = $this->chunkingService->chunk($extracted, (string) $document->title);
            if ($chunks === []) {
                throw new RuntimeException('No indexable text chunks could be created from this document.');
            }
            $this->logStage($revision, 'chunk', 'completed', count($chunks), $chunkStarted);

            // 3. Dimension-safe hash reuse (provider + model + dimensions verified) + batched embedding
            $chunkHashes = array_values(array_unique(array_map(static fn ($c): string => $c->contentHash, $chunks)));
            $reusableVectors = [];
            if ($chunkHashes !== []) {
                $existingRows = CompanyDocumentChunk::query()
                    ->join('company_document_embeddings as e', 'e.chunk_id', '=', 'company_document_chunks.id')
                    ->where('company_document_chunks.company_document_id', $document->id)
                    ->where('e.provider', $provider)
                    ->where('e.model', $model)
                    ->where('e.dimensions', '>', 0)
                    ->whereIn('company_document_chunks.content_hash', $chunkHashes)
                    ->get(['company_document_chunks.content_hash', 'e.vector', 'e.dimensions']);

                foreach ($existingRows as $row) {
                    $vec = is_string($row->vector) ? json_decode($row->vector, true) : $row->vector;
                    if (is_array($vec) && $vec !== [] && count($vec) === (int) $row->dimensions) {
                        $reusableVectors[(string) $row->content_hash] = $vec;
                    }
                }
            }

            $vectors = [];
            $toEmbed = [];
            $reusedIndices = [];
            foreach ($chunks as $chunk) {
                if (isset($reusableVectors[$chunk->contentHash])) {
                    $vectors[$chunk->chunkIndex] = $reusableVectors[$chunk->contentHash];
                    $reusedIndices[] = $chunk->chunkIndex;
                } else {
                    $toEmbed[$chunk->chunkIndex] = $chunk->content;
                }
            }

            $embedStarted = microtime(true);
            $newDimensions = null;
            if ($toEmbed !== []) {
                $newVectors = $this->embeddingService->embedMany($toEmbed);
                foreach ($newVectors as $idx => $vec) {
                    $vectors[$idx] = $vec;
                    $newDimensions ??= count($vec);
                }
                $embeddedCount = count($newVectors);
            }

            // Ensure reused vectors never mix dimensions with newly generated vectors
            if ($newDimensions !== null && $reusedIndices !== []) {
                $mismatchedToReembed = [];
                foreach ($chunks as $chunk) {
                    if (in_array($chunk->chunkIndex, $reusedIndices, true)
                        && (! isset($vectors[$chunk->chunkIndex]) || count($vectors[$chunk->chunkIndex]) !== $newDimensions)
                    ) {
                        $mismatchedToReembed[$chunk->chunkIndex] = $chunk->content;
                    }
                }

                if ($mismatchedToReembed !== []) {
                    foreach ($this->embeddingService->embedMany($mismatchedToReembed) as $idx => $vec) {
                        $vectors[$idx] = $vec;
                    }
                    $embeddedCount += count($mismatchedToReembed);
                    $reusedIndices = array_values(array_diff($reusedIndices, array_keys($mismatchedToReembed)));
                }
            }
            $embedMs = (int) round((microtime(true) - $embedStarted) * 1000);
            $reusedCount = count($reusedIndices);
            $this->logStage($revision, 'embed', 'completed', $embeddedCount, $embedStarted);

            // Strict validation before DB commit / revision activation
            if (count($vectors) !== count($chunks)) {
                throw new RuntimeException('Embedding count mismatch: expected ' . count($chunks) . ', got ' . count($vectors) . '.');
            }

            $expectedDimensions = null;
            foreach ($chunks as $dto) {
                $vec = $vectors[$dto->chunkIndex] ?? null;
                if (! is_array($vec) || $vec === []) {
                    throw new RuntimeException("Missing embedding vector for chunk index {$dto->chunkIndex}.");
                }
                $dims = count($vec);
                if ($expectedDimensions === null) {
                    $expectedDimensions = $dims;
                } elseif ($dims !== $expectedDimensions) {
                    throw new RuntimeException("Inconsistent embedding dimensions: expected {$expectedDimensions}, got {$dims}.");
                }
            }

            $classification = $this->classifierService->classify($document, $extracted, $chunks);
            $batchStats = $this->embeddingService->lastBatchStats();
            $totalMs = (int) round((microtime(true) - $startedAt) * 1000);
            $activatedAt = now();

            $indexingMetadata = [
                'extraction_duration_ms' => $extractMs,
                'embedding_duration_ms' => $embedMs,
                'total_duration_ms' => $totalMs,
                'total_pages' => (int) ($extracted->pageCount ?? 0),
                'total_chunks' => count($chunks),
                'reused_chunks' => $reusedCount,
                'embedded_chunks' => $embeddedCount,
                'provider' => $provider,
                'model' => $model,
                'dimensions' => (int) ($expectedDimensions ?? 0),
                'batch_stats' => $batchStats,
                'detected_language' => $encodingMeta['detected_language'] ?? $classification['ai_primary_language'],
                'detected_encoding' => $encodingMeta['detected_encoding'] ?? 'unicode',
                'encoding_warnings' => $encodingMeta['encoding_warnings'] ?? [],
                'stripped_header_footer_lines' => (int) ($encodingMeta['stripped_header_footer_lines'] ?? 0),
                'headings_detected' => (int) ($encodingMeta['headings_detected'] ?? 0),
                'extractor' => (string) ($encodingMeta['extractor'] ?? 'default'),
                'pages_passed' => (int) ($encodingMeta['pages_passed'] ?? 0),
                'pages_degraded' => (int) ($encodingMeta['pages_degraded'] ?? 0),
                'pages_poor' => (int) ($encodingMeta['pages_poor'] ?? 0),
                'pages_vision_extracted' => (int) ($encodingMeta['pages_vision_extracted'] ?? 0),
                'pages_vision_failed' => (int) ($encodingMeta['pages_vision_failed'] ?? 0),
                'vision_enabled' => (bool) ($encodingMeta['vision_enabled'] ?? false),
                'vision_duration_ms' => (int) ($encodingMeta['vision_duration_ms'] ?? 0),
                'activated_at' => $activatedAt->toISOString(),
            ];

            // 4. Version-safe atomic commit: replace chunks ONLY for this revision, then switch active_indexed_revision_id
            DB::transaction(function () use ($document, $revision, $extracted, $chunks, $vectors, $provider, $model, $indexingMetadata, $classification, $activatedAt): void {
                CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->delete();
                CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->delete();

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
                        'metadata' => $dto->metadata !== [] ? $dto->metadata : null,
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
                    'indexed_at' => $activatedAt,
                    'activated_at' => $activatedAt,
                    'indexing_metadata' => $indexingMetadata,
                ])->save();

                // Activate this revision atomically without disturbing previous live revisions if a newer one isn't approved
                $docUpdates = [];
                if (($revision->is_current || (int) $document->current_revision_id === (int) $revision->id)
                    && $document->status === CompanyDocument::STATUS_APPROVED
                ) {
                    $docUpdates['active_indexed_revision_id'] = $revision->id;
                }

                if (! $document->ai_classification_verified) {
                    $docUpdates['ai_document_type'] = $classification['ai_document_type'];
                    $docUpdates['ai_subject'] = $classification['ai_subject'];
                    $docUpdates['ai_primary_language'] = $classification['ai_primary_language'];
                }

                if ($docUpdates !== []) {
                    CompanyDocument::withoutSyncingToSearch(function () use ($document, $docUpdates): void {
                        $document->forceFill($docUpdates)->save();
                    });
                }
            });

            $this->logStage($revision, 'index', 'completed', count($chunks), $startedAt);
        } catch (Throwable $e) {
            // Never leave partial chunks for THIS revision, and NEVER touch `active_indexed_revision_id`
            // so the previous working revision remains live and searchable with zero downtime.
            CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->delete();
            CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->delete();

            $safeError = mb_substr($e->getMessage(), 0, 500);
            $failureMetadata = [
                'extraction_duration_ms' => $extractMs,
                'embedding_duration_ms' => $embedMs,
                'total_duration_ms' => (int) round((microtime(true) - $startedAt) * 1000),
                'reused_chunks' => $reusedCount,
                'embedded_chunks' => $embeddedCount,
                'provider' => $provider,
                'model' => $model,
                'batch_stats' => $this->embeddingService->lastBatchStats(),
                'failed_at' => now()->toISOString(),
            ];

            $revision->forceFill([
                'indexing_status' => CompanyDocumentRevision::INDEXING_FAILED,
                'indexing_error' => $safeError,
                'indexing_metadata' => $failureMetadata,
            ])->save();

            $this->logStage($revision, 'index', 'failed', 0, $startedAt, $safeError);

            Log::warning('Document Intelligence indexing failed', [
                'document_id' => $document->id,
                'revision_id' => $revision->id,
                'exception' => $e::class,
            ]);
        }
    }

    /**
     * Safely mark a revision as failed and clean up only THAT revision's partial chunks/embeddings.
     * NEVER modifies `company_documents.active_indexed_revision_id` so prior working revisions stay live.
     */
    public function markRevisionFailed(
        CompanyDocumentRevision $revision,
        string $errorMessage,
        ?float $startedAt = null
    ): void {
        CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->delete();
        CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->delete();

        $safeError = mb_substr(trim($errorMessage) !== '' ? trim($errorMessage) : 'Indexing failed unexpectedly.', 0, 500);

        $revision->forceFill([
            'indexing_status' => CompanyDocumentRevision::INDEXING_FAILED,
            'indexing_error' => $safeError,
        ])->save();

        $this->logStage(
            $revision,
            'index',
            'failed',
            0,
            $startedAt ?? microtime(true),
            $safeError
        );
    }

    /**
     * Automatically recover revisions stuck in `processing` beyond the configured timeout threshold
     * (e.g., after a PHP fatal OOM, SIGKILL, or queue worker crash).
     */
    public function markStaleProcessingAsFailed(?int $staleMinutes = null): int
    {
        $minutes = max(1, $staleMinutes ?? (int) config('document_intelligence.indexing.stale_processing_minutes', 10));
        $cutoff = now()->subMinutes($minutes);

        $staleRevisions = CompanyDocumentRevision::query()
            ->where('indexing_status', CompanyDocumentRevision::INDEXING_PROCESSING)
            ->where('updated_at', '<', $cutoff)
            ->get();

        $recovered = 0;
        foreach ($staleRevisions as $rev) {
            // Do NOT abort revisions that are actively progressing via decoupled embedding batches
            $hasActiveBatches = CompanyDocumentEmbeddingBatch::query()
                ->where('company_document_revision_id', $rev->id)
                ->whereIn('status', [
                    CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                    CompanyDocumentEmbeddingBatch::STATUS_PROCESSING,
                    CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
                    CompanyDocumentEmbeddingBatch::STATUS_PAUSED,
                ])
                ->exists();

            if ($hasActiveBatches) {
                continue;
            }

            $this->markRevisionFailed(
                $rev,
                "Indexing timed out or worker terminated unexpectedly after exceeding {$minutes} minutes. Please re-index."
            );
            $recovered++;
        }

        return $recovered;
    }

    /**
     * Decoupled Phase 1 for Free-Tier Bulk Indexing:
     * Extract text, chunk, copy reusable SHA-256 vectors (matching provider+model+dimensions),
     * persist chunks, and create persistent `CompanyDocumentEmbeddingBatch` rows ONLY for unembedded chunks.
     * NEVER deletes completed batches or alters `active_indexed_revision_id` until finalized.
     *
     * @return array{completed: bool, batch_ids: array<int, int>, total_chunks: int, reused_chunks: int}
     */
    public function prepareRevisionBatches(CompanyDocumentRevision $revision): array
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

            return ['completed' => true, 'batch_ids' => [], 'total_chunks' => 0, 'reused_chunks' => 0];
        }

        $provider = $this->embeddingService->providerName();
        $model = $this->embeddingService->modelName();

        // Idempotent resume: if batches already exist for this revision, never duplicate or re-extract!
        $existingBatches = CompanyDocumentEmbeddingBatch::query()
            ->where('company_document_revision_id', $revision->id)
            ->orderBy('batch_number')
            ->get();

        if ($existingBatches->isNotEmpty()) {
            $pendingIds = $existingBatches
                ->where('status', '!=', CompanyDocumentEmbeddingBatch::STATUS_COMPLETED)
                ->pluck('id')
                ->map(static fn ($id): int => (int) $id)
                ->values()
                ->all();

            if ($pendingIds === []) {
                $this->finalizeAndActivateRevision($revision);

                return [
                    'completed' => true,
                    'batch_ids' => [],
                    'total_chunks' => CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->count(),
                    'reused_chunks' => 0,
                ];
            }

            return [
                'completed' => false,
                'batch_ids' => $pendingIds,
                'total_chunks' => CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->count(),
                'reused_chunks' => 0,
            ];
        }

        $revision->forceFill([
            'indexing_status' => CompanyDocumentRevision::INDEXING_PROCESSING,
            'indexing_error' => null,
        ])->save();

        $extractStarted = microtime(true);
        $extracted = $this->extractRevisionContent($document, $revision);
        $extractMs = (int) round((microtime(true) - $extractStarted) * 1000);
        $this->logStage($revision, 'extract', 'completed', (int) ($extracted->pageCount ?? 0), $extractStarted);

        $encodingMeta = $extracted->extractionMetadata;
        if ($encodingMeta === []) {
            $inspected = $this->encodingService->inspect($extracted->fullText());
            $encodingMeta = [
                'stripped_header_footer_lines' => 0,
                'headings_detected' => 0,
                'detected_language' => $inspected['language'],
                'detected_encoding' => $inspected['encoding'],
                'encoding_warnings' => $inspected['warnings'],
            ];
        }

        $chunkStarted = microtime(true);
        $chunks = $this->chunkingService->chunk($extracted, (string) $document->title);
        if ($chunks === []) {
            throw new RuntimeException('No indexable text chunks could be created from this document.');
        }
        $this->logStage($revision, 'chunk', 'completed', count($chunks), $chunkStarted);

        // Reuse existing embeddings matching document + provider + model + valid dimensions + SHA-256 content_hash
        $chunkHashes = array_values(array_unique(array_map(static fn ($c): string => $c->contentHash, $chunks)));
        $reusableVectors = [];
        if ($chunkHashes !== []) {
            $existingRows = CompanyDocumentChunk::query()
                ->join('company_document_embeddings as e', 'e.chunk_id', '=', 'company_document_chunks.id')
                ->where('company_document_chunks.company_document_id', $document->id)
                ->where('e.provider', $provider)
                ->where('e.model', $model)
                ->where('e.dimensions', '>', 0)
                ->whereIn('company_document_chunks.content_hash', $chunkHashes)
                ->get(['company_document_chunks.content_hash', 'e.vector', 'e.dimensions']);

            foreach ($existingRows as $row) {
                $vec = is_string($row->vector) ? json_decode($row->vector, true) : $row->vector;
                if (is_array($vec) && $vec !== [] && count($vec) === (int) $row->dimensions) {
                    $reusableVectors[(string) $row->content_hash] = $vec;
                }
            }
        }

        $classification = $this->classifierService->classify($document, $extracted, $chunks);
        $batchSize = max(1, min(50, (int) config('document_intelligence.embeddings.batch_size', 50)));
        $maxBatchTokens = max(500, (int) config('document_intelligence.embeddings.max_batch_tokens', 24000));
        $maxAttempts = max(1, (int) config('document_intelligence.embeddings.max_batch_attempts', 8));

        $reusedCount = 0;
        $createdBatchIds = [];

        DB::transaction(function () use (
            $document,
            $revision,
            $extracted,
            $chunks,
            $reusableVectors,
            $provider,
            $model,
            $batchSize,
            $maxBatchTokens,
            $maxAttempts,
            $extractMs,
            $encodingMeta,
            $classification,
            &$reusedCount,
            &$createdBatchIds
        ): void {
            CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->delete();
            CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->delete();

            $unembeddedChunks = [];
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
                    'metadata' => $dto->metadata !== [] ? $dto->metadata : null,
                ]);

                if (isset($reusableVectors[$dto->contentHash])) {
                    $vec = $reusableVectors[$dto->contentHash];
                    CompanyDocumentEmbedding::create([
                        'chunk_id' => $chunkModel->id,
                        'company_document_id' => $document->id,
                        'company_document_revision_id' => $revision->id,
                        'provider' => $provider,
                        'model' => $model,
                        'dimensions' => count($vec),
                        'vector' => $vec,
                    ]);
                    $reusedCount++;
                } else {
                    $unembeddedChunks[] = $chunkModel;
                }
            }

            // Pack unembedded chunks into persistent token-aware batches (never exceeding 50 chunks)
            $currentIds = [];
            $currentTokens = 0;
            $batchNumber = 1;

            foreach ($unembeddedChunks as $chunkModel) {
                $estTokens = max(1, (int) $chunkModel->token_estimate) + 10;
                if ($currentIds !== [] && (count($currentIds) >= $batchSize || ($currentTokens + $estTokens) > $maxBatchTokens)) {
                    $batch = CompanyDocumentEmbeddingBatch::create([
                        'company_document_id' => $document->id,
                        'company_document_revision_id' => $revision->id,
                        'batch_number' => $batchNumber++,
                        'chunk_ids' => $currentIds,
                        'chunk_count' => count($currentIds),
                        'provider' => $provider,
                        'model' => $model,
                        'status' => CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                        'attempts' => 0,
                        'max_attempts' => $maxAttempts,
                    ]);
                    $createdBatchIds[] = (int) $batch->id;
                    $currentIds = [];
                    $currentTokens = 0;
                }

                $currentIds[] = (int) $chunkModel->id;
                $currentTokens += $estTokens;
            }

            if ($currentIds !== []) {
                $batch = CompanyDocumentEmbeddingBatch::create([
                    'company_document_id' => $document->id,
                    'company_document_revision_id' => $revision->id,
                    'batch_number' => $batchNumber,
                    'chunk_ids' => $currentIds,
                    'chunk_count' => count($currentIds),
                    'provider' => $provider,
                    'model' => $model,
                    'status' => CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                    'attempts' => 0,
                    'max_attempts' => $maxAttempts,
                ]);
                $createdBatchIds[] = (int) $batch->id;
            }

            $revision->forceFill([
                'page_count' => $extracted->pageCount,
                'indexing_metadata' => [
                    'mode' => 'resumable_batch',
                    'extraction_duration_ms' => $extractMs,
                    'total_pages' => (int) ($extracted->pageCount ?? 0),
                    'total_chunks' => count($chunks),
                    'reused_chunks' => $reusedCount,
                    'pending_chunks' => count($unembeddedChunks),
                    'total_batches' => count($createdBatchIds),
                    'provider' => $provider,
                    'model' => $model,
                    'detected_language' => $encodingMeta['detected_language'] ?? $classification['ai_primary_language'],
                    'detected_encoding' => $encodingMeta['detected_encoding'] ?? 'unicode',
                    'encoding_warnings' => $encodingMeta['encoding_warnings'] ?? [],
                    'stripped_header_footer_lines' => (int) ($encodingMeta['stripped_header_footer_lines'] ?? 0),
                    'headings_detected' => (int) ($encodingMeta['headings_detected'] ?? 0),
                    'extractor' => (string) ($encodingMeta['extractor'] ?? 'default'),
                    'pages_passed' => (int) ($encodingMeta['pages_passed'] ?? 0),
                    'pages_degraded' => (int) ($encodingMeta['pages_degraded'] ?? 0),
                    'pages_poor' => (int) ($encodingMeta['pages_poor'] ?? 0),
                    'pages_vision_extracted' => (int) ($encodingMeta['pages_vision_extracted'] ?? 0),
                    'pages_vision_failed' => (int) ($encodingMeta['pages_vision_failed'] ?? 0),
                    'vision_enabled' => (bool) ($encodingMeta['vision_enabled'] ?? false),
                    'vision_duration_ms' => (int) ($encodingMeta['vision_duration_ms'] ?? 0),
                ],
            ])->save();

            if (! $document->ai_classification_verified) {
                CompanyDocument::withoutSyncingToSearch(function () use ($document, $classification): void {
                    $document->forceFill([
                        'ai_document_type' => $classification['ai_document_type'],
                        'ai_subject' => $classification['ai_subject'],
                        'ai_primary_language' => $classification['ai_primary_language'],
                    ])->save();
                });
            }
        });

        // 100% SHA-256 hash reuse -> activate immediately with 0 embedding API calls!
        if ($createdBatchIds === []) {
            $this->finalizeAndActivateRevision($revision->fresh('document'));

            return [
                'completed' => true,
                'batch_ids' => [],
                'total_chunks' => count($chunks),
                'reused_chunks' => $reusedCount,
            ];
        }

        $this->logStage($revision, 'embed', 'started', count($createdBatchIds), $startedAt);

        return [
            'completed' => false,
            'batch_ids' => $createdBatchIds,
            'total_chunks' => count($chunks),
            'reused_chunks' => $reusedCount,
        ];
    }

    /**
     * Validate every chunk in `$revision` has a uniform-dimension embedding, then atomically
     * switch `company_documents.active_indexed_revision_id` to `$revision->id`.
     */
    public function finalizeAndActivateRevision(CompanyDocumentRevision $revision): bool
    {
        $document = $revision->document;
        if (! $document) {
            return false;
        }

        $totalChunks = CompanyDocumentChunk::query()
            ->where('company_document_revision_id', $revision->id)
            ->count();

        if ($totalChunks === 0) {
            return false;
        }

        $totalEmbeddings = CompanyDocumentEmbedding::query()
            ->where('company_document_revision_id', $revision->id)
            ->where('dimensions', '>', 0)
            ->count();

        if ($totalEmbeddings < $totalChunks) {
            return false;
        }

        $distinctDims = CompanyDocumentEmbedding::query()
            ->where('company_document_revision_id', $revision->id)
            ->distinct()
            ->pluck('dimensions')
            ->all();

        if (count($distinctDims) !== 1 || (int) $distinctDims[0] <= 0) {
            return false;
        }

        $activatedAt = now();
        $meta = is_array($revision->indexing_metadata) ? $revision->indexing_metadata : [];
        $reused = (int) ($meta['reused_chunks'] ?? 0);
        $meta['total_chunks'] = $totalChunks;
        $meta['embedded_chunks'] = max(0, $totalChunks - $reused);
        $meta['dimensions'] = (int) $distinctDims[0];
        $meta['activated_at'] = $activatedAt->toISOString();

        DB::transaction(function () use ($document, $revision, $activatedAt, $meta): void {
            $revision->forceFill([
                'indexing_status' => CompanyDocumentRevision::INDEXING_COMPLETED,
                'indexing_error' => null,
                'indexed_at' => $activatedAt,
                'activated_at' => $activatedAt,
                'indexing_metadata' => $meta,
            ])->save();

            if (($revision->is_current || (int) $document->current_revision_id === (int) $revision->id)
                && $document->status === CompanyDocument::STATUS_APPROVED
            ) {
                CompanyDocument::withoutSyncingToSearch(function () use ($document, $revision): void {
                    $document->forceFill([
                        'active_indexed_revision_id' => $revision->id,
                    ])->save();
                });
            }
        });

        $this->logStage($revision, 'index', 'completed', $totalChunks, microtime(true));

        return true;
    }

    /**
     * VPS restart recovery: reset batches stuck in `processing` back to `retrying`.
     * NEVER touches completed batches.
     */
    public function recoverStaleBatches(?int $staleMinutes = null): int
    {
        $minutes = max(1, $staleMinutes ?? (int) config('document_intelligence.indexing.stale_processing_minutes', 10));
        $cutoff = now()->subMinutes($minutes);

        return CompanyDocumentEmbeddingBatch::query()
            ->where('status', CompanyDocumentEmbeddingBatch::STATUS_PROCESSING)
            ->where(function ($q) use ($cutoff): void {
                $q->where('started_at', '<', $cutoff)
                    ->orWhere(function ($q2) use ($cutoff): void {
                        $q2->whereNull('started_at')->where('updated_at', '<', $cutoff);
                    });
            })
            ->update([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
                'next_retry_at' => now(),
                'updated_at' => now(),
            ]);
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
            pages: [new ExtractedPage(1, $document->title, $plain, [$document->title])],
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
