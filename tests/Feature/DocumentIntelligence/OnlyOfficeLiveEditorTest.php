<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\OnlyOffice\OnlyOfficeJwtService;
use App\DocumentIntelligence\OnlyOffice\WorkbookToXlsxConverter;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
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
}
