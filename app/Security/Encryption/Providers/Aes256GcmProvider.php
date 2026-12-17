<?php

namespace App\Security\Encryption\Providers;

use App\Security\Encryption\Contracts\EncryptionProviderInterface;
use App\Security\Encryption\DTOs\EncryptedPayload;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;

class Aes256GcmProvider implements EncryptionProviderInterface
{
    private const CIPHER = 'aes-256-gcm';
    private const NONCE_BYTES = 12; // 96-bit NIST-recommended GCM nonce
    private const TAG_BYTES = 16;   // 128-bit authentication tag
    private const KEY_BYTES = 32;   // 256-bit key
    private const FORMAT_VERSION = 1;

    public function algorithm(): string
    {
        return self::CIPHER;
    }

    public function mode(): string
    {
        return EncryptionMetadata::MODE_SERVER_AES_256_GCM;
    }

    public function formatVersion(): int
    {
        return self::FORMAT_VERSION;
    }

    public function encrypt(string $plaintext, string $rawKey, string $keyVersion, string $aad): EncryptedPayload
    {
        if (strlen($rawKey) !== self::KEY_BYTES) {
            throw new EncryptionException('INVALID_KEY_LENGTH', 'Encryption key must be 32 bytes (256 bits).');
        }

        $iv = random_bytes(self::NONCE_BYTES);
        $tag = '';

        $ciphertext = openssl_encrypt(
            $plaintext,
            self::CIPHER,
            $rawKey,
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            $aad,
            self::TAG_BYTES
        );

        if ($ciphertext === false || strlen($tag) !== self::TAG_BYTES) {
            throw new EncryptionException('ENCRYPT_FAILED', 'AES-256-GCM encryption failed.');
        }

        return new EncryptedPayload(
            formatVersion: self::FORMAT_VERSION,
            mode: $this->mode(),
            algorithm: self::CIPHER,
            keyVersion: $keyVersion,
            ivBase64: base64_encode($iv),
            tagBase64: base64_encode($tag),
            ciphertextBase64: base64_encode($ciphertext),
        );
    }

    public function decrypt(EncryptedPayload $payload, string $rawKey, string $aad): string
    {
        if (strlen($rawKey) !== self::KEY_BYTES) {
            throw new EncryptionException('INVALID_KEY_LENGTH', 'Decryption key must be 32 bytes (256 bits).');
        }

        if ($payload->algorithm !== self::CIPHER || $payload->mode !== $this->mode()) {
            throw new EncryptionException('UNSUPPORTED_ALGORITHM', 'Unsupported encryption algorithm or mode.');
        }

        if ($payload->formatVersion !== self::FORMAT_VERSION) {
            throw new EncryptionException('UNSUPPORTED_FORMAT_VERSION', 'Unsupported encryption format version.');
        }

        $iv = base64_decode($payload->ivBase64, true);
        $tag = base64_decode($payload->tagBase64, true);
        $ciphertext = base64_decode($payload->ciphertextBase64, true);

        if ($iv === false || strlen($iv) !== self::NONCE_BYTES) {
            throw new EncryptionException('INVALID_IV', 'Invalid encryption nonce.');
        }

        if ($tag === false || strlen($tag) !== self::TAG_BYTES) {
            throw new EncryptionException('INVALID_TAG', 'Invalid authentication tag.');
        }

        if ($ciphertext === false) {
            throw new EncryptionException('INVALID_CIPHERTEXT', 'Invalid ciphertext encoding.');
        }

        $plaintext = openssl_decrypt(
            $ciphertext,
            self::CIPHER,
            $rawKey,
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            $aad
        );

        if ($plaintext === false) {
            throw new EncryptionException('AUTH_TAG_FAILED', 'Ciphertext authentication failed (tampered payload or AAD mismatch).');
        }

        return $plaintext;
    }
}
