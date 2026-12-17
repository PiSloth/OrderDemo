<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Retrieval\HybridSearchService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class MigrateRichTextToLiveWordTest extends TestCase
{
    use DatabaseTransactions;

    public function test_dry_run_makes_no_database_changes(): void
    {
        $doc = $this->createEditorDocument('Dry Run Live SOP', '<p>Step 1: Open Inventory Module.</p>');

        $this->artisan('documents:migrate-richtext-to-live-word', [
            '--dry-run' => true,
            '--id' => [$doc->id],
        ])->assertSuccessful();

        $this->assertFalse(CompanyWordDocument::where('uuid', $doc->uuid)->exists());
        $this->assertFalse($doc->fresh()->trashed());
    }

    public function test_migrates_directly_to_mysql_live_word_with_images_ai_enabled_and_archives_source(): void
    {
        Storage::fake('public');
        $pngBinary = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
            true
        );
        Storage::disk('public')->put('company-documents/images/sop-step1.png', $pngBinary);

        $html = '<h1>Code Transfer SOP</h1><p>1. Open Inventory Module and check stock transfer approval.</p><p><img src="/storage/company-documents/images/sop-step1.png" alt="Inventory"></p>';
        $doc = $this->createEditorDocument('Code Transfer SOP', $html);

        $this->artisan('documents:migrate-richtext-to-live-word', [
            '--id' => [$doc->id],
            '--archive-source' => true,
        ])->assertSuccessful();

        // Source soft-deleted to prevent duplicates
        $this->assertTrue(CompanyDocument::withTrashed()->find($doc->id)->trashed());

        // Live Word created directly in MySQL with same UUID, HTML+image, plain text, ai_enabled=true
        $wordDoc = CompanyWordDocument::where('uuid', $doc->uuid)->first();
        $this->assertNotNull($wordDoc);
        $this->assertSame('Code Transfer SOP', $wordDoc->title);
        $this->assertTrue((bool) $wordDoc->ai_enabled);
        $this->assertFalse((bool) $wordDoc->is_encrypted);
        $this->assertStringContainsString('<img src="/storage/company-documents/images/sop-step1.png"', $wordDoc->content_html);
        $this->assertStringContainsString('Inventory Module', $wordDoc->content_text);

        // Verify on-demand Export DOCX from Live Word includes the embedded image
        $binary = app(WordDocumentService::class)->buildDocxBinary($wordDoc);
        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_lw_export_') . '.docx';
        file_put_contents($tmpPath, $binary);
        try {
            $zip = new ZipArchive;
            $this->assertTrue($zip->open($tmpPath) === true);
            $this->assertNotFalse($zip->getFromName('word/media/image1.png'));
            $zip->close();
        } finally {
            @unlink($tmpPath);
        }

        // Verify HybridSearchService retrieves this Live Word SOP directly from MySQL
        $user = User::query()->orderBy('id')->firstOrFail();
        $hits = app(HybridSearchService::class)->search($user, 'Inventory Module stock transfer approval');
        $this->assertNotEmpty($hits);
        $matchedUuids = array_map(static fn ($hit) => $hit->document->uuid, $hits);
        $this->assertContains($wordDoc->uuid, $matchedUuids);

        // Verify idempotency: running again skips without duplicating
        $this->artisan('documents:migrate-richtext-to-live-word', [
            '--id' => [$doc->id],
        ])->assertSuccessful();
        $this->assertSame(1, CompanyWordDocument::where('uuid', $doc->uuid)->count());
    }

    protected function createEditorDocument(string $title, string $body): CompanyDocument
    {
        $user = User::query()->orderBy('id')->firstOrFail();
        $dept = Department::query()->orderBy('id')->first();
        $type = CompanyDocumentType::query()->firstOrCreate(['name' => 'General']);

        return CompanyDocument::withoutSyncingToSearch(function () use ($title, $body, $user, $dept, $type): CompanyDocument {
            return CompanyDocument::create([
                'title' => $title,
                'body' => $body,
                'company_document_type_id' => $type->id,
                'department_id' => $dept?->id,
                'owner_id' => $user->id,
                'source_type' => CompanyDocument::SOURCE_EDITOR,
                'status' => CompanyDocument::STATUS_APPROVED,
                'visibility' => CompanyDocument::VISIBILITY_COMPANY,
                'ai_enabled' => false,
                'live_edit_enabled' => false,
                'created_by' => $user->id,
                'updated_by' => $user->id,
            ]);
        });
    }
}
