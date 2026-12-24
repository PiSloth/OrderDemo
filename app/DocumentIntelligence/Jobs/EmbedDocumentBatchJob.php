<?php

namespace App\DocumentIntelligence\Jobs;

use App\DocumentIntelligence\Exceptions\EmbeddingRateLimitException;
use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\Ingestion\GlobalEmbeddingRateLimiter;
use App\DocumentIntelligence\Ingestion\IndexingService;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentEmbeddingBatch;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class EmbedDocumentBatchJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 12;

    public int $timeout = 180;

    public function __construct(
        public readonly int $batchId,
    ) {
        $this->onQueue((string) config('document_intelligence.embeddings.queue', 'gemini-embedding'));
    }

    public function handle(
        EmbeddingService $embeddingService,
        GlobalEmbeddingRateLimiter $rateLimiter,
        IndexingService $indexingService,
    ): void {
        $batch = CompanyDocumentEmbeddingBatch::with('revision.document')->find($this->batchId);
        if (! $batch || ! $batch->revision || ! $batch->revision->document) {
            return;
        }

        // Idempotent guard: never re-embed an already completed batch
        if ($batch->status === CompanyDocumentEmbeddingBatch::STATUS_COMPLETED) {
            return;
        }

        $chunkIds = array_values(array_unique(array_map('intval', is_array($batch->chunk_ids) ? $batch->chunk_ids : [])));
        if ($chunkIds === []) {
            $batch->forceFill([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_COMPLETED,
                'completed_at' => now(),
            ])->save();
            $this->finalizeOrScheduleNext($batch, $indexingService, $rateLimiter);

            return;
        }

        // Double guard: filter out any chunk IDs that ALREADY have an embedding row for this provider/model
        $alreadyEmbeddedIds = CompanyDocumentEmbedding::query()
            ->whereIn('chunk_id', $chunkIds)
            ->where('provider', $batch->provider)
            ->where('model', $batch->model)
            ->where('dimensions', '>', 0)
            ->pluck('chunk_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $pendingIds = array_values(array_diff($chunkIds, $alreadyEmbeddedIds));
        if ($pendingIds === []) {
            $batch->forceFill([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_COMPLETED,
                'completed_at' => now(),
                'last_error' => null,
                'next_retry_at' => null,
            ])->save();
            $this->finalizeOrScheduleNext($batch, $indexingService, $rateLimiter);

            return;
        }

        $pendingChunks = CompanyDocumentChunk::query()
            ->whereIn('id', $pendingIds)
            ->orderBy('chunk_index')
            ->get(['id', 'chunk_index', 'content']);

        if ($pendingChunks->isEmpty()) {
            $batch->forceFill([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_COMPLETED,
                'completed_at' => now(),
            ])->save();
            $this->finalizeOrScheduleNext($batch, $indexingService, $rateLimiter);

            return;
        }

        // Acquire atomic shared quota + max-1 concurrency slot (ZERO sleep() blocking!)
        $slot = $rateLimiter->acquire($batch->provider, $batch->model, $pendingChunks->count());
        if (! $slot['acquired']) {
            $delay = max(3, (int) $slot['delay_seconds']);
            $nextStatus = in_array($slot['reason'], ['paused', 'daily_quota_paused'], true)
                ? CompanyDocumentEmbeddingBatch::STATUS_PAUSED
                : CompanyDocumentEmbeddingBatch::STATUS_RETRYING;

            $batch->forceFill([
                'status' => $nextStatus,
                'next_retry_at' => now()->addSeconds($delay),
            ])->save();

            if ($this->job) {
                $this->release($delay);
            }

            return;
        }

        $token = $slot['token'];

        // Mark processing & increment attempt BEFORE the HTTP call — NO DB transaction held open during API call!
        $batch->forceFill([
            'status' => CompanyDocumentEmbeddingBatch::STATUS_PROCESSING,
            'started_at' => now(),
            'attempts' => (int) $batch->attempts + 1,
        ])->save();

        $texts = [];
        foreach ($pendingChunks as $chunk) {
            $texts[$chunk->id] = (string) $chunk->content;
        }

        try {
            $vectors = $embeddingService->embedBatchSingleAttempt($texts);

            if (count($vectors) !== count($texts)) {
                throw new \RuntimeException('Embedding batch returned unexpected vector count.');
            }

            // Persist embeddings & mark batch completed in a short atomic transaction
            DB::transaction(function () use ($batch, $pendingChunks, $vectors): void {
                foreach ($pendingChunks as $chunk) {
                    $vec = $vectors[$chunk->id] ?? null;
                    if (! is_array($vec) || $vec === []) {
                        throw new \RuntimeException("Missing embedding vector for chunk ID {$chunk->id}.");
                    }

                    CompanyDocumentEmbedding::updateOrCreate(
                        ['chunk_id' => $chunk->id],
                        [
                            'company_document_id' => $batch->company_document_id,
                            'company_document_revision_id' => $batch->company_document_revision_id,
                            'provider' => $batch->provider,
                            'model' => $batch->model,
                            'dimensions' => count($vec),
                            'vector' => $vec,
                        ]
                    );
                }

                $batch->forceFill([
                    'status' => CompanyDocumentEmbeddingBatch::STATUS_COMPLETED,
                    'completed_at' => now(),
                    'last_error' => null,
                    'last_error_diagnostics' => null,
                    'next_retry_at' => null,
                ])->save();
            });

            $rateLimiter->releaseSlot($batch->provider, $batch->model, $token);
            $this->finalizeOrScheduleNext($batch, $indexingService, $rateLimiter);
        } catch (EmbeddingRateLimitException $e) {
            if ($e->isDailyQuota()) {
                $pausedUntil = $rateLimiter->recordDailyQuotaPause(
                    $batch->provider,
                    $batch->model,
                    $token,
                    $e->diagnostics
                );
                $batch->forceFill([
                    'status' => CompanyDocumentEmbeddingBatch::STATUS_PAUSED,
                    'next_retry_at' => $pausedUntil,
                    'last_error' => mb_substr($e->getMessage(), 0, 500),
                    'last_error_diagnostics' => $e->diagnostics,
                ])->save();

                return;
            }

            if ($e->isPermanentAuthOrBilling()) {
                $rateLimiter->recordPermanentPause(
                    $batch->provider,
                    $batch->model,
                    $token,
                    $e->classification,
                    $e->diagnostics
                );
                $batch->forceFill([
                    'status' => CompanyDocumentEmbeddingBatch::STATUS_FAILED,
                    'last_error' => mb_substr($e->getMessage(), 0, 500),
                    'last_error_diagnostics' => $e->diagnostics,
                    'next_retry_at' => null,
                ])->save();

                $batch->revision->forceFill([
                    'indexing_error' => mb_substr($e->getMessage(), 0, 500),
                ])->save();

                return;
            }

            // Retryable per_minute / rpm / temporary_capacity error — honor full retryDelay + jitter!
            $backoff = (int) min(120, (2 ** min((int) $batch->attempts, 5)) * 10 + random_int(2, 6));
            $delay = max($e->retryAfterSeconds, $backoff);

            $rateLimiter->recordRateLimit(
                $batch->provider,
                $batch->model,
                $token,
                $delay,
                $e->diagnostics
            );

            if ((int) $batch->attempts >= (int) $batch->max_attempts) {
                $batch->forceFill([
                    'status' => CompanyDocumentEmbeddingBatch::STATUS_FAILED,
                    'last_error' => mb_substr($e->getMessage(), 0, 500),
                    'last_error_diagnostics' => $e->diagnostics,
                    'next_retry_at' => null,
                ])->save();

                return;
            }

            $batch->forceFill([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
                'next_retry_at' => now()->addSeconds($delay),
                'last_error' => mb_substr($e->getMessage(), 0, 500),
                'last_error_diagnostics' => $e->diagnostics,
            ])->save();

            if ($this->job) {
                $this->release($delay);
            }
        } catch (Throwable $e) {
            $rateLimiter->releaseSlot($batch->provider, $batch->model, $token);
            $safeError = mb_substr($e->getMessage(), 0, 500);

            Log::warning('Embedding batch job encountered error', [
                'batch_id' => $batch->id,
                'revision_id' => $batch->company_document_revision_id,
                'exception' => $e::class,
                'message' => $safeError,
            ]);

            if ((int) $batch->attempts >= (int) $batch->max_attempts) {
                $batch->forceFill([
                    'status' => CompanyDocumentEmbeddingBatch::STATUS_FAILED,
                    'last_error' => $safeError,
                    'next_retry_at' => null,
                ])->save();

                return;
            }

            $delay = (int) min(120, (2 ** min((int) $batch->attempts, 5)) * 10 + random_int(2, 6));
            $batch->forceFill([
                'status' => CompanyDocumentEmbeddingBatch::STATUS_RETRYING,
                'next_retry_at' => now()->addSeconds($delay),
                'last_error' => $safeError,
            ])->save();

            if ($this->job) {
                $this->release($delay);
            }
        }
    }

    public function failed(?Throwable $exception): void
    {
        $batch = CompanyDocumentEmbeddingBatch::find($this->batchId);
        if (! $batch || $batch->status === CompanyDocumentEmbeddingBatch::STATUS_COMPLETED) {
            return;
        }

        $batch->forceFill([
            'status' => CompanyDocumentEmbeddingBatch::STATUS_FAILED,
            'last_error' => mb_substr($exception?->getMessage() ?: 'Embedding batch job terminated unexpectedly.', 0, 500),
        ])->save();
    }

    protected function finalizeOrScheduleNext(
        CompanyDocumentEmbeddingBatch $batch,
        IndexingService $indexingService,
        GlobalEmbeddingRateLimiter $rateLimiter,
    ): void {
        $remainingForRev = CompanyDocumentEmbeddingBatch::query()
            ->where('company_document_revision_id', $batch->company_document_revision_id)
            ->where('status', '!=', CompanyDocumentEmbeddingBatch::STATUS_COMPLETED)
            ->count();

        if ($remainingForRev === 0) {
            $indexingService->finalizeAndActivateRevision($batch->revision->fresh('document'));
        }

        // Only auto-chain when running on a real async queue (never recurse deeply in sync test runs)
        if (config('queue.default') === 'sync') {
            return;
        }

        $nextBatch = CompanyDocumentEmbeddingBatch::query()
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

        if ($nextBatch) {
            $pacing = $rateLimiter->recommendedBatchPacingSeconds((int) $nextBatch->chunk_count);
            self::dispatch($nextBatch->id)->delay(now()->addSeconds($pacing));
        }
    }
}
