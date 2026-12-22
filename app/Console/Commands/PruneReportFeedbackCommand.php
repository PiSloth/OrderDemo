<?php

namespace App\Console\Commands;

use App\Services\Excellent\ReportFeedbackStore;
use Illuminate\Console\Command;

class PruneReportFeedbackCommand extends Command
{
    protected $signature = 'report-feedback:prune';

    protected $description = 'Prune expired monthly JSONL report feedback entries older than 30 days';

    public function handle(ReportFeedbackStore $store): int
    {
        $result = $store->pruneExpired();

        $this->info(sprintf(
            'Report feedback pruned: %d expired entries removed, %d empty files deleted, %d active entries remaining.',
            $result['pruned_records'],
            $result['deleted_files'],
            $result['remaining_records']
        ));

        return self::SUCCESS;
    }
}
