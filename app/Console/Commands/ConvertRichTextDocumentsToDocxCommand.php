<?php

namespace App\Console\Commands;

use App\DocumentIntelligence\Conversion\RichTextDocumentMigrationService;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class ConvertRichTextDocumentsToDocxCommand extends Command
{
    protected $signature = 'documents:convert-richtext-to-docx
        {--dry-run : Scan eligible documents and test HTML/image conversion without writing files or DB changes}
        {--id=* : Convert only specific CompanyDocument ID(s)}
        {--limit= : Maximum number of documents to convert in this run}
        {--sync-index : Run AI indexing synchronously instead of queuing}
        {--force : Re-convert even if a current .docx revision already exists}';

    protected $description = 'Convert legacy rich-text CompanyDocuments in-place to Univer Docs (.docx) files with live_edit_enabled=true and ai_enabled=true';

    public function handle(RichTextDocumentMigrationService $migrationService): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $force = (bool) $this->option('force');
        $syncIndex = (bool) $this->option('sync-index');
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
            $this->info('No eligible rich-text documents found for conversion.');

            return self::SUCCESS;
        }

        $this->info(sprintf(
            '%s %d rich-text document(s) to Univer Docs (.docx) with live_edit_enabled=true & ai_enabled=true...',
            $dryRun ? '[DRY RUN] Inspecting' : 'Converting',
            $documents->count()
        ));

        $fallbackActor = User::query()->orderBy('id')->first();

        $rows = [];
        $counts = [
            'converted' => 0,
            'dry_run' => 0,
            'skipped' => 0,
            'failed' => 0,
        ];

        foreach ($documents as $doc) {
            $result = $migrationService->convertDocument(
                document: $doc,
                dryRun: $dryRun,
                force: $force,
                syncIndex: $syncIndex,
                fallbackActor: $fallbackActor,
            );

            $status = $result['status'];
            $counts[$status] = ($counts[$status] ?? 0) + 1;

            $notes = $result['error']
                ? 'ERROR: ' . Str::limit($result['error'], 70)
                : ($result['warnings'] !== [] ? Str::limit(implode('; ', $result['warnings']), 70) : 'OK');

            $rows[] = [
                $result['id'],
                Str::limit($result['title'], 38),
                strtoupper($status),
                $result['version'] ? 'v' . $result['version'] : '—',
                $this->formatBytes($result['file_size_bytes']),
                $result['embedded_images'],
                $notes,
            ];
        }

        $this->table(
            ['ID', 'Title', 'Status', 'Version', 'Size', 'Images', 'Notes'],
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
                'Migration complete — Converted: %d | Skipped: %d | Failed: %d',
                $counts['converted'],
                $counts['skipped'],
                $counts['failed']
            ));
        }

        return $counts['failed'] > 0 ? self::FAILURE : self::SUCCESS;
    }

    protected function formatBytes(int $bytes): string
    {
        if ($bytes <= 0) {
            return '0 B';
        }
        if ($bytes < 1024) {
            return $bytes . ' B';
        }
        if ($bytes < 1048576) {
            return round($bytes / 1024, 1) . ' KB';
        }

        return round($bytes / 1048576, 2) . ' MB';
    }
}
