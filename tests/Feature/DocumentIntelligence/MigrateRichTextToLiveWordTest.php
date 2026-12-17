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

    public function test_non_manager_is_view_only_and_cannot_autosave_live_word_while_questions_sync_works(): void
    {
        $owner = User::query()->orderBy('id')->firstOrFail();
        $viewer = User::factory()->create([
            'department_id' => $owner->department_id,
            'suspended' => false,
        ]);

        $wordDoc = CompanyWordDocument::create([
            'title' => 'View Only SOP',
            'department_id' => $owner->department_id,
            'owner_id' => $owner->id,
            'visibility' => CompanyWordDocument::VISIBILITY_DEPARTMENT,
            'status' => 'active',
            'content_html' => '<p>SOP body</p>',
            'content_text' => 'SOP body',
            'word_count' => 2,
            'is_encrypted' => false,
            'encryption_mode' => 'none',
            'ai_enabled' => true,
            'created_by' => $owner->id,
            'updated_by' => $owner->id,
        ]);

        // Non-manager in same department can view, but can.edit & can.manage MUST be false
        $this->actingAs($viewer)
            ->getJson("/api/v1/di/word-docs/{$wordDoc->uuid}")
            ->assertOk()
            ->assertJsonPath('data.can.view', true)
            ->assertJsonPath('data.can.edit', false)
            ->assertJsonPath('data.can.manage', false);

        // Non-manager cannot autosave
        $this->actingAs($viewer)
            ->putJson("/api/v1/di/word-docs/{$wordDoc->uuid}/autosave", [
                'title' => 'Unauthorized Edit',
                'content_html' => '<p>Hacked</p>',
            ])
            ->assertForbidden();

        // Owner/manager with test-question permissions can sync questions on Live Word
        \Spatie\Permission\Models\Permission::firstOrCreate(['name' => 'test-question.view', 'guard_name' => 'web']);
        \Spatie\Permission\Models\Permission::firstOrCreate(['name' => 'test-question.create', 'guard_name' => 'web']);
        \Spatie\Permission\Models\Permission::firstOrCreate(['name' => 'test-question.update', 'guard_name' => 'web']);
        $owner->givePermissionTo(['test-question.view', 'test-question.create', 'test-question.update']);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$wordDoc->uuid}/questions/sync", [
                'questions' => [
                    [
                        'question' => 'Which module is used for Code Transfer?',
                        'question_type' => 'MULTIPLE_CHOICE',
                        'marks' => 2,
                        'document_section_reference' => 'Step 1',
                        'options' => [
                            ['answer' => 'Inventory', 'is_correct' => true],
                            ['answer' => 'Accounting', 'is_correct' => false],
                        ],
                    ],
                ],
            ])
            ->assertOk()
            ->assertJsonCount(1, 'questions');

        $this->actingAs($owner)
            ->getJson("/api/v1/di/word-docs/{$wordDoc->uuid}")
            ->assertOk()
            ->assertJsonPath('data.questions_count', 1)
            ->assertJsonPath('data.questions.0.question', 'Which module is used for Code Transfer?');
    }

    public function test_open_as_live_with_replace_source_converts_docx_with_images_and_removes_duplicate(): void
    {
        Storage::fake('public');
        Storage::fake('documents_private');

        $pngBinary = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
            true
        );
        Storage::disk('public')->put('company-documents/images/src-shot.png', $pngBinary);

        $html = '<h1>Uploaded SOP</h1><p>Check <strong>Inventory</strong> table.</p><table><tr><th>Col</th><td>Val</td></tr></table><p><img src="/storage/company-documents/images/src-shot.png" alt="Shot"></p>';
        $docxBinary = app(\App\DocumentIntelligence\Conversion\HtmlToDocxConverter::class)->convert($html, 'Uploaded SOP', false)['binary'];

        $owner = User::query()->orderBy('id')->firstOrFail();
        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_up_docx_') . '.docx';
        file_put_contents($tmpPath, $docxBinary);

        try {
            $uploaded = new \Illuminate\Http\UploadedFile(
                $tmpPath,
                'uploaded-sop.docx',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                UPLOAD_ERR_OK,
                true
            );

            $doc = app(\App\DocumentIntelligence\Documents\DocumentService::class)->createFileDocument(
                $owner,
                [
                    'title' => 'Uploaded SOP',
                    'department_id' => $owner->department_id,
                    'status' => CompanyDocument::STATUS_APPROVED,
                    'visibility' => CompanyDocument::VISIBILITY_COMPANY,
                    'ai_enabled' => false,
                ],
                $uploaded,
                false
            );

            $storedPath = $doc->currentRevision->storage_path;
            $this->assertTrue(Storage::disk('documents_private')->exists($storedPath));

            $res = $this->actingAs($owner)
                ->postJson("/api/v1/di/documents/{$doc->uuid}/open-as-live", [
                    'replace_source' => true,
                ])
                ->assertCreated()
                ->assertJsonPath('type', 'word')
                ->assertJsonPath('replaced', true);

            $newUuid = $res->json('uuid');
            $wordDoc = CompanyWordDocument::where('uuid', $newUuid)->first();
            $this->assertNotNull($wordDoc);
            $this->assertSame('Uploaded SOP', $wordDoc->title);
            $this->assertTrue((bool) $wordDoc->ai_enabled);
            $this->assertStringContainsString('<strong>Inventory</strong>', $wordDoc->content_html);
            $this->assertStringContainsString('<table>', $wordDoc->content_html);
            $this->assertStringContainsString('<img src="', $wordDoc->content_html);

            // Original CompanyDocument soft-deleted & disk file removed (no duplicate!)
            $this->assertTrue(CompanyDocument::withTrashed()->find($doc->id)->trashed());
            $this->assertFalse(Storage::disk('documents_private')->exists($storedPath));
        } finally {
            @unlink($tmpPath);
        }
    }

    public function test_folder_rename_endpoint_updates_name_and_enforces_permission(): void
    {
        $owner = User::query()->orderBy('id')->firstOrFail();
        $other = User::factory()->create(['suspended' => false]);

        $folder = \App\Models\DocumentIntelligence\CompanyDocumentFolder::create([
            'name' => 'Old SOP Folder',
            'visibility' => \App\Models\DocumentIntelligence\CompanyDocumentFolder::VISIBILITY_COMPANY,
            'department_id' => $owner->department_id,
            'created_by' => $owner->id,
        ]);

        // Unrelated non-manager cannot rename
        $this->actingAs($other)
            ->patchJson("/api/v1/di/folders/{$folder->id}", ['name' => 'Unauthorized Name'])
            ->assertForbidden();

        // Creator/manager can rename
        $this->actingAs($owner)
            ->patchJson("/api/v1/di/folders/{$folder->id}", ['name' => 'Renamed SOP Folder'])
            ->assertOk()
            ->assertJsonPath('data.name', 'Renamed SOP Folder');

        $this->assertSame('Renamed SOP Folder', $folder->fresh()->name);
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
