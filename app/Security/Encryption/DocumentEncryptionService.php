<?php

namespace App\Security\Encryption;

use App\Security\Encryption\Contracts\EncryptionProviderInterface;
use App\Security\Encryption\DTOs\EncryptedPayload;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use Illuminate\Support\Facades\Log;

class DocumentEncryptionService
{
    public function __construct(
        protected EncryptionProviderInterface $provider,
        protected EncryptionKeyManager $keyManager,
    ) {}

    public function isEnabled(): bool
    {
        return (bool) config('document_encryption.enabled', true) && $this->keyManager->isConfigured();
    }

    public function shouldEncryptNewByDefault(): bool
    {
        return (bool) config('document_encryption.default_encrypt_new', true) && $this->isEnabled();
    }

    /**
     * Build deterministic Additional Authenticated Data (AAD) binding ciphertext
     * to document identity, version, content type, and encryption format version.
     */
    public function buildAad(string $documentUuid, string|int $versionId, string $contentType, ?int $formatVersion = null): string
    {
        $fmt = $formatVersion ?? $this->provider->formatVersion();
        return sprintf('%s|v%s|%s|fmt%d', $documentUuid, (string) $versionId, $contentType, $fmt);
    }

    /**
     * Encrypt plaintext and immediately verify round-trip GCM authentication before returning.
     *
     * @return array{payload: EncryptedPayload, metadata: EncryptionMetadata}
     */
    public function encryptString(string $plaintext, string $documentUuid, string|int $versionId, string $contentType): array
    {
        try {
            $active = $this->keyManager->getActiveKey();
            $aad = $this->buildAad($documentUuid, $versionId, $contentType, $this->provider->formatVersion());
            $payload = $this->provider->encrypt($plaintext, $active['key'], $active['version'], $aad);

            // Atomic persistence safety: verify authentication before caller commits to DB
            $verified = $this->provider->decrypt($payload, $active['key'], $aad);
            if (! hash_equals($plaintext, $verified)) {
                throw new EncryptionException('VERIFY_MISMATCH', 'Post-encryption verification mismatch.');
            }

            $metadata = new EncryptionMetadata(
                mode: $this->provider->mode(),
                algorithm: $this->provider->algorithm(),
                formatVersion: $this->provider->formatVersion(),
                keyVersion: $active['version'],
                encryptedAtIso: now()->toISOString(),
            );

            return [
                'payload' => $payload,
                'metadata' => $metadata,
            ];
        } catch (EncryptionException $e) {
            Log::error('Document encryption failed', [
                'document_uuid' => $documentUuid,
                'error_code' => $e->errorCode,
            ]);
            throw $e;
        }
    }

    /**
     * Decrypt an encrypted JSON string envelope.
     * Backward-compatible: if $storedValue is legacy plaintext (not an envelope), returns as-is when $requireEncrypted is false.
     */
    public function decryptString(?string $storedValue, string $documentUuid, string|int $versionId, string $contentType, bool $requireEncrypted = false): string
    {
        if ($storedValue === null || $storedValue === '') {
            return '';
        }

        if (! EncryptedPayload::isEnvelopeJson($storedValue)) {
            if ($requireEncrypted) {
                $e = new EncryptionException('EXPECTED_ENCRYPTED_PAYLOAD', 'Expected encrypted payload but found plaintext.');
                Log::error('Document decryption failed', [
                    'document_uuid' => $documentUuid,
                    'error_code' => $e->errorCode,
                ]);
                throw $e;
            }
            return $storedValue;
        }

        try {
            $payload = EncryptedPayload::fromJson($storedValue);
            $rawKey = $this->keyManager->getKey($payload->keyVersion);
            $aad = $this->buildAad($documentUuid, $versionId, $contentType, $payload->formatVersion);

            return $this->provider->decrypt($payload, $rawKey, $aad);
        } catch (EncryptionException $e) {
            Log::error('Document decryption failed', [
                'document_uuid' => $documentUuid,
                'error_code' => $e->errorCode,
            ]);
            throw $e;
        }
    }

    /**
     * Encrypt a JSON-serializable PHP array (e.g. Univer workbook_data or row cells).
     *
     * @param  array<string, mixed>  $data
     * @return array{payload: EncryptedPayload, metadata: EncryptionMetadata}
     */
    public function encryptArray(array $data, string $documentUuid, string|int $versionId, string $contentType): array
    {
        $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return $this->encryptString($json, $documentUuid, $versionId, $contentType);
    }

    /**
     * Decrypt an encrypted JSON string or envelope array back into a PHP array.
     * Backward-compatible with legacy unencrypted arrays or JSON strings.
     *
     * @return array<string, mixed>|null
     */
    public function decryptArray(mixed $storedValue, string $documentUuid, string|int $versionId, string $contentType, bool $requireEncrypted = false): ?array
    {
        if ($storedValue === null || $storedValue === '') {
            return null;
        }

        if (is_array($storedValue)) {
            if (! EncryptedPayload::isEnvelopeArray($storedValue)) {
                if ($requireEncrypted) {
                    $e = new EncryptionException('EXPECTED_ENCRYPTED_PAYLOAD', 'Expected encrypted envelope array.');
                    Log::error('Document decryption failed', [
                        'document_uuid' => $documentUuid,
                        'error_code' => $e->errorCode,
                    ]);
                    throw $e;
                }
                return $storedValue;
            }

            try {
                $payload = EncryptedPayload::fromArray($storedValue);
                $rawKey = $this->keyManager->getKey($payload->keyVersion);
                $aad = $this->buildAad($documentUuid, $versionId, $contentType, $payload->formatVersion);
                $json = $this->provider->decrypt($payload, $rawKey, $aad);
                $decoded = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
                return is_array($decoded) ? $decoded : [];
            } catch (EncryptionException $e) {
                Log::error('Document decryption failed', [
                    'document_uuid' => $documentUuid,
                    'error_code' => $e->errorCode,
                ]);
                throw $e;
            }
        }

        if (is_string($storedValue)) {
            $json = $this->decryptString($storedValue, $documentUuid, $versionId, $contentType, $requireEncrypted);
            $decoded = json_decode($json, true);
            return is_array($decoded) ? $decoded : null;
        }

        return null;
    }

    /**
     * Check whether a stored envelope needs key rotation to the currently active key version.
     */
    public function needsKeyRotation(mixed $storedValue): bool
    {
        $activeVersion = $this->keyManager->activeKeyVersion();
        if (is_string($storedValue) && EncryptedPayload::isEnvelopeJson($storedValue)) {
            $payload = EncryptedPayload::fromJson($storedValue);
            return $payload->keyVersion !== $activeVersion;
        }
        if (is_array($storedValue) && EncryptedPayload::isEnvelopeArray($storedValue)) {
            $payload = EncryptedPayload::fromArray($storedValue);
            return $payload->keyVersion !== $activeVersion;
        }
        return false;
    }

    public function allowsServerSideAiProcessing(?string $encryptionMode): bool
    {
        // Future Method 2 (client passphrase E2EE) MUST always disable server-side AI processing
        if ($encryptionMode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return false;
        }
        return true;
    }
}
