<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Jobs\EmbedDocumentBatchJob;
use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentEmbeddingBatch;
use App\Models\DocumentIntelligence\CompanyDocumentIndexingSession;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class BulkIndexingManagerService
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected GlobalEmbeddingRateLimiter $rateLimiter,
        protected EmbeddingService $embeddingService,
        protected IndexingService $indexingService,
    ) {}

    /**
     * Build permission-scoped live dashboard metrics for Bulk PDF Indexing.
     *
     * @return array<string, mixed>
     */
    public function dashboard(User $user): array
    {
        $provider = $this->embeddingService->providerName();
        $model = $this->embeddingService->modelName();
        $limiterStatus = $this->rateLimiter->status($provider, $model);
        $targetRpm = max(1, (int) $limiterStatus['target_rpm']);

        $docQuery = CompanyDocument::query()
            ->with([
                'department:id,name',
                'currentRevision:id,company_document_id,version,page_count,file_size_bytes,indexing_status,indexing_error,indexing_metadata',
            ])
            ->where('ai_enabled', true);
        $this->permissionService->scopeViewable($docQuery, $user, false);
        $docs = $docQuery->orderByDesc('updated_at')->get();

        $docIds = $docs->pluck('id')->all();
        $revIds = $docs->pluck('current_revision_id')->filter()->values()->all();

        $completedDocs = 0;
        $processingDocs = 0;
        $pendingDocs = 0;
        $failedDocs = 0;

        foreach ($docs as $doc) {
            $status = (string) ($doc->currentRevision?->indexing_status ?? CompanyDocumentRevision::INDEXING_SKIPPED);
            match ($status) {
                CompanyDocumentRevision::INDEXING_COMPLETED => $completedDocs++,
                CompanyDocumentRevision::INDEXING_PROCESSING => $processingDocs++,
                CompanyDocumentRevision::INDEXING_PENDING => $pendingDocs++,
                CompanyDocumentRevision::INDEXING_FAILED => $failedDocs++,
                default => $pendingDocs++,
            };
        }

        $totalChunks = $revIds === []
            ? 0
            : CompanyDocumentChunk::query()->whereIn('company_document_revision_id', $revIds)->count();

        $embeddedChunks = $revIds === []
            ? 0
            : CompanyDocumentEmbedding::query()
                ->whereIn('company_document_revision_id', $revIds)
                ->where('dimensions', '>', 0)
                ->count();

        $remainingChunks = max(0, $totalChunks - $embeddedChunks);
        $progressPct = $totalChunks > 0
            ? round(($embeddedChunks / $totalChunks) * 100, 1)
            : ($docs->isEmpty() ? 100.0 : 0.0);

        $batchCounts = [
            'pending' => 0,
            'processing' => 0,
            'retrying' => 0,
            'paused' => 0,
            'completed' => 0,
            'failed' => 0,
        ];
        $nextScheduledBatchAt = null;
        $lastBatchError = null;

        if ($revIds !== []) {
            $grouped = CompanyDocumentEmbeddingBatch::query()
                ->select('status', DB::raw('COUNT(*) as cnt'))
                ->whereIn('company_document_revision_id', $revIds)
                ->groupBy('status')
                ->pluck('cnt', 'status')
                ->all();

            foreach ($batchCounts as $k => $v) {
                $batchCounts[$k] = (int) ($grouped[$k] ?? 0);
            }

            $nextBatch = CompanyDocumentEmbeddingBatch::query()
                ->whereIn('company_document_revision_id', $revIds)
                ->whereIn('status', [
                    CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                    CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
                    CompanyDocumentEmbeddingBatch::STATUS_PAUSED,
                ])
                ->orderByRaw('COALESCE(next_retry_at, created_at) ASC')
                ->first(['next_retry_at']);
            $nextScheduledBatchAt = $nextBatch?->next_retry_at?->toISOString();

            $latestErr = CompanyDocumentEmbeddingBatch::query()
                ->whereIn('company_document_revision_id', $revIds)
                ->whereNotNull('last_error')
                ->orderByDesc('updated_at')
                ->first(['last_error', 'last_error_diagnostics', 'status', 'attempts', 'updated_at']);

            if ($latestErr) {
                $lastBatchError = [
                    'message' => $latestErr->last_error,
                    'status' => $latestErr->status,
                    'attempts' => (int) $latestErr->attempts,
                    'diagnostics' => $latestErr->last_error_diagnostics,
                    'updated_at' => $latestErr->updated_at?->toISOString(),
                ];
            }
        }

        // Estimate remaining chunks for unchunked pending documents too
        $unchunkedEstimatedChunks = 0;
        foreach ($docs as $doc) {
            $rev = $doc->currentRevision;
            if (! $rev) {
                continue;
            }
            if (in_array($rev->indexing_status, [
                CompanyDocumentRevision::INDEXING_PENDING,
                CompanyDocumentRevision::INDEXING_SKIPPED,
            ], true) && CompanyDocumentChunk::where('company_document_revision_id', $rev->id)->count() === 0) {
                $unchunkedEstimatedChunks += $this->estimateDocumentChunks($rev);
            }
        }

        $effectiveRemainingChunks = $remainingChunks + $unchunkedEstimatedChunks;
        $estimatedRemainingMinutes = $effectiveRemainingChunks > 0
            ? round($effectiveRemainingChunks / $targetRpm, 1)
            : 0.0;

        $sessions = CompanyDocumentIndexingSession::query()
            ->when(! $this->permissionService->isGlobalManager($user), fn ($q) => $q->where('created_by', $user->id))
            ->orderByDesc('id')
            ->limit(5)
            ->get()
            ->map(static fn (CompanyDocumentIndexingSession $s): array => [
                'uuid' => $s->uuid,
                'status' => $s->status,
                'provider' => $s->provider,
                'model' => $s->model,
                'total_documents' => $s->total_documents,
                'estimated_chunks' => $s->estimated_chunks,
                'started_at' => $s->started_at?->toISOString(),
                'paused_at' => $s->paused_at?->toISOString(),
                'completed_at' => $s->completed_at?->toISOString(),
            ])
            ->values()
            ->all();

        return [
            'summary' => [
                'total_documents' => $docs->count(),
                'completed_documents' => $completedDocs,
                'processing_documents' => $processingDocs,
                'pending_documents' => $pendingDocs,
                'failed_documents' => $failedDocs,
                'total_chunks' => $totalChunks,
                'embedded_chunks' => $embeddedChunks,
                'remaining_chunks' => $remainingChunks,
                'estimated_unchunked_chunks' => $unchunkedEstimatedChunks,
                'progress_pct' => $progressPct,
                'estimated_remaining_minutes' => $estimatedRemainingMinutes,
                'next_scheduled_batch_at' => $nextScheduledBatchAt,
                'batches' => $batchCounts,
                'last_error' => $lastBatchError,
            ],
            'rate_limiter' => $limiterStatus,
            'sessions' => $sessions,
            'can_control' => $this->permissionService->isGlobalManager($user) || $docs->contains(fn ($d) => $this->permissionService->canManage($user, $d)),
        ];
    }

    /**
     * Estimate workload (documents, chunks, minutes at target RPM) before starting a Bulk Indexing Session.
     *
     * @param  array<int, string>  $documentUuids  Optional subset of document UUIDs; empty = all needing indexing
     * @return array<string, mixed>
     */
    public function estimateWorkload(User $user, array $documentUuids = []): array
    {
        $docs = $this->resolveManageableTargetDocuments($user, $documentUuids, false);
        $targetRpm = max(1, (int) config('document_intelligence.embeddings.target_rpm', 90));
        $batchSize = max(1, min(50, (int) config('document_intelligence.embeddings.batch_size', 50)));

        $totalChunks = 0;
        foreach ($docs as $doc) {
            if ($doc->currentRevision) {
                $existingChunks = CompanyDocumentChunk::where('company_document_revision_id', $doc->currentRevision->id)->count();
                $totalChunks += $existingChunks > 0 ? $existingChunks : $this->estimateDocumentChunks($doc->currentRevision);
            }
        }

        return [
            'provider' => $this->embeddingService->providerName(),
            'model' => $this->embeddingService->modelName(),
            'target_rpm' => $targetRpm,
            'batch_size' => $batchSize,
            'total_documents' => $docs->count(),
            'estimated_chunks' => $totalChunks,
            'estimated_batches' => $totalChunks > 0 ? (int) ceil($totalChunks / $batchSize) : 0,
            'estimated_minutes' => $totalChunks > 0 ? round($totalChunks / $targetRpm, 1) : 0.0,
            'estimated_hours' => $totalChunks > 0 ? round(($totalChunks / $targetRpm) / 60, 2) : 0.0,
        ];
    }

    /**
     * Start a persistent Bulk Indexing Session and queue decoupled extraction jobs asynchronously.
     *
     * @param  array<int, string>  $documentUuids
     */
    public function startSession(User $user, array $documentUuids = [], ?string $notes = null): CompanyDocumentIndexingSession
    {
        $docs = $this->resolveManageableTargetDocuments($user, $documentUuids, false);
        $provider = $this->embeddingService->providerName();
        $model = $this->embeddingService->modelName();

        $estimatedChunks = 0;
        $docIds = [];
        $revisionsToDispatch = [];

        foreach ($docs as $doc) {
            $rev = $doc->currentRevision;
            if (! $rev) {
                continue;
            }
            $docIds[] = (int) $doc->id;
            $existingChunks = CompanyDocumentChunk::where('company_document_revision_id', $rev->id)->count();
            $estimatedChunks += $existingChunks > 0 ? $existingChunks : $this->estimateDocumentChunks($rev);
            $revisionsToDispatch[] = $rev;
        }

        $session = CompanyDocumentIndexingSession::create([
            'created_by' => $user->id,
            'status' => CompanyDocumentIndexingSession::STATUS_RUNNING,
            'provider' => $provider,
            'model' => $model,
            'document_ids' => $docIds,
            'total_documents' => count($docIds),
            'estimated_chunks' => $estimatedChunks,
            'started_at' => now(),
            'notes' => $notes,
        ]);

        foreach ($revisionsToDispatch as $rev) {
            if ($rev->indexing_status !== CompanyDocumentRevision::INDEXING_COMPLETED) {
                $rev->forceFill([
                    'indexing_status' => CompanyDocumentRevision::INDEXING_PENDING,
                    'indexing_error' => null,
                ])->save();
            }

            // Force decoupled resumable batch mode so completed chunks are never re-embedded
            ProcessDocumentVersionJob::dispatch($rev->id, true);
        }

        return $session;
    }

    /**
     * @return array<string, mixed>
     */
    public function pause(): array
    {
        $provider = $this->embeddingService->providerName();
        $model = $this->embeddingService->modelName();
        $this->rateLimiter->pause($provider, $model, 'manual_pause');

        CompanyDocumentIndexingSession::query()
            ->where('status', CompanyDocumentIndexingSession::STATUS_RUNNING)
            ->update([
                'status' => CompanyDocumentIndexingSession::STATUS_PAUSED,
                'paused_at' => now(),
            ]);

        return $this->rateLimiter->status($provider, $model);
    }

    /**
     * @return array<string, mixed>
     */
    public function resume(): array
    {
        $provider = $this->embeddingService->providerName();
        $model = $this->embeddingService->modelName();
        $this->rateLimiter->resume($provider, $model);

        CompanyDocumentIndexingSession::query()
            ->where('status', CompanyDocumentIndexingSession::STATUS_PAUSED)
            ->update([
                'status' => CompanyDocumentIndexingSession::STATUS_RUNNING,
                'paused_at' => null,
            ]);

        // Re-enable any paused batches cleanly
        CompanyDocumentEmbeddingBatch::query()
            ->where('provider', $provider)
            ->where('model', $model)
            ->where('status', CompanyDocumentEmbeddingBatch::STATUS_PAUSED)
            ->update([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                'next_retry_at' => now(),
            ]);

        $nextBatch = CompanyDocumentEmbeddingBatch::query()
            ->where('provider', $provider)
            ->where('model', $model)
            ->whereIn('status', [
                CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
            ])
            ->orderBy('company_document_revision_id')
            ->orderBy('batch_number')
            ->first();

        if ($nextBatch && config('queue.default') !== 'sync') {
            EmbedDocumentBatchJob::dispatch($nextBatch->id);
        }

        return $this->rateLimiter->status($provider, $model);
    }

    /**
     * Retry ONLY `failed` batches on manageable documents. NEVER touches `completed` batches!
     *
     * @return array{retried_batches: int, dispatched_batch_id: ?int}
     */
    public function retryFailedBatches(User $user): array
    {
        $docs = $this->resolveManageableTargetDocuments($user, [], true);
        $docIds = $docs->pluck('id')->all();
        if ($docIds === []) {
            return ['retried_batches' => 0, 'dispatched_batch_id' => null];
        }

        $failedBatches = CompanyDocumentEmbeddingBatch::query()
            ->whereIn('company_document_id', $docIds)
            ->where('status', CompanyDocumentEmbeddingBatch::STATUS_FAILED)
            ->orderBy('company_document_revision_id')
            ->orderBy('batch_number')
            ->get();

        $count = 0;
        foreach ($failedBatches as $batch) {
            $batch->forceFill([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                'attempts' => 0,
                'next_retry_at' => now(),
                'last_error' => null,
            ])->save();
            $count++;
        }

        $firstId = $failedBatches->first()?->id;
        if ($firstId && config('queue.default') !== 'sync') {
            EmbedDocumentBatchJob::dispatch((int) $firstId);
        }

        return [
            'retried_batches' => $count,
            'dispatched_batch_id' => $firstId ? (int) $firstId : null,
        ];
    }

    /**
     * Retry failed document revisions on manageable documents using decoupled resumable batch mode.
     *
     * @return array{retried_documents: int}
     */
    public function retryFailedDocuments(User $user): array
    {
        $docs = $this->resolveManageableTargetDocuments($user, [], true);
        $retried = 0;

        foreach ($docs as $doc) {
            $rev = $doc->currentRevision;
            if (! $rev || $rev->indexing_status !== CompanyDocumentRevision::INDEXING_FAILED) {
                continue;
            }

            $rev->forceFill([
                'indexing_status' => CompanyDocumentRevision::INDEXING_PENDING,
                'indexing_error' => null,
            ])->save();

            ProcessDocumentVersionJob::dispatch($rev->id, true);
            $retried++;
        }

        return ['retried_documents' => $retried];
    }

    /**
     * @param  array<int, string>  $documentUuids
     * @return \Illuminate\Support\Collection<int, CompanyDocument>
     */
    protected function resolveManageableTargetDocuments(User $user, array $documentUuids, bool $includeAllAiEnabled)
    {
        $query = CompanyDocument::query()
            ->with(['currentRevision', 'permissions', 'accessRemovals'])
            ->where('ai_enabled', true);

        if ($documentUuids !== []) {
            $query->whereIn('uuid', $documentUuids);
        }

        $this->permissionService->scopeViewable($query, $user, false);

        return $query->get()
            ->filter(fn (CompanyDocument $doc): bool => $this->permissionService->canManage($user, $doc))
            ->filter(static function (CompanyDocument $doc) use ($includeAllAiEnabled, $documentUuids): bool {
                if ($includeAllAiEnabled || $documentUuids !== []) {
                    return true;
                }
                $status = $doc->currentRevision?->indexing_status;

                return $status !== CompanyDocumentRevision::INDEXING_COMPLETED;
            })
            ->values();
    }

    protected function estimateDocumentChunks(CompanyDocumentRevision $revision): int
    {
        if ($revision->page_count && $revision->page_count > 0) {
            return (int) max(1, ceil($revision->page_count * 3.5));
        }

        $bytes = (int) ($revision->file_size_bytes ?? 0);
        if ($bytes > 0) {
            // Rough fallback for unextracted PDFs (~25 KB / chunk average, minimum 1)
            return (int) max(1, min(600, ceil($bytes / 25000)));
        }

        return 10;
    }
}
