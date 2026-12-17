<?php

namespace Tests\Feature\DocumentIntelligence;

use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetRow;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use App\Security\Encryption\EncryptionKeyManager;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class EncryptedLiveDocsAndSheetsTest extends TestCase
{
    use DatabaseTransactions;

    protected function makeEmployee(string $name, ?int $departmentId = null, array $perms = []): User
    {
        $positionId = DB::table('positions')->value('id') ?? 1;
        $user = User::factory()->create([
            'name' => $name,
            'department_id' => $departmentId,
            'position_id' => $positionId,
            'suspended' => false,
        ]);

        foreach ($perms as $perm) {
            Permission::findOrCreate($perm, 'web');
            $user->givePermissionTo($perm);
        }

        return $user;
    }

    public function test_encrypted_word_doc_stores_ciphertext_blocks_body_search_and_enforces_acl(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Enc Word Owner', $deptId, ['di.documents.upload']);
        $outsider = $this->makeEmployee('Outsider Employee', $deptId, ['di.documents.upload']);

        $secretPhrase = 'TOP-SECRET-BOARD-MERGER-9981';

        $create = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Board Acquisition Plan',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'content_html' => "<p>Confidential body containing {$secretPhrase}.</p>",
        ]);

        $create->assertStatus(201)
            ->assertJsonPath('data.is_encrypted', true)
            ->assertJsonPath('data.encryption_mode', 'server_aes_256_gcm');

        $uuid = $create->json('data.uuid');

        // 1. Verify raw MySQL row contains ciphertext envelope and NO plaintext
        $rawRow = DB::table('company_word_documents')->where('uuid', $uuid)->first();
        $this->assertNotNull($rawRow);
        $this->assertEquals(1, (int) $rawRow->is_encrypted);
        $this->assertNull($rawRow->content_text, 'Encrypted doc must not persist plaintext content_text');
        $this->assertStringContainsString('"__enc":1', (string) $rawRow->content_html);
        $this->assertStringNotContainsString($secretPhrase, (string) $rawRow->content_html);

        // 2. Authorized owner reads decrypted HTML transparently
        $show = $this->actingAs($owner)->getJson("/api/v1/di/word-docs/{$uuid}");
        $show->assertOk();
        $this->assertStringContainsString($secretPhrase, (string) $show->json('data.content_html'));

        // 3. Unauthorized user is rejected on read and edit
        $this->actingAs($outsider)->getJson("/api/v1/di/word-docs/{$uuid}")->assertStatus(403);
        $this->actingAs($outsider)->putJson("/api/v1/di/word-docs/{$uuid}/autosave", [
            'content_html' => '<p>Hijacked</p>',
        ])->assertStatus(403);

        // 4. Search restriction: searchable by title, NOT by encrypted body phrase
        $byTitle = $this->actingAs($owner)->getJson('/api/v1/di/word-docs?search=Acquisition');
        $byTitle->assertOk();
        $this->assertContains($uuid, collect($byTitle->json('data'))->pluck('uuid')->all());

        $byBody = $this->actingAs($owner)->getJson("/api/v1/di/word-docs?search={$secretPhrase}");
        $byBody->assertOk();
        $this->assertNotContains($uuid, collect($byBody->json('data'))->pluck('uuid')->all());
    }

    public function test_encrypted_knowledge_sheet_stores_ciphertext_and_redacts_activity_logs(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Enc Sheet Owner', $deptId, ['di.documents.upload']);
        $outsider = $this->makeEmployee('Sheet Outsider', $deptId, ['di.documents.upload']);

        $secretCell = 'SALARY-BONUS-77420-USD';

        $create = $this->actingAs($owner)->postJson('/api/v1/di/sheets', [
            'title' => 'Executive Compensation Tracker',
            'visibility' => 'restricted',
            'is_encrypted' => true,
        ]);

        $create->assertStatus(201)
            ->assertJsonPath('data.is_encrypted', true)
            ->assertJsonPath('data.encryption_mode', 'server_aes_256_gcm');

        $uuid = $create->json('data.uuid');
        $sheetId = (int) DB::table('company_knowledge_sheets')->where('uuid', $uuid)->value('id');

        // Autosave both workbook_data and rows
        $autosave = $this->actingAs($owner)->putJson("/api/v1/di/sheets/{$uuid}/autosave", [
            'title' => 'Executive Compensation Tracker',
            'workbook_data' => [
                'id' => $uuid,
                'name' => 'Executive Compensation Tracker',
                'sheetOrder' => ['sheet-01'],
                'sheets' => [
                    'sheet-01' => [
                        'id' => 'sheet-01',
                        'name' => 'Sheet 1',
                        'cellData' => [
                            0 => [0 => ['v' => $secretCell]],
                        ],
                    ],
                ],
            ],
            'rows' => [
                [
                    'row_order' => 1,
                    'cells' => ['item' => $secretCell, 'qty' => '1'],
                ],
            ],
        ]);
        $autosave->assertOk();

        // 1. Raw MySQL workbook_data and row cells must be ciphertext
        $rawWorkbook = (string) DB::table('company_knowledge_sheets')->where('id', $sheetId)->value('workbook_data');
        $this->assertStringContainsString('"__enc":1', $rawWorkbook);
        $this->assertStringNotContainsString($secretCell, $rawWorkbook);

        $rawRowCells = (string) DB::table('company_knowledge_sheet_rows')->where('sheet_id', $sheetId)->value('cells');
        $decodedRowCells = json_decode($rawRowCells, true);
        $this->assertIsArray($decodedRowCells);
        $this->assertSame(1, $decodedRowCells['__enc'] ?? null);
        $this->assertStringNotContainsString($secretCell, $rawRowCells);

        // 2. Activity log must NOT leak plaintext old_value or new_value
        $activities = DB::table('company_knowledge_sheet_activities')->where('sheet_id', $sheetId)->get();
        $this->assertNotEmpty($activities);
        foreach ($activities as $act) {
            $this->assertNull($act->old_value);
            $this->assertNull($act->new_value);
            $this->assertStringNotContainsString($secretCell, (string) $act->summary);
        }

        // 3. Authorized owner reads decrypted workbook & rows transparently
        $show = $this->actingAs($owner)->getJson("/api/v1/di/sheets/{$uuid}");
        $show->assertOk()
            ->assertJsonPath('data.workbook_data.sheets.sheet-01.cellData.0.0.v', $secretCell)
            ->assertJsonPath('data.rows.0.cells.item', $secretCell);

        // 4. Unauthorized outsider is blocked with 403
        $this->actingAs($outsider)->getJson("/api/v1/di/sheets/{$uuid}")->assertStatus(403);
        $this->actingAs($outsider)->putJson("/api/v1/di/sheets/{$uuid}/autosave", [
            'title' => 'Tampered',
        ])->assertStatus(403);
    }

    public function test_tampered_ciphertext_returns_safe_422_without_crypto_internals(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Tamper Tester', $deptId, ['di.documents.upload']);

        $wordCreate = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Tamper Word',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'content_html' => '<p>Original intact content</p>',
        ])->assertStatus(201);

        $wordUuid = $wordCreate->json('data.uuid');
        $rawPayload = json_decode((string) DB::table('company_word_documents')->where('uuid', $wordUuid)->value('content_html'), true);
        $rawPayload['ct'] = base64_encode('corrupted-ciphertext-bytes');
        DB::table('company_word_documents')->where('uuid', $wordUuid)->update([
            'content_html' => json_encode($rawPayload),
        ]);

        $res = $this->actingAs($owner)->getJson("/api/v1/di/word-docs/{$wordUuid}");
        $res->assertStatus(422);
        $msg = (string) $res->json('message');
        $this->assertStringNotContainsString('openssl', strtolower($msg));
        $this->assertStringNotContainsString('gcm', strtolower($msg));
        $this->assertStringNotContainsString('tag', strtolower($msg));
    }

    public function test_legacy_unencrypted_word_doc_and_sheet_remain_backward_compatible(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Legacy Owner', $deptId, ['di.documents.upload']);

        $wordUuid = (string) Str::uuid();
        CompanyWordDocument::create([
            'uuid' => $wordUuid,
            'title' => 'Legacy Plaintext Doc',
            'department_id' => $deptId,
            'owner_id' => $owner->id,
            'visibility' => 'restricted',
            'status' => 'active',
            'content_html' => '<p>Legacy plaintext body</p>',
            'content_text' => 'Legacy plaintext body',
            'word_count' => 3,
            'is_encrypted' => false,
            'encryption_mode' => 'none',
            'created_by' => $owner->id,
            'updated_by' => $owner->id,
        ]);

        $this->actingAs($owner)->getJson("/api/v1/di/word-docs/{$wordUuid}")
            ->assertOk()
            ->assertJsonPath('data.content_html', '<p>Legacy plaintext body</p>')
            ->assertJsonPath('data.is_encrypted', false);

        $sheetUuid = (string) Str::uuid();
        $sheet = CompanyKnowledgeSheet::create([
            'uuid' => $sheetUuid,
            'title' => 'Legacy Plaintext Sheet',
            'department_id' => $deptId,
            'owner_id' => $owner->id,
            'visibility' => 'restricted',
            'status' => 'active',
            'columns_schema' => [['key' => 'item', 'label' => 'Item', 'type' => 'text']],
            'is_encrypted' => false,
            'encryption_mode' => 'none',
            'created_by' => $owner->id,
            'updated_by' => $owner->id,
        ]);
        CompanyKnowledgeSheetRow::create([
            'sheet_id' => $sheet->id,
            'row_order' => 1,
            'cells' => ['item' => 'Legacy Row'],
            'created_by' => $owner->id,
            'updated_by' => $owner->id,
        ]);

        $this->actingAs($owner)->getJson("/api/v1/di/sheets/{$sheetUuid}")
            ->assertOk()
            ->assertJsonPath('data.rows.0.cells.item', 'Legacy Row')
            ->assertJsonPath('data.is_encrypted', false);
    }

    public function test_key_rotation_command_reencrypts_records_to_new_active_key_version(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Rotation Owner', $deptId, ['di.documents.upload']);

        $k1 = 'base64:' . base64_encode(random_bytes(32));
        $k2 = 'base64:' . base64_encode(random_bytes(32));

        // Start with k1 active
        config([
            'document_encryption.enabled' => true,
            'document_encryption.active_key_version' => 'k1',
            'document_encryption.keys' => "k1:{$k1}",
        ]);
        $this->app->forgetInstance(EncryptionKeyManager::class);

        $wordCreate = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Rotate Me Word',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'content_html' => '<p>Payload before rotation</p>',
        ])->assertStatus(201);
        $wordUuid = $wordCreate->json('data.uuid');

        $sheetCreate = $this->actingAs($owner)->postJson('/api/v1/di/sheets', [
            'title' => 'Rotate Me Sheet',
            'visibility' => 'restricted',
            'is_encrypted' => true,
        ])->assertStatus(201);
        $sheetUuid = $sheetCreate->json('data.uuid');

        $this->assertEquals('k1', DB::table('company_word_documents')->where('uuid', $wordUuid)->value('encryption_key_version'));
        $this->assertEquals('k1', DB::table('company_knowledge_sheets')->where('uuid', $sheetUuid)->value('encryption_key_version'));

        // Switch active key to k2 while retaining k1
        config([
            'document_encryption.active_key_version' => 'k2',
            'document_encryption.keys' => "k1:{$k1},k2:{$k2}",
        ]);
        $this->app->forgetInstance(EncryptionKeyManager::class);

        $exitCode = Artisan::call('di:rotate-encryption-keys', [
            '--uuid' => [$wordUuid, $sheetUuid],
        ]);
        $this->assertEquals(0, $exitCode, Artisan::output());

        $this->assertEquals('k2', DB::table('company_word_documents')->where('uuid', $wordUuid)->value('encryption_key_version'));
        $this->assertEquals('k2', DB::table('company_knowledge_sheets')->where('uuid', $sheetUuid)->value('encryption_key_version'));

        // Verify decryption still succeeds after rotation even if k1 is removed
        config([
            'document_encryption.keys' => "k2:{$k2}",
        ]);
        $this->app->forgetInstance(EncryptionKeyManager::class);

        $this->actingAs($owner)->getJson("/api/v1/di/word-docs/{$wordUuid}")
            ->assertOk()
            ->assertJsonPath('data.content_html', '<p>Payload before rotation</p>');

        $this->actingAs($owner)->getJson("/api/v1/di/sheets/{$sheetUuid}")
            ->assertOk();
    }

    public function test_failed_encryption_preserves_previous_valid_ciphertext_atomically(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Atomic Owner', $deptId, ['di.documents.upload']);

        $k1 = 'base64:' . base64_encode(random_bytes(32));
        config([
            'document_encryption.enabled' => true,
            'document_encryption.active_key_version' => 'k1',
            'document_encryption.keys' => "k1:{$k1}",
        ]);
        $this->app->forgetInstance(EncryptionKeyManager::class);

        $create = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Atomic Guard Doc',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'content_html' => '<p>Previous good encrypted text</p>',
        ])->assertStatus(201);

        $uuid = $create->json('data.uuid');
        $beforeCiphertext = (string) DB::table('company_word_documents')->where('uuid', $uuid)->value('content_html');

        // Break active key version so encryption throws
        config(['document_encryption.active_key_version' => 'k_missing']);
        $this->app->forgetInstance(EncryptionKeyManager::class);

        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$uuid}/autosave", [
            'title' => 'Should Roll Back',
            'content_html' => '<p>New text that fails encryption</p>',
        ])->assertStatus(422);

        // Restore valid key and verify previous valid encrypted content was untouched
        config(['document_encryption.active_key_version' => 'k1']);
        $this->app->forgetInstance(EncryptionKeyManager::class);

        $afterCiphertext = (string) DB::table('company_word_documents')->where('uuid', $uuid)->value('content_html');
        $this->assertSame($beforeCiphertext, $afterCiphertext);

        $this->actingAs($owner)->getJson("/api/v1/di/word-docs/{$uuid}")
            ->assertOk()
            ->assertJsonPath('data.title', 'Atomic Guard Doc')
            ->assertJsonPath('data.content_html', '<p>Previous good encrypted text</p>');
    }

    public function test_owner_can_toggle_encryption_from_info_drawer_endpoint_and_non_manager_is_blocked(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Toggle Owner', $deptId, ['di.documents.upload']);
        $outsider = $this->makeEmployee('Toggle Outsider', $deptId, ['di.documents.upload']);

        // 1. Word doc: start unencrypted -> toggle ON -> toggle OFF
        $wordCreate = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Toggleable Word',
            'visibility' => 'restricted',
            'is_encrypted' => false,
            'content_html' => '<p>Toggleable Word Body</p>',
        ])->assertStatus(201);
        $wordUuid = $wordCreate->json('data.uuid');

        // Outsider cannot toggle
        $this->actingAs($outsider)->putJson("/api/v1/di/word-docs/{$wordUuid}/encryption", [
            'is_encrypted' => true,
        ])->assertStatus(403);

        // Owner enables encryption
        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$wordUuid}/encryption", [
            'is_encrypted' => true,
        ])->assertOk()
            ->assertJsonPath('data.is_encrypted', true)
            ->assertJsonPath('data.content_html', '<p>Toggleable Word Body</p>');

        $rawWord = DB::table('company_word_documents')->where('uuid', $wordUuid)->first();
        $this->assertEquals(1, (int) $rawWord->is_encrypted);
        $this->assertNull($rawWord->content_text);
        $this->assertStringContainsString('"__enc":1', (string) $rawWord->content_html);

        // Owner disables encryption
        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$wordUuid}/encryption", [
            'is_encrypted' => false,
        ])->assertOk()
            ->assertJsonPath('data.is_encrypted', false)
            ->assertJsonPath('data.content_html', '<p>Toggleable Word Body</p>');

        $rawWordOff = DB::table('company_word_documents')->where('uuid', $wordUuid)->first();
        $this->assertEquals(0, (int) $rawWordOff->is_encrypted);
        $this->assertStringContainsString('Toggleable Word Body', (string) $rawWordOff->content_html);

        // 2. Knowledge Sheet: start unencrypted -> toggle ON
        $sheetCreate = $this->actingAs($owner)->postJson('/api/v1/di/sheets', [
            'title' => 'Toggleable Sheet',
            'visibility' => 'restricted',
            'is_encrypted' => false,
        ])->assertStatus(201);
        $sheetUuid = $sheetCreate->json('data.uuid');

        $this->actingAs($outsider)->putJson("/api/v1/di/sheets/{$sheetUuid}/encryption", [
            'is_encrypted' => true,
        ])->assertStatus(403);

        $this->actingAs($owner)->putJson("/api/v1/di/sheets/{$sheetUuid}/encryption", [
            'is_encrypted' => true,
        ])->assertOk()
            ->assertJsonPath('data.is_encrypted', true);

        $sheetId = (int) DB::table('company_knowledge_sheets')->where('uuid', $sheetUuid)->value('id');
        $rawCells = json_decode((string) DB::table('company_knowledge_sheet_rows')->where('sheet_id', $sheetId)->value('cells'), true);
        $this->assertSame(1, $rawCells['__enc'] ?? null);
    }

    public function test_method2_client_passphrase_e2ee_lifecycle_recovery_metadata_and_secret_guards(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('E2EE Owner', $deptId, ['di.documents.upload']);

        $clientUuid = (string) Str::uuid();
        $clientEnvelope = json_encode([
            '__enc' => 1,
            'v' => 2,
            'mode' => 'client_passphrase_e2ee',
            'alg' => 'aes-256-gcm',
            'iv' => base64_encode(random_bytes(12)),
            'ct' => base64_encode('opaque-client-ciphertext-payload'),
        ]);

        $validMeta = [
            'kdf_iterations' => 600000,
            'pw_salt' => base64_encode(random_bytes(16)),
            'pw_iv' => base64_encode(random_bytes(12)),
            'wrapped_dek_pw' => base64_encode(random_bytes(48)),
            'has_recovery_key' => true,
            'rk_salt' => base64_encode(random_bytes(16)),
            'rk_iv' => base64_encode(random_bytes(12)),
            'wrapped_dek_rk' => base64_encode(random_bytes(48)),
        ];

        // 1. Secret guard: reject if plaintext password or totp_code is ever sent in metadata
        $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'uuid' => $clientUuid,
            'title' => 'Forbidden Secret Test',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'encryption_mode' => 'client_passphrase_e2ee',
            'content_html' => $clientEnvelope,
            'encryption_metadata' => array_merge($validMeta, ['totp_code' => '123456']),
        ])->assertStatus(422);

        // 2. Valid Method 2 creation stores ciphertext verbatim, content_text = null, ai_enabled = false
        $create = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'uuid' => $clientUuid,
            'title' => 'Zero-Knowledge Board Memo',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'encryption_mode' => 'client_passphrase_e2ee',
            'content_html' => $clientEnvelope,
            'word_count' => 42,
            'encryption_metadata' => $validMeta,
        ]);

        $create->assertStatus(201)
            ->assertJsonPath('data.uuid', $clientUuid)
            ->assertJsonPath('data.encryption_mode', 'client_passphrase_e2ee')
            ->assertJsonPath('data.encryption_metadata.has_recovery_key', true)
            ->assertJsonPath('data.ai_enabled', false);

        $raw = DB::table('company_word_documents')->where('uuid', $clientUuid)->first();
        $this->assertNull($raw->content_text);
        $this->assertEquals('e2ee-v2', $raw->encryption_key_version);
        $this->assertSame($clientEnvelope, $raw->content_html);

        // 3. Server-side export-docx is blocked with 422 for client_passphrase_e2ee
        $this->actingAs($owner)->getJson("/api/v1/di/word-docs/{$clientUuid}/export-docx")
            ->assertStatus(422);

        // 4. Key rotation command skips client_passphrase_e2ee cleanly
        $exitCode = Artisan::call('di:rotate-encryption-keys', ['--uuid' => [$clientUuid]]);
        $this->assertEquals(0, $exitCode);
        $this->assertEquals('e2ee-v2', DB::table('company_word_documents')->where('uuid', $clientUuid)->value('encryption_key_version'));
    }

    public function test_legacy_method1_requires_explicit_confirmation_to_upgrade_and_preserves_ciphertext_on_failure(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Legacy Upgrade Owner', $deptId, ['di.documents.upload']);

        // Create legacy Method 1 (server_aes_256_gcm) Word doc
        $create = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Legacy Server Encrypted Doc',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'content_html' => '<p>Legacy secret content</p>',
        ])->assertStatus(201);

        $uuid = $create->json('data.uuid');
        $originalCiphertext = (string) DB::table('company_word_documents')->where('uuid', $uuid)->value('content_html');

        $clientEnvelope = json_encode([
            '__enc' => 1,
            'v' => 2,
            'mode' => 'client_passphrase_e2ee',
            'alg' => 'aes-256-gcm',
            'iv' => base64_encode(random_bytes(12)),
            'ct' => base64_encode('upgraded-e2ee-ciphertext'),
        ]);
        $validMeta = [
            'kdf_iterations' => 600000,
            'pw_salt' => base64_encode(random_bytes(16)),
            'pw_iv' => base64_encode(random_bytes(12)),
            'wrapped_dek_pw' => base64_encode(random_bytes(48)),
            'has_recovery_key' => false,
        ];

        // 1. Upgrade WITHOUT confirmed=true is rejected (422) and preserves original Method 1 ciphertext
        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$uuid}/encryption", [
            'is_encrypted' => true,
            'encryption_mode' => 'client_passphrase_e2ee',
            'content_html' => $clientEnvelope,
            'encryption_metadata' => $validMeta,
            'confirmed' => false,
        ])->assertStatus(422);

        $this->assertSame($originalCiphertext, (string) DB::table('company_word_documents')->where('uuid', $uuid)->value('content_html'));

        // 2. Upgrade WITH confirmed=true but malformed envelope fails (422) and preserves original ciphertext
        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$uuid}/encryption", [
            'is_encrypted' => true,
            'encryption_mode' => 'client_passphrase_e2ee',
            'content_html' => '<p>not-an-envelope</p>',
            'encryption_metadata' => $validMeta,
            'confirmed' => true,
        ])->assertStatus(422);

        $this->assertSame($originalCiphertext, (string) DB::table('company_word_documents')->where('uuid', $uuid)->value('content_html'));

        // 3. Explicit confirmed upgrade succeeds atomically
        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$uuid}/encryption", [
            'is_encrypted' => true,
            'encryption_mode' => 'client_passphrase_e2ee',
            'content_html' => $clientEnvelope,
            'encryption_metadata' => $validMeta,
            'confirmed' => true,
        ])->assertOk()
            ->assertJsonPath('data.encryption_mode', 'client_passphrase_e2ee');
    }

    public function test_collaborator_e2ee_key_sharing_and_independent_view_vs_download_permissions(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('E2EE Sharer', $deptId, ['di.documents.upload']);
        $collaborator = $this->makeEmployee('E2EE Collaborator', $deptId, ['di.documents.upload']);
        $stranger = $this->makeEmployee('E2EE Stranger', $deptId, ['di.documents.upload']);

        // 1. Collaborator registers RSA-OAEP public key + encrypted private key
        // Reject private JWK field 'd'
        $this->actingAs($collaborator)->postJson('/api/v1/di/e2ee/my-key', [
            'public_key_jwk' => ['kty' => 'RSA', 'n' => 'abc123', 'e' => 'AQAB', 'd' => 'LEAKED_PRIVATE'],
            'encrypted_private_key' => str_repeat('A', 64),
            'key_metadata' => ['salt' => base64_encode(random_bytes(16)), 'iv' => base64_encode(random_bytes(12)), 'kdf_iterations' => 600000],
        ])->assertStatus(422);

        // Valid registration succeeds
        $this->actingAs($collaborator)->postJson('/api/v1/di/e2ee/my-key', [
            'public_key_jwk' => ['kty' => 'RSA', 'n' => 'validModulusBase64Url', 'e' => 'AQAB'],
            'encrypted_private_key' => str_repeat('B', 64),
            'key_metadata' => ['salt' => base64_encode(random_bytes(16)), 'iv' => base64_encode(random_bytes(12)), 'kdf_iterations' => 600000],
        ])->assertStatus(201);

        // 2. Owner creates E2EE sheet
        $sheetUuid = (string) Str::uuid();
        $wbEnvelope = json_encode([
            '__enc' => 1,
            'v' => 2,
            'mode' => 'client_passphrase_e2ee',
            'alg' => 'aes-256-gcm',
            'iv' => base64_encode(random_bytes(12)),
            'ct' => base64_encode('encrypted-sheet-workbook'),
        ]);
        $this->actingAs($owner)->postJson('/api/v1/di/sheets', [
            'uuid' => $sheetUuid,
            'title' => 'Shared E2EE Budget Sheet',
            'visibility' => 'restricted',
            'is_encrypted' => true,
            'encryption_mode' => 'client_passphrase_e2ee',
            'workbook_data' => $wbEnvelope,
            'encryption_metadata' => [
                'kdf_iterations' => 600000,
                'pw_salt' => base64_encode(random_bytes(16)),
                'pw_iv' => base64_encode(random_bytes(12)),
                'wrapped_dek_pw' => base64_encode(random_bytes(48)),
                'has_recovery_key' => false,
            ],
        ])->assertStatus(201);

        // 3. Granting E2EE key to collaborator BEFORE granting View ACL is blocked (403)
        $this->actingAs($owner)->postJson("/api/v1/di/e2ee/grants/sheet/{$sheetUuid}", [
            'user_id' => $collaborator->id,
            'wrapped_dek' => str_repeat('W', 64),
        ])->assertStatus(403);

        // 4. Owner grants View=true, Download=false to collaborator
        $this->actingAs($owner)->putJson("/api/v1/di/sheets/{$sheetUuid}/permissions", [
            'visibility' => 'restricted',
            'grants' => [[
                'grantee_type' => 'user',
                'grantee_id' => $collaborator->id,
                'can_view' => true,
                'can_edit' => false,
                'can_download' => false,
                'can_manage' => false,
            ]],
        ])->assertOk();

        // Now owner can share wrapped DEK with collaborator
        $this->actingAs($owner)->postJson("/api/v1/di/e2ee/grants/sheet/{$sheetUuid}", [
            'user_id' => $collaborator->id,
            'wrapped_dek' => str_repeat('W', 64),
        ])->assertStatus(201);

        // Collaborator fetches their own wrapped DEK grant; stranger gets 403
        $this->actingAs($collaborator)->getJson("/api/v1/di/e2ee/grants/sheet/{$sheetUuid}")
            ->assertOk()
            ->assertJsonPath('data.my_grant.wrapped_dek', str_repeat('W', 64));

        $this->actingAs($stranger)->getJson("/api/v1/di/e2ee/grants/sheet/{$sheetUuid}")
            ->assertStatus(403);

        // Independent View vs Download: collaborator can view (can.download=false) but server export returns 403
        $this->actingAs($collaborator)->getJson("/api/v1/di/sheets/{$sheetUuid}")
            ->assertOk()
            ->assertJsonPath('data.can.view', true)
            ->assertJsonPath('data.can.download', false);

        $this->actingAs($collaborator)->getJson("/api/v1/di/sheets/{$sheetUuid}/export-csv")
            ->assertStatus(403);

        // Owner (can.download=true) gets 422 on server CSV export because E2EE uses client-side export
        $this->actingAs($owner)->getJson("/api/v1/di/sheets/{$sheetUuid}/export-csv")
            ->assertStatus(422);

        // Revoking grant removes collaborator's wrapped DEK
        $this->actingAs($owner)->deleteJson("/api/v1/di/e2ee/grants/sheet/{$sheetUuid}/{$collaborator->id}")
            ->assertOk();

        $this->actingAs($collaborator)->getJson("/api/v1/di/e2ee/grants/sheet/{$sheetUuid}")
            ->assertOk()
            ->assertJsonPath('data.my_grant', null);
    }
}
