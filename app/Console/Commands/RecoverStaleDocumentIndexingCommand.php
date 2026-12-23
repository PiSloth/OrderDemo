<?php

namespace App\Console\Commands;

use App\DocumentIntelligence\Ingestion\IndexingService;
use Illuminate\Console\Command;

class RecoverStaleDocumentIndexingCommand extends Command
{
    protected $signature = 'di:recover-stale-indexing {--minutes= : Override stale processing threshold in minutes}';

    protected $description = 'Mark document revisions stuck in processing beyond the timeout threshold as failed so they can be retried.';

    public function handle(IndexingService $indexingService): int
    {
        $minutesOption = $this->option('minutes');
        $minutes = ($minutesOption !== null && $minutesOption !== '') ? max(1, (int) $minutesOption) : null;

        $recovered = $indexingService->markStaleProcessingAsFailed($minutes);
        $this->info("Recovered {$recovered} stale document indexing revision(s).");

        return self::SUCCESS;
    }
}
