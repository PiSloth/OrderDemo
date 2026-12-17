<?php

namespace Tests\Unit\Security;

use App\Security\Encryption\DocumentEncryptionService;
use App\Security\Encryption\DTOs\EncryptedPayload;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\EncryptionKeyManager;
use App\Security\Encryption\Exceptions\EncryptionException;
use App\Security\Encryption\Providers\Aes256GcmProvider;
use Tests\TestCase;

class DocumentEncryptionServiceTest extends TestCase
{
    protected string $key1;
    protected string $key2;

    protected function setUp(): void
    {
        parent::setUp();
        $this->key1 = 'base64:' . base64_encode(random_bytes(32));
        $this->key2 = 'base64:' . base64_encode(random_bytes(32));

        config([
            'document_encryption.enabled' => true,
            'document_encryption.active_key_version' => 'k1',
            'document_encryption.keys' => "k1:{$this->key1},k2:{$this->key2}",
        ]);
    }

    protected function makeService(): DocumentEncryptionService
    {
        return new DocumentEncryptionService(
            new Aes256GcmProvider,
            new EncryptionKeyManager,
        );
    }

    public function test_encrypt_and_decrypt_round_trip_with_unique_nonces(): void
    {
        $service = $this->makeService();
        $plaintext = '<h1>Confidential Salary Policy</h1><p>Executive bonus formula.</p>';
        $uuid = '11111111-2222-3333-4444-555555555555';

        $enc1 = $service->encryptString($plaintext, $uuid, 1, 'word_html');
        $enc2 = $service->encryptString($plaintext, $uuid, 1, 'word_html');

        // Different ciphertext & IV every time (unique CSPRNG nonce)
        $this->assertNotSame($enc1['payload']->ivBase64, $enc2['payload']->ivBase64);
        $this->assertNotSame($enc1['payload']->ciphertextBase64, $enc2['payload']->ciphertextBase64);

        // Plaintext never appears in serialized envelope
        $json = $enc1['payload']->toJson();
        $this->assertStringNotContainsString('Confidential Salary Policy', $json);
        $this->assertTrue(EncryptedPayload::isEnvelopeJson($json));

        // Round-trip decryption returns exact plaintext
        $this->assertSame($plaintext, $service->decryptString($json, $uuid, 1, 'word_html', true));
        $this->assertSame('k1', $enc1['metadata']->keyVersion);
        $this->assertSame('aes-256-gcm', $enc1['metadata']->algorithm);
    }

    public function test_tampered_ciphertext_iv_tag_or_aad_identity_is_rejected(): void
    {
        $service = $this->makeService();
        $uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
        $enc = $service->encryptString('Secret budget data', $uuid, 1, 'sheet_workbook');
        $arr = $enc['payload']->toArray();

        // 1. Tampered ciphertext
        $badCt = $arr;
        $rawCt = base64_decode($badCt['ct'], true);
        $rawCt[0] = chr(ord($rawCt[0]) ^ 0xFF);
        $badCt['ct'] = base64_encode($rawCt);
        try {
            $service->decryptString(json_encode($badCt), $uuid, 1, 'sheet_workbook', true);
            $this->fail('Expected tampered ciphertext to fail.');
        } catch (EncryptionException $e) {
            $this->assertSame('AUTH_TAG_FAILED', $e->errorCode);
        }

        // 2. Modified IV
        $badIv = $arr;
        $badIv['iv'] = base64_encode(random_bytes(12));
        try {
            $service->decryptString(json_encode($badIv), $uuid, 1, 'sheet_workbook', true);
            $this->fail('Expected modified IV to fail.');
        } catch (EncryptionException $e) {
            $this->assertSame('AUTH_TAG_FAILED', $e->errorCode);
        }

        // 3. Modified Auth Tag
        $badTag = $arr;
        $badTag['tag'] = base64_encode(random_bytes(16));
        try {
            $service->decryptString(json_encode($badTag), $uuid, 1, 'sheet_workbook', true);
            $this->fail('Expected modified auth tag to fail.');
        } catch (EncryptionException $e) {
            $this->assertSame('AUTH_TAG_FAILED', $e->errorCode);
        }

        // 4. Modified Document Identity (AAD mismatch — swapped to another UUID or content type)
        try {
            $service->decryptString(json_encode($arr), '99999999-9999-9999-9999-999999999999', 1, 'sheet_workbook', true);
            $this->fail('Expected AAD document UUID mismatch to fail.');
        } catch (EncryptionException $e) {
            $this->assertSame('AUTH_TAG_FAILED', $e->errorCode);
        }
    }

    public function test_key_version_rotation_and_missing_key_handling(): void
    {
        $service = $this->makeService();
        $uuid = '12345678-1234-1234-1234-123456789012';

        // Encrypt with k1
        $encK1 = $service->encryptString('Encrypted with k1', $uuid, 1, 'word_html');
        $jsonK1 = $encK1['payload']->toJson();

        // Switch active key to k2 while keeping k1 in ring
        config(['document_encryption.active_key_version' => 'k2']);
        $serviceV2 = $this->makeService();

        $this->assertTrue($serviceV2->needsKeyRotation($jsonK1));
        // Old k1 ciphertext still decrypts cleanly
        $this->assertSame('Encrypted with k1', $serviceV2->decryptString($jsonK1, $uuid, 1, 'word_html', true));

        // New write uses k2
        $encK2 = $serviceV2->encryptString('Encrypted with k2', $uuid, 1, 'word_html');
        $this->assertSame('k2', $encK2['payload']->keyVersion);
        $this->assertFalse($serviceV2->needsKeyRotation($encK2['payload']->toJson()));

        // Missing key fails closed
        config(['document_encryption.keys' => '']);
        $missingService = $this->makeService();
        $this->expectException(EncryptionException::class);
        $missingService->decryptString($jsonK1, $uuid, 1, 'word_html', true);
    }

    public function test_app_key_reuse_is_rejected_and_method2_disables_server_ai(): void
    {
        config(['document_encryption.keys' => 'k1:' . config('app.key')]);
        $service = $this->makeService();

        $this->assertFalse($service->allowsServerSideAiProcessing(EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE));
        $this->assertTrue($service->allowsServerSideAiProcessing(EncryptionMetadata::MODE_SERVER_AES_256_GCM));

        try {
            $service->encryptString('test', 'uuid-1', 1, 'word_html');
            $this->fail('Expected APP_KEY reuse to be rejected.');
        } catch (EncryptionException $e) {
            $this->assertSame('APP_KEY_REUSE_FORBIDDEN', $e->errorCode);
        }
    }
}
