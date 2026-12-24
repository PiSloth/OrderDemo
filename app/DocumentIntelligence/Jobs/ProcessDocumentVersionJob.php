<?php

namespace App\DocumentIntelligence\Jobs;

use App\DocumentIntelligence\Ingestion\IndexingService;
use App\Models\CompanyDocumentRevision;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

class ProcessDocumentVersionJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 2;

    public int $timeout = 300;

    public function __construct(
        public readonly int $revisionId,
        public readonly bool $forceBatchMode = false,
    ) {}

    public function handle(IndexingService $indexingService): void
    {
        $revision = CompanyDocumentRevision::with('document')->find($this->revisionId);
        if (! $revision) {
            return;
        }

        $memLimit = trim((string) config('document_intelligence.indexing.memory_limit', '512M'));
        if ($memLimit !== '') {
            @ini_set('memory_limit', $memLimit);
        }

        $completedInHandle = false;
        $revisionId = $this->revisionId;

        // Safeguard against fatal PHP errors (e.g., OOM or max execution time) that bypass catch (Throwable)
        register_shutdown_function(static function () use (&$completedInHandle, $revisionId): void {
            if ($completedInHandle) {
                return;
            }

            $error = error_get_last();
            if (! is_array($error)) {
                return;
            }

            $fatalTypes = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR];
            if (! in_array((int) ($error['type'] ?? 0), $fatalTypes, true)) {
                return;
            }

            try {
                $rev = CompanyDocumentRevision::find($revisionId);
                if ($rev && $rev->indexing_status === CompanyDocumentRevision::INDEXING_PROCESSING) {
                    app(IndexingService::class)->markRevisionFailed(
                        $rev,
                        'Fatal PHP error during indexing: ' . (string) ($error['message'] ?? 'Unknown fatal error')
                    );
                }
            } catch (Throwable) {
                // Best-effort cleanup during shutdown
            }
        });

        $useBatchMode = $this->forceBatchMode
            || ((bool) config('document_intelligence.embeddings.resumable_batch_mode', true) && config('queue.default') !== 'sync');

        if ($useBatchMode) {
            $prep = $indexingService->prepareRevisionBatches($revision);
            if (! $prep['completed'] && $prep['batch_ids'] !== []) {
                EmbedDocumentBatchJob::dispatch($prep['batch_ids'][0]);
            }
        } else {
            $indexingService->indexRevision($revision);
        }
        $completedInHandle = true;
    }

    public function failed(?Throwable $exception): void
    {
        $revision = CompanyDocumentRevision::find($this->revisionId);
        if (! $revision) {
            return;
        }

        if (in_array($revision->indexing_status, [
            CompanyDocumentRevision::INDEXING_PENDING,
            CompanyDocumentRevision::INDEXING_PROCESSING,
        ], true)) {
            $message = $exception && trim($exception->getMessage()) !== ''
                ? $exception->getMessage()
                : 'Indexing job failed unexpectedly.';

            app(IndexingService::class)->markRevisionFailed($revision, $message);
        }
    }
}
