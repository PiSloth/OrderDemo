<?php

namespace App\Console\Commands;

use App\Models\AI\ContentCreatorGeneration;
use Illuminate\Console\Command;

class FailStaleContentCreatorGenerations extends Command
{
    protected $signature = 'content-creator:fail-stale {--minutes=10 : Age in minutes after which processing generations are marked failed}';

    protected $description = 'Mark stuck processing Content Creator generations as failed';

    public function handle(): int
    {
        $minutes = max(1, (int) $this->option('minutes'));
        $cutoff = now()->subMinutes($minutes);

        $updated = ContentCreatorGeneration::query()
            ->where('status', 'processing')
            ->where('created_at', '<', $cutoff)
            ->update([
                'status' => 'failed',
                'error_code' => 'timeout_stale',
                'updated_at' => now(),
            ]);

        $this->info("Marked {$updated} stale Content Creator generation(s) as failed.");

        return self::SUCCESS;
    }
}
