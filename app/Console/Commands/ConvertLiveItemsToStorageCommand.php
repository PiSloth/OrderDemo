<?php

namespace App\Console\Commands;

use App\DocumentIntelligence\Conversion\LiveItemsToStorageMigrationService;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class ConvertLiveItemsToStorageCommand extends Command
{
    protected $signature = 'documents:convert-live-to-storage
        {--type=all : Which items to convert: all, word, or sheet}
        {--dry-run : Preview conversion without writing files or modifying the database}
        {--keep-source : Keep original MySQL live word/sheet records instead of soft-deleting them}
        {--limit= : Maximum number of items to convert per type}';

    protected $description = 'Convert existing MySQL Live Word Documents and Live Knowledge Sheets into storage-backed .docx and .xlsx CompanyDocuments (OnlyOffice ready)';

    public function handle(LiveItemsToStorageMigrationService $migrationService): int
    {
        $type = strtolower((string) $this->option('type'));
        if (! in_array($type, ['all', 'word', 'sheet'], true)) {
            $this->error('Invalid --type option. Use all, word, or sheet.');

            return self::FAILURE;
        }

        $dryRun = (bool) $this->option('dry-run');
        $keepSource = (bool) $this->option('keep-source');
        $limit = $this->option('limit') !== null ? max(1, (int) $this->option('limit')) : null;
        $fallbackActor = User::query()->orderBy('id')->first();

        $rows = [];
        $counts = [
            'converted' => 0,
            'dry_run' => 0,
            'skipped' => 0,
            'failed' => 0,
        ];

        if (in_array($type, ['all', 'word'], true)) {
            $wordQuery = CompanyWordDocument::query()
                ->with(['owner', 'permissions'])
                ->orderBy('id');
            if ($limit !== null) {
                $wordQuery->limit($limit);
            }
            $wordDocs = $wordQuery->get();

            foreach ($wordDocs as $wordDoc) {
                $res = $migrationService->convertWordDocument($wordDoc, $dryRun, $keepSource, $fallbackActor);
                $counts[$res['status']] = ($counts[$res['status']] ?? 0) + 1;
                $rows[] = [
                    strtoupper($res['type']),
                    $res['source_id'],
                    Str::limit($res['title'], 36),
                    strtoupper($res['status']),
                    $this->formatBytes($res['file_size_bytes']),
                    Str::limit($res['notes'], 60),
                ];
            }
        }

        if (in_array($type, ['all', 'sheet'], true)) {
            $sheetQuery = CompanyKnowledgeSheet::query()
                ->with(['owner', 'permissions', 'rows'])
                ->orderBy('id');
            if ($limit !== null) {
                $sheetQuery->limit($limit);
            }
            $sheets = $sheetQuery->get();

            foreach ($sheets as $sheet) {
                $res = $migrationService->convertKnowledgeSheet($sheet, $dryRun, $keepSource, $fallbackActor);
                $counts[$res['status']] = ($counts[$res['status']] ?? 0) + 1;
                $rows[] = [
                    strtoupper($res['type']),
                    $res['source_id'],
                    Str::limit($res['title'], 36),
                    strtoupper($res['status']),
                    $this->formatBytes($res['file_size_bytes']),
                    Str::limit($res['notes'], 60),
                ];
            }
        }

        if ($rows === []) {
            $this->info('No MySQL Live Word Documents or Knowledge Sheets found to convert.');

            return self::SUCCESS;
        }

        $this->table(['Format', 'Source ID', 'Title', 'Status', 'Size', 'Notes'], $rows);
        $this->newLine();

        if ($dryRun) {
            $this->info(sprintf(
                '[DRY RUN] Ready: %d | Skipped: %d | Failed: %d',
                $counts['dry_run'],
                $counts['skipped'],
                $counts['failed']
            ));
        } else {
            $this->info(sprintf(
                'Conversion complete — Converted: %d | Skipped: %d | Failed: %d',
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
            return '—';
        }
        if ($bytes < 1024) {
            return "{$bytes} B";
        }
        if ($bytes < 1024 * 1024) {
            return number_format($bytes / 1024, 1) . ' KB';
        }

        return number_format($bytes / (1024 * 1024), 2) . ' MB';
    }
}
