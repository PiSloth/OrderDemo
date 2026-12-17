<?php

namespace App\Console\Commands;

use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetRow;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Security\Encryption\DocumentEncryptionService;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\EncryptionKeyManager;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

class RotateDocumentEncryptionKeysCommand extends Command
{
    protected $signature = 'di:rotate-encryption-keys
                            {--dry-run : Report how many records require rotation without modifying the database}
                            {--chunk=50 : Number of records to process per chunk}
                            {--uuid=* : Optionally limit rotation to specific document or sheet UUIDs}';

    protected $description = 'Re-encrypt Live Word Documents and Live Knowledge Sheets using the currently active encryption key version.';

    public function handle(
        DocumentEncryptionService $encryptionService,
        EncryptionKeyManager $keyManager,
    ): int {
        if (! $encryptionService->isEnabled()) {
            $this->error('Document encryption is not enabled or no valid keys are configured.');
            return self::FAILURE;
        }

        $activeVersion = $keyManager->activeKeyVersion();
        $dryRun = (bool) $this->option('dry-run');
        $chunkSize = max(1, (int) $this->option('chunk'));
        $uuids = array_values(array_filter((array) $this->option('uuid')));

        $this->info(sprintf(
            'Starting key rotation to active key version [%s]%s...',
            $activeVersion,
            $dryRun ? ' (DRY RUN)' : ''
        ));

        $wordRotated = 0;
        $wordSkipped = 0;
        $wordFailed = 0;

        CompanyWordDocument::withTrashed()
            ->where('is_encrypted', true)
            ->where('encryption_mode', EncryptionMetadata::MODE_SERVER_AES_256_GCM)
            ->when(! empty($uuids), fn ($q) => $q->whereIn('uuid', $uuids))
            ->orderBy('id')
            ->chunkById($chunkSize, function ($docs) use (
                $encryptionService,
                $activeVersion,
                $dryRun,
                &$wordRotated,
                &$wordSkipped,
                &$wordFailed
            ): void {
                foreach ($docs as $doc) {
                    $rawHtml = $doc->getRawOriginal('content_html');
                    $needsRotation = $doc->encryption_key_version !== $activeVersion
                        || $encryptionService->needsKeyRotation($rawHtml);

                    if (! $needsRotation) {
                        $wordSkipped++;
                        continue;
                    }

                    if ($dryRun) {
                        $wordRotated++;
                        continue;
                    }

                    try {
                        DB::transaction(function () use ($doc, $rawHtml, $encryptionService): void {
                            $plaintext = $encryptionService->decryptString(
                                is_string($rawHtml) ? $rawHtml : '',
                                $doc->uuid,
                                1,
                                'word_html',
                                requireEncrypted: true
                            );

                            $encrypted = $encryptionService->encryptString($plaintext, $doc->uuid, 1, 'word_html');

                            $doc->update([
                                'content_html' => $encrypted['payload']->toJson(),
                                'content_text' => null,
                                'encryption_mode' => $encrypted['metadata']->mode,
                                'encryption_key_version' => $encrypted['metadata']->keyVersion,
                                'encryption_metadata' => $encrypted['metadata']->toArray(),
                            ]);
                        });

                        $wordRotated++;
                    } catch (Throwable $e) {
                        $wordFailed++;
                        // Never log plaintext or key material; only UUID and error class/code
                        $this->error("Failed to rotate Word doc [{$doc->uuid}]: {$e->getMessage()}");
                    }
                }
            });

        $sheetsRotated = 0;
        $sheetsSkipped = 0;
        $sheetsFailed = 0;

        CompanyKnowledgeSheet::withTrashed()
            ->where('is_encrypted', true)
            ->where('encryption_mode', EncryptionMetadata::MODE_SERVER_AES_256_GCM)
            ->when(! empty($uuids), fn ($q) => $q->whereIn('uuid', $uuids))
            ->orderBy('id')
            ->chunkById($chunkSize, function ($sheets) use (
                $encryptionService,
                $activeVersion,
                $dryRun,
                &$sheetsRotated,
                &$sheetsSkipped,
                &$sheetsFailed
            ): void {
                foreach ($sheets as $sheet) {
                    $rawWorkbook = $sheet->getRawOriginal('workbook_data');
                    $rows = CompanyKnowledgeSheetRow::query()
                        ->where('sheet_id', $sheet->id)
                        ->orderBy('id')
                        ->get();

                    $anyRowNeedsRotation = $rows->contains(
                        fn (CompanyKnowledgeSheetRow $r) => $encryptionService->needsKeyRotation($r->cells)
                    );

                    $needsRotation = $sheet->encryption_key_version !== $activeVersion
                        || ($rawWorkbook !== null && $rawWorkbook !== '' && $encryptionService->needsKeyRotation($rawWorkbook))
                        || $anyRowNeedsRotation;

                    if (! $needsRotation) {
                        $sheetsSkipped++;
                        continue;
                    }

                    if ($dryRun) {
                        $sheetsRotated++;
                        continue;
                    }

                    try {
                        DB::transaction(function () use ($sheet, $rawWorkbook, $rows, $encryptionService): void {
                            $latestMeta = null;
                            $storedWorkbook = $rawWorkbook;

                            if ($rawWorkbook !== null && $rawWorkbook !== '') {
                                $workbook = $encryptionService->decryptArray(
                                    $rawWorkbook,
                                    $sheet->uuid,
                                    1,
                                    'sheet_workbook',
                                    requireEncrypted: true
                                );

                                if (is_array($workbook)) {
                                    $encWb = $encryptionService->encryptArray($workbook, $sheet->uuid, 1, 'sheet_workbook');
                                    $storedWorkbook = $encWb['payload']->toJson();
                                    $latestMeta = $encWb['metadata'];
                                }
                            }

                            foreach ($rows as $row) {
                                if ($row->cells === null) {
                                    continue;
                                }
                                $cells = $encryptionService->decryptArray(
                                    $row->cells,
                                    $sheet->uuid,
                                    1,
                                    'sheet_row_cells',
                                    requireEncrypted: true
                                ) ?? [];

                                $encRow = $encryptionService->encryptArray($cells, $sheet->uuid, 1, 'sheet_row_cells');
                                $row->update([
                                    'cells' => $encRow['payload']->toArray(),
                                ]);
                                $latestMeta = $latestMeta ?? $encRow['metadata'];
                            }

                            if ($latestMeta === null) {
                                $probe = $encryptionService->encryptArray([], $sheet->uuid, 1, 'sheet_row_cells');
                                $latestMeta = $probe['metadata'];
                            }

                            $sheet->update([
                                'workbook_data' => $storedWorkbook,
                                'encryption_mode' => $latestMeta->mode,
                                'encryption_key_version' => $latestMeta->keyVersion,
                                'encryption_metadata' => $latestMeta->toArray(),
                            ]);
                        });

                        $sheetsRotated++;
                    } catch (Throwable $e) {
                        $sheetsFailed++;
                        $this->error("Failed to rotate Knowledge Sheet [{$sheet->uuid}]: {$e->getMessage()}");
                    }
                }
            });

        $this->newLine();
        $this->table(
            ['Resource', $dryRun ? 'Pending Rotation' : 'Rotated', 'Already Active', 'Failed'],
            [
                ['Live Word Documents', $wordRotated, $wordSkipped, $wordFailed],
                ['Live Knowledge Sheets', $sheetsRotated, $sheetsSkipped, $sheetsFailed],
            ]
        );

        if ($wordFailed > 0 || $sheetsFailed > 0) {
            $this->warn('Some records failed rotation. Do NOT remove previous keys until all failures are resolved.');
            return self::FAILURE;
        }

        if (! $dryRun) {
            $this->info('Key rotation completed cleanly. You may verify remaining key versions before retiring old keys.');
        }

        return self::SUCCESS;
    }
}
