<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeJwtService;
use App\DocumentIntelligence\OnlyOffice\WorkbookToXlsxConverter;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentPermission;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Role;
use Tests\TestCase;
use ZipArchive;

class OnlyOfficeLiveEditorTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');

        config([
            'onlyoffice.enabled' => true,
            'onlyoffice.url' => 'https://docs.shwetatar.com',
            'onlyoffice.jwt_secret' => 'test-onlyoffice-jwt-secret-123456',
            'onlyoffice.callback_base_url' => 'http://localhost',
            'onlyoffice.storage_disk' => 'documents_private',
        ]);
    }

    public function test_jwt_service_encodes_and_verifies_hs256_tokens(): void
    {
        $jwt = app(OnlyOfficeJwtService::class);
        $token = $jwt->encode(['document' => ['key' => 'word_test_r1'], 'status' => 2]);

        $this->assertNotSame('', $token);
        $decoded = $jwt->decode($token);

        $this->assertIsArray($decoded);
        $this->assertSame('word_test_r1', $decoded['document']['key'] ?? null);
        $this->assertSame(2, $decoded['status'] ?? null);
        $this->assertNull($jwt->decode($token . 'tampered'));
    }

    public function test_workbook_to_xlsx_converter_builds_valid_xlsx_archive(): void
    {
        $converter = app(WorkbookToXlsxConverter::class);
        $binary = $converter->convert(
            workbookData: null,
            columnsSchema: [
                ['key' => 'item', 'label' => 'Item', 'type' => 'text', 'width' => 180],
                ['key' => 'qty', 'label' => 'Qty', 'type' => 'number', 'width' => 100],
            ],
            rows: [
                ['cells' => ['item' => 'Laptop', 'qty' => 3]],
            ],
            title: 'Inventory',
        );

        $this->assertSame('PK', substr($binary, 0, 2));

        $tmp = tempnam(sys_get_temp_dir(), 'test_xlsx_');
        file_put_contents($tmp, $binary);
        try {
            $zip = new ZipArchive();
            $this->assertTrue($zip->open($tmp) === true);
            $sheetXml = $zip->getFromName('xl/worksheets/sheet1.xml');
            $zip->close();

            $this->assertIsString($sheetXml);
            $this->assertStringContainsString('Laptop', $sheetXml);
            $this->assertStringContainsString('<v>3</v>', $sheetXml);
        } finally {
            @unlink($tmp);
        }
    }

    public function test_live_word_doc_config_file_stream_and_callback_save_flow(): void
    {
        $user = User::factory()->create();
        $doc = app(WordDocumentService::class)->create($user, [
            'title' => 'SOP OnlyOffice Test',
            'content_html' => '<h1>SOP OnlyOffice Test</h1><p>Initial body paragraph.</p>',
            'visibility' => 'company',
            'is_encrypted' => false,
        ]);

        // 1. Authenticated user requests OnlyOffice editor config
        $configRes = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/word/{$doc->uuid}/config");

        $configRes->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('documentServerUrl', 'https://docs.shwetatar.com')
            ->assertJsonPath('config.documentType', 'word')
            ->assertJsonPath('config.document.fileType', 'docx')
            ->assertJsonPath('config.document.permissions.edit', true);

        $fileUrl = $configRes->json('config.document.url');
        $callbackUrl = $configRes->json('config.editorConfig.callbackUrl');
        $token = $configRes->json('config.token');

        $this->assertNotEmpty($fileUrl);
        $this->assertNotEmpty($callbackUrl);
        $this->assertNotEmpty($token);

        // 2. OnlyOffice server downloads the .docx via the signed file URL
        $fileRes = $this->get($fileUrl);
        $fileRes->assertOk();
        $initialBinary = $fileRes->getContent();
        $this->assertSame('PK', substr($initialBinary, 0, 2));

        // 3. Callback without JWT must be rejected when JWT secret is configured
        $this->postJson($callbackUrl, [
            'status' => 2,
            'url' => 'https://docs.shwetatar.com/cache/files/updated.docx',
        ])->assertStatus(403);

        // 4. Valid JWT callback with status=2 downloads updated .docx and bumps revision
        Http::fake([
            'https://docs.shwetatar.com/cache/files/updated.docx' => Http::response($initialBinary, 200),
        ]);

        $jwt = app(OnlyOfficeJwtService::class);
        $cbPayload = [
            'status' => 2,
            'url' => 'https://docs.shwetatar.com/cache/files/updated.docx',
            'users' => [(string) $user->id],
        ];
        $cbToken = $jwt->encode($cbPayload);

        $cbRes = $this->withHeaders(['Authorization' => "Bearer {$cbToken}"])
            ->postJson($callbackUrl, $cbPayload);

        $cbRes->assertOk()->assertExactJson(['error' => 0]);

        $doc->refresh();
        $this->assertSame(2, $doc->onlyoffice_revision);
        $this->assertNotEmpty($doc->onlyoffice_file_path);
        Storage::disk('documents_private')->assertExists($doc->onlyoffice_file_path);
    }

    public function test_live_sheet_config_file_stream_and_forcesave_callback_flow(): void
    {
        $user = User::factory()->create();
        $sheet = app(KnowledgeSheetService::class)->create($user, [
            'title' => 'Budget Sheet',
            'visibility' => 'company',
            'is_encrypted' => false,
        ]);

        $configRes = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/sheet/{$sheet->uuid}/config");

        $configRes->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('config.documentType', 'cell')
            ->assertJsonPath('config.document.fileType', 'xlsx');

        $fileUrl = $configRes->json('config.document.url');
        $callbackUrl = $configRes->json('config.editorConfig.callbackUrl');

        $fileRes = $this->get($fileUrl);
        $fileRes->assertOk();
        $xlsxBinary = $fileRes->getContent();
        $this->assertSame('PK', substr($xlsxBinary, 0, 2));

        // Force-save (status 6) should persist file WITHOUT incrementing revision mid-session
        Http::fake([
            'https://docs.shwetatar.com/cache/files/sheet-forcesave.xlsx' => Http::response($xlsxBinary, 200),
        ]);

        $jwt = app(OnlyOfficeJwtService::class);
        $cbPayload = [
            'status' => 6,
            'url' => 'https://docs.shwetatar.com/cache/files/sheet-forcesave.xlsx',
            'users' => [(string) $user->id],
        ];
        $cbToken = $jwt->encode($cbPayload);

        $this->withHeaders(['Authorization' => "Bearer {$cbToken}"])
            ->postJson($callbackUrl, $cbPayload)
            ->assertOk()
            ->assertExactJson(['error' => 0]);

        $sheet->refresh();
        $this->assertSame(1, $sheet->onlyoffice_revision);
        Storage::disk('documents_private')->assertExists($sheet->onlyoffice_file_path);

        // When all users close after a force-save, OnlyOffice sends status=4 -> should bump revision
        $closePayload = ['status' => 4];
        $closeToken = $jwt->encode($closePayload);

        $this->withHeaders(['Authorization' => "Bearer {$closeToken}"])
            ->postJson($callbackUrl, $closePayload)
            ->assertOk()
            ->assertExactJson(['error' => 0]);

        $sheet->refresh();
        $this->assertSame(2, $sheet->onlyoffice_revision);
    }

    public function test_client_e2ee_word_doc_falls_back_to_browser_editor(): void
    {
        $user = User::factory()->create();
        $envelope = json_encode([
            '__enc' => 1,
            'v' => 2,
            'mode' => 'client_passphrase_e2ee',
            'alg' => 'aes-256-gcm',
            'iv' => base64_encode(random_bytes(12)),
            'ct' => base64_encode('encrypted-ciphertext'),
        ]);

        $doc = app(WordDocumentService::class)->create($user, [
            'title' => 'Secret E2EE Doc',
            'content_html' => $envelope,
            'visibility' => 'restricted',
            'encryption_mode' => 'client_passphrase_e2ee',
            'encryption_metadata' => [
                'mode' => 'client_passphrase_e2ee',
                'alg' => 'aes-256-gcm',
                'kdf' => 'PBKDF2-SHA-256',
                'kdf_iterations' => 250000,
                'pw_salt' => base64_encode(random_bytes(16)),
                'pw_iv' => base64_encode(random_bytes(12)),
                'wrapped_dek_pw' => base64_encode(random_bytes(32)),
            ],
        ]);

        $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/word/{$doc->uuid}/config")
            ->assertOk()
            ->assertJsonPath('enabled', false)
            ->assertJsonPath('reason', 'e2ee');
    }

    public function test_uploaded_document_opens_directly_in_onlyoffice_and_saves_new_version(): void
    {
        $user = User::factory()->create();

        // Build a valid minimal .docx binary via WordDocumentService
        $tempWord = app(WordDocumentService::class)->create($user, [
            'title' => 'Seed Docx',
            'content_html' => '<p>Uploaded file test content.</p>',
            'visibility' => 'company',
            'is_encrypted' => false,
        ]);
        $docxBinary = app(WordDocumentService::class)->buildDocxBinary($tempWord);

        $tmpFile = tempnam(sys_get_temp_dir(), 'test_upload_') . '.docx';
        file_put_contents($tmpFile, $docxBinary);

        try {
            $uploadedFile = new UploadedFile(
                $tmpFile,
                'company-policy.docx',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                UPLOAD_ERR_OK,
                true,
            );

            $departmentId = Department::query()->value('id') ?? Department::create(['name' => 'Test Dept'])->id;

            $doc = app(DocumentService::class)->createFileDocument(
                $user,
                [
                    'title' => 'Company Policy',
                    'department_id' => $departmentId,
                    'visibility' => 'company',
                    'status' => 'draft',
                ],
                $uploadedFile,
                false,
            );
        } finally {
            @unlink($tmpFile);
        }

        // 1. By default (live_edit_enabled = false), uploaded file opens directly in OnlyOffice in view mode
        $viewConfig = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/document/{$doc->uuid}/config");

        $viewConfig->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('documentServerUrl', 'https://docs.shwetatar.com')
            ->assertJsonPath('config.documentType', 'word')
            ->assertJsonPath('config.document.fileType', 'docx')
            ->assertJsonPath('config.document.permissions.edit', false)
            ->assertJsonPath('config.editorConfig.mode', 'view');

        // 2. Signed file endpoint streams the uploaded binary directly to OnlyOffice
        $fileUrl = $viewConfig->json('config.document.url');
        $fileRes = $this->get($fileUrl);
        $fileRes->assertOk();
        $this->assertSame('PK', substr($fileRes->getContent(), 0, 2));

        // 3. Enabling live_edit_enabled switches OnlyOffice to edit mode for managers
        CompanyDocument::withoutSyncingToSearch(function () use ($doc): void {
            $doc->forceFill(['live_edit_enabled' => true])->save();
        });

        $editConfig = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/document/{$doc->uuid}/config");

        $editConfig->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('config.document.permissions.edit', true)
            ->assertJsonPath('config.editorConfig.mode', 'edit');

        $callbackUrl = $editConfig->json('config.editorConfig.callbackUrl');

        // 4. Final save callback (status=2) persists a new CompanyDocumentRevision (v2) and bumps onlyoffice_revision
        Http::fake([
            'https://docs.shwetatar.com/cache/files/policy-edited.docx' => Http::response($docxBinary, 200),
        ]);

        $jwt = app(OnlyOfficeJwtService::class);
        $cbPayload = [
            'status' => 2,
            'url' => 'https://docs.shwetatar.com/cache/files/policy-edited.docx',
            'users' => [(string) $user->id],
        ];
        $cbToken = $jwt->encode($cbPayload);

        $this->withHeaders(['Authorization' => "Bearer {$cbToken}"])
            ->postJson($callbackUrl, $cbPayload)
            ->assertOk()
            ->assertExactJson(['error' => 0]);

        $doc->refresh()->load('currentRevision');
        $this->assertSame(2, $doc->currentRevision->version);
        $this->assertSame(2, $doc->onlyoffice_revision);
        $this->assertSame('Edited live in OnlyOffice', $doc->currentRevision->change_notes);
    }

    public function test_create_blank_creates_docx_and_xlsx_in_storage_and_opens_in_onlyoffice_edit_mode(): void
    {
        $user = User::factory()->create();
        $role = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $user->assignRole($role);

        // 1. Create blank Word document (.docx)
        $docxRes = $this->actingAs($user)->postJson('/api/v1/di/documents/create-blank', [
            'type' => 'docx',
            'title' => 'Quarterly SOP',
            'visibility' => 'department',
            'template' => 'sop',
        ]);

        $docxRes->assertCreated()
            ->assertJsonPath('data.title', 'Quarterly SOP')
            ->assertJsonPath('data.live_edit_enabled', true)
            ->assertJsonPath('data.current_version.file_extension', 'docx');

        $docxUuid = $docxRes->json('data.uuid');
        $this->assertSame(0, CompanyWordDocument::where('title', 'Quarterly SOP')->count());

        $docxConfig = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/document/{$docxUuid}/config");

        $docxConfig->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('config.documentType', 'word')
            ->assertJsonPath('config.document.fileType', 'docx')
            ->assertJsonPath('config.editorConfig.mode', 'edit');

        // 2. Create blank Spreadsheet (.xlsx)
        $xlsxRes = $this->actingAs($user)->postJson('/api/v1/di/documents/create-blank', [
            'type' => 'xlsx',
            'title' => 'Monthly Tracker',
            'visibility' => 'company',
        ]);

        $xlsxRes->assertCreated()
            ->assertJsonPath('data.title', 'Monthly Tracker')
            ->assertJsonPath('data.live_edit_enabled', true)
            ->assertJsonPath('data.current_version.file_extension', 'xlsx');

        $xlsxUuid = $xlsxRes->json('data.uuid');
        $this->assertSame(0, CompanyKnowledgeSheet::where('title', 'Monthly Tracker')->count());

        $xlsxConfig = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/document/{$xlsxUuid}/config");

        $xlsxConfig->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('config.documentType', 'cell')
            ->assertJsonPath('config.document.fileType', 'xlsx')
            ->assertJsonPath('config.editorConfig.mode', 'edit');
    }

    public function test_convert_live_items_to_storage_command_migrates_word_and_sheet_to_docx_and_xlsx(): void
    {
        $owner = User::factory()->create();
        $grantee = User::factory()->create();

        $wordDoc = app(WordDocumentService::class)->create($owner, [
            'title' => 'Legacy Live SOP',
            'content_html' => '<h1>Legacy Live SOP</h1><p>Important procedure details.</p>',
            'visibility' => 'restricted',
            'is_encrypted' => false,
        ]);

        CompanyWordDocumentPermission::create([
            'word_document_id' => $wordDoc->id,
            'grantee_type' => 'user',
            'grantee_id' => $grantee->id,
            'can_view' => true,
            'can_edit' => true,
            'can_download' => true,
            'can_manage' => false,
            'granted_by' => $owner->id,
        ]);

        $sheet = app(KnowledgeSheetService::class)->create($owner, [
            'title' => 'Legacy Live Sheet',
            'visibility' => 'company',
            'is_encrypted' => false,
        ]);

        // Run dry-run first: must not create CompanyDocuments or soft-delete sources
        $this->artisan('documents:convert-live-to-storage', ['--dry-run' => true])
            ->assertSuccessful();

        $this->assertSame(0, CompanyDocument::whereIn('title', ['Legacy Live SOP', 'Legacy Live Sheet'])->count());
        $this->assertNull($wordDoc->fresh()->deleted_at);
        $this->assertNull($sheet->fresh()->deleted_at);

        // Run real migration
        $this->artisan('documents:convert-live-to-storage')
            ->assertSuccessful();

        $migratedDoc = CompanyDocument::with(['currentRevision', 'permissions'])
            ->where('title', 'Legacy Live SOP')
            ->first();
        $this->assertNotNull($migratedDoc);
        $this->assertTrue($migratedDoc->live_edit_enabled);
        $this->assertSame('docx', $migratedDoc->currentRevision->file_extension);
        Storage::disk('documents_private')->assertExists($migratedDoc->currentRevision->storage_path);
        $this->assertTrue(
            $migratedDoc->permissions->contains(fn ($p) => $p->grantee_type === 'user' && (int) $p->grantee_id === $grantee->id && $p->can_manage)
        );

        $migratedSheet = CompanyDocument::with('currentRevision')
            ->where('title', 'Legacy Live Sheet')
            ->first();
        $this->assertNotNull($migratedSheet);
        $this->assertTrue($migratedSheet->live_edit_enabled);
        $this->assertSame('xlsx', $migratedSheet->currentRevision->file_extension);
        Storage::disk('documents_private')->assertExists($migratedSheet->currentRevision->storage_path);

        // Original MySQL live items are soft-deleted to prevent duplicates
        $this->assertNotNull(CompanyWordDocument::withTrashed()->find($wordDoc->id)->deleted_at);
        $this->assertNotNull(CompanyKnowledgeSheet::withTrashed()->find($sheet->id)->deleted_at);
    }

    public function test_create_blank_creates_powerpoint_and_diagram_files_in_storage(): void
    {
        $user = User::factory()->create();
        $role = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $user->assignRole($role);

        // 1. Create blank PowerPoint (.pptx)
        $pptxRes = $this->actingAs($user)->postJson('/api/v1/di/documents/create-blank', [
            'type' => 'pptx',
            'title' => 'Q4 Sales Deck',
            'visibility' => 'company',
        ]);

        $pptxRes->assertCreated()
            ->assertJsonPath('data.title', 'Q4 Sales Deck')
            ->assertJsonPath('data.live_edit_enabled', true)
            ->assertJsonPath('data.current_version.file_extension', 'pptx');

        $pptxUuid = $pptxRes->json('data.uuid');
        $pptxConfig = $this->actingAs($user)
            ->getJson("/api/v1/di/onlyoffice/document/{$pptxUuid}/config");

        $pptxConfig->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('config.documentType', 'slide')
            ->assertJsonPath('config.document.fileType', 'pptx')
            ->assertJsonPath('config.editorConfig.mode', 'edit');

        // Streamed PPTX binary must be a valid ZIP containing slide1.xml with the title
        $fileRes = $this->get($pptxConfig->json('config.document.url'));
        $fileRes->assertOk();
        $pptxBinary = $fileRes->getContent();
        $this->assertSame('PK', substr($pptxBinary, 0, 2));

        $tmp = tempnam(sys_get_temp_dir(), 'test_pptx_');
        file_put_contents($tmp, $pptxBinary);
        try {
            $zip = new ZipArchive();
            $this->assertTrue($zip->open($tmp) === true);
            $slideXml = $zip->getFromName('ppt/slides/slide1.xml');
            $zip->close();
            $this->assertIsString($slideXml);
            $this->assertStringContainsString('Q4 Sales Deck', $slideXml);
        } finally {
            @unlink($tmp);
        }

        // 2. Create blank Diagram (.drawio) & save edited version
        $diagRes = $this->actingAs($user)->postJson('/api/v1/di/documents/create-blank', [
            'type' => 'drawio',
            'title' => 'Order Workflow',
            'visibility' => 'department',
        ]);

        $diagRes->assertCreated()
            ->assertJsonPath('data.title', 'Order Workflow')
            ->assertJsonPath('data.live_edit_enabled', true)
            ->assertJsonPath('data.current_version.file_extension', 'drawio');

        $diagUuid = $diagRes->json('data.uuid');
        $updatedXml = '<mxfile host="STT Drive"><diagram id="page-1" name="Order Workflow"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Start" vertex="1" parent="1"/></root></mxGraphModel></diagram></mxfile>';

        $saveRes = $this->actingAs($user)->postJson("/api/v1/di/documents/{$diagUuid}/save-edited-version", [
            'mode' => 'diagram',
            'diagram_xml' => $updatedXml,
            'change_notes' => 'Added Start node',
        ]);

        $saveRes->assertCreated()
            ->assertJsonPath('version', 2)
            ->assertJsonPath('data.current_version.file_extension', 'drawio');
    }

    public function test_uploaded_document_test_questions_can_be_listed_and_synced(): void
    {
        $user = User::factory()->create();
        $role = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $user->assignRole($role);

        $createRes = $this->actingAs($user)->postJson('/api/v1/di/documents/create-blank', [
            'type' => 'docx',
            'title' => 'Safety SOP',
            'visibility' => 'company',
        ]);
        $createRes->assertCreated();
        $uuid = $createRes->json('data.uuid');

        // 1. Sync 2 questions (MCQ + True/False)
        $syncRes = $this->actingAs($user)->putJson("/api/v1/di/documents/{$uuid}/questions/sync", [
            'questions' => [
                [
                    'question' => 'What is the primary safety rule?',
                    'question_type' => 'MULTIPLE_CHOICE',
                    'marks' => 2,
                    'document_section_reference' => 'Section 1',
                    'options' => [
                        ['answer' => 'Wear PPE', 'is_correct' => true],
                        ['answer' => 'Skip checks', 'is_correct' => false],
                    ],
                ],
                [
                    'question' => 'Fire exits must remain clear at all times.',
                    'question_type' => 'TRUE_FALSE',
                    'marks' => 1,
                    'document_section_reference' => 'Page 2',
                    'options' => [
                        ['answer' => 'True', 'is_correct' => true],
                        ['answer' => 'False', 'is_correct' => false],
                    ],
                ],
            ],
        ]);

        $syncRes->assertOk()
            ->assertJsonCount(2, 'questions')
            ->assertJsonPath('questions.0.question', 'What is the primary safety rule?')
            ->assertJsonPath('questions.1.question_type', 'TRUE_FALSE');

        // 2. Listing endpoint and document detail both return synced questions
        $this->actingAs($user)
            ->getJson("/api/v1/di/documents/{$uuid}/questions")
            ->assertOk()
            ->assertJsonCount(2, 'questions');

        $this->actingAs($user)
            ->getJson("/api/v1/di/documents/{$uuid}")
            ->assertOk()
            ->assertJsonCount(2, 'data.questions');

        // 3. Removing a question via sync deletes it cleanly
        $firstId = $syncRes->json('questions.0.id');
        $this->actingAs($user)->putJson("/api/v1/di/documents/{$uuid}/questions/sync", [
            'questions' => [
                [
                    'id' => $firstId,
                    'question' => 'Updated primary safety rule?',
                    'question_type' => 'MULTIPLE_CHOICE',
                    'marks' => 2,
                    'document_section_reference' => 'Section 1.1',
                    'options' => [
                        ['answer' => 'Wear PPE always', 'is_correct' => true],
                        ['answer' => 'Ignore policy', 'is_correct' => false],
                    ],
                ],
            ],
        ])
            ->assertOk()
            ->assertJsonCount(1, 'questions')
            ->assertJsonPath('questions.0.question', 'Updated primary safety rule?');
    }
}
