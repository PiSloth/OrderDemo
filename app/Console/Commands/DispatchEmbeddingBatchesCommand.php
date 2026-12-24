<?php

namespace App\Console\Commands;

use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\Ingestion\GlobalEmbeddingRateLimiter;
use App\DocumentIntelligence\Ingestion\IndexingService;
use App\DocumentIntelligence\Jobs\EmbedDocumentBatchJob;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentEmbeddingBatch;
use App\Models\DocumentIntelligence\CompanyDocumentIndexingSession;
use Illuminate\Console\Command;

class DispatchEmbeddingBatchesCommand extends Command
{
    protected $signature = 'di:dispatch-embedding-batches';

    protected $description = 'Recover stale embedding batches, sync bulk session statuses, and dispatch the next ready embedding batch respecting the global rate limiter.';

    public function handle(
        IndexingService $indexingService,
        GlobalEmbeddingRateLimiter $rateLimiter,
        EmbeddingService $embeddingService,
    ): int {
        // 1. VPS restart recovery: reset stale `processing` batches back to `retrying` (never touches completed batches!)
        $recovered = $indexingService->recoverStaleBatches();
        if ($recovered > 0) {
            $this->info("Recovered {$recovered} stale embedding batch(es).");
        }

        // 2. Sync active bulk indexing session statuses
        $this->syncSessionStatuses();

        // 3. Skip dispatching if global limiter is paused, in cooldown, or currently in-flight
        $provider = $embeddingService->providerName();
        $model = $embeddingService->modelName();
        $status = $rateLimiter->status($provider, $model);

        if ($status['is_paused']) {
            $this->line('Embedding rate limiter is paused (' . ($status['pause_reason'] ?? 'paused') . ').');

            return self::SUCCESS;
        }

        if ($status['in_flight']) {
            $this->line('An embedding batch is currently in flight.');

            return self::SUCCESS;
        }

        if (! empty($status['cooldown_until'])) {
            $this->line('Embedding rate limiter is in cooldown until ' . $status['cooldown_until'] . '.');

            return self::SUCCESS;
        }

        // Unpause batches whose daily-quota pause window has expired
        CompanyDocumentEmbeddingBatch::query()
            ->where('status', CompanyDocumentEmbeddingBatch::STATUS_PAUSED)
            ->whereNotNull('next_retry_at')
            ->where('next_retry_at', '<=', now())
            ->update([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
                'next_retry_at' => now(),
            ]);

        // 4. Pick the single next ready batch (strict FIFO by revision & batch_number)
        $nextBatch = CompanyDocumentEmbeddingBatch::query()
            ->where('provider', $provider)
            ->where('model', $model)
            ->whereIn('status', [
                CompanyDocumentEmbeddingBatch::STATUS_PENDING,
                CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
            ])
            ->where(function ($q): void {
                $q->whereNull('next_retry_at')->orWhere('next_retry_at', '<=', now());
            })
            ->orderBy('company_document_revision_id')
            ->orderBy('batch_number')
            ->first();

        if (! $nextBatch) {
            $this->line('No ready embedding batches to dispatch.');

            return self::SUCCESS;
        }

        EmbedDocumentBatchJob::dispatch($nextBatch->id);
        $this->info("Dispatched embedding batch #{$nextBatch->id} (revision {$nextBatch->company_document_revision_id}, batch {$nextBatch->batch_number}).");

        return self::SUCCESS;
    }

    protected function syncSessionStatuses(): void
    {
        $activeSessions = CompanyDocumentIndexingSession::query()
            ->whereIn('status', [
                CompanyDocumentIndexingSession::STATUS_RUNNING,
                CompanyDocumentIndexingSession::STATUS_PAUSED,
            ])
            ->get();

        foreach ($activeSessions as $session) {
            $docIds = array_values(array_unique(array_map('intval', is_array($session->document_ids) ? $session->document_ids : [])));
            if ($docIds === []) {
                continue;
            }

            $revisions = CompanyDocumentRevision::query()
                ->whereIn('company_document_id', $docIds)
                ->where('is_current', true)
                ->get(['id', 'indexing_status']);

            if ($revisions->isEmpty()) {
                continue;
            }

            $hasInProgress = $revisions->contains(static fn ($r): bool => in_array($r->indexing_status, [
                CompanyDocumentRevision::INDEXING_PENDING,
                CompanyDocumentRevision::INDEXING_PROCESSING,
            ], true));

            if (! $hasInProgress) {
                $hasFailed = $revisions->contains(static fn ($r): bool => $r->indexing_status === CompanyDocumentRevision::INDEXING_FAILED);
                $session->forceFill([
                    'status' => $hasFailed
                        ? CompanyDocumentIndexingSession::STATUS_COMPLETED_WITH_ERRORS
                        : CompanyDocumentIndexingSession::STATUS_COMPLETED,
                    'completed_at' => now(),
                ])->save();
            }
        }
    }
}
