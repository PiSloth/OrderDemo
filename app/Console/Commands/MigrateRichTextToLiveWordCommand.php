<?php

namespace App\Console\Commands;

use App\DocumentIntelligence\Conversion\RichTextToLiveWordMigrationService;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class MigrateRichTextToLiveWordCommand extends Command
{
    protected $signature = 'documents:migrate-richtext-to-live-word
        {--dry-run : Preview eligible rich-text documents without writing to MySQL}
        {--id=* : Migrate only specific CompanyDocument ID(s)}
        {--limit= : Maximum number of documents to migrate in this run}
        {--archive-source : Soft-delete the source CompanyDocument (and remove any generated .docx file) to avoid duplicates in Drive}
        {--force : Overwrite/update an existing Live Word document with the same UUID}';

    protected $description = 'Migrate legacy rich-text CompanyDocuments directly into MySQL company_word_documents (Live Word) with ai_enabled=true and no extra disk storage';

    public function handle(RichTextToLiveWordMigrationService $migrationService): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $force = (bool) $this->option('force');
        $archiveSource = (bool) $this->option('archive-source');
        $limit = $this->option('limit') !== null ? max(1, (int) $this->option('limit')) : null;

        $ids = collect((array) $this->option('id'))
            ->flatMap(fn ($val) => explode(',', (string) $val))
            ->map(fn ($val) => (int) trim($val))
            ->filter(fn ($id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        $query = $migrationService->eligibleQuery($ids, $force);
        if ($limit !== null) {
            $query->limit($limit);
        }

        $documents = $query->get();

        if ($documents->isEmpty()) {
            $this->info('No eligible rich-text documents found for Live Word migration.');

            return self::SUCCESS;
        }

        $this->info(sprintf(
            '%s %d rich-text document(s) directly into MySQL Live Word (ai_enabled=true%s)...',
            $dryRun ? '[DRY RUN] Inspecting' : 'Migrating',
            $documents->count(),
            $archiveSource ? ', archiving source to prevent duplicates' : ''
        ));

        $fallbackActor = User::query()->orderBy('id')->first();

        $rows = [];
        $counts = [
            'migrated' => 0,
            'dry_run' => 0,
            'skipped' => 0,
            'failed' => 0,
        ];

        foreach ($documents as $doc) {
            $res = $migrationService->migrateDocument(
                document: $doc,
                dryRun: $dryRun,
                force: $force,
                archiveSource: $archiveSource,
                fallbackActor: $fallbackActor,
            );

            $status = $res['status'];
            $counts[$status] = ($counts[$status] ?? 0) + 1;

            $notes = $res['error']
                ? 'ERROR: ' . Str::limit($res['error'], 65)
                : ($res['warnings'] !== [] ? Str::limit(implode('; ', $res['warnings']), 65) : ($res['archived_source'] ? 'OK (source archived)' : 'OK'));

            $rows[] = [
                $res['id'],
                Str::limit($res['title'], 36),
                strtoupper($status),
                $res['word_doc_id'] ? '#' . $res['word_doc_id'] : '—',
                $res['word_count'],
                $res['images_count'],
                $notes,
            ];
        }

        $this->table(
            ['Src ID', 'Title', 'Status', 'Live Word ID', 'Words', 'Images', 'Notes'],
            $rows
        );

        $this->newLine();
        if ($dryRun) {
            $this->info(sprintf(
                'Dry run complete — Ready: %d | Skipped: %d | Failed: %d',
                $counts['dry_run'],
                $counts['skipped'],
                $counts['failed']
            ));
        } else {
            $this->info(sprintf(
                'Migration complete — Migrated: %d | Skipped: %d | Failed: %d',
                $counts['migrated'],
                $counts['skipped'],
                $counts['failed']
            ));
        }

        return $counts['failed'] > 0 ? self::FAILURE : self::SUCCESS;
    }
}
