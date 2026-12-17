<?php

namespace App\DocumentIntelligence\Jobs;

use App\DocumentIntelligence\Ingestion\IndexingService;
use App\Models\CompanyDocumentRevision;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class ProcessDocumentVersionJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 2;

    public int $timeout = 180;

    public function __construct(
        public readonly int $revisionId,
    ) {}

    public function handle(IndexingService $indexingService): void
    {
        $revision = CompanyDocumentRevision::with('document')->find($this->revisionId);
        if (! $revision) {
            return;
        }

        $indexingService->indexRevision($revision);
    }
}
