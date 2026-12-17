<?php

namespace App\Security\Encryption\DTOs;

use App\Security\Encryption\Exceptions\EncryptionException;

/**
 * Validates browser-generated Method 2 (client_passphrase_e2ee) ciphertext envelopes
 * and metadata before persistence. Never decrypts or inspects plaintext.
 */
final class ClientEncryptedEnvelope
{
    public const FORMAT_VERSION = 2;

    /**
     * Validate a client-encrypted JSON string or array envelope.
     */
    public static function assertValidEnvelope(mixed $value): void
    {
        $decoded = is_string($value) ? json_decode($value, true) : $value;
        if (! is_array($decoded)) {
            throw new EncryptionException('INVALID_CLIENT_ENVELOPE', 'Invalid client-encrypted payload.');
        }

        if (
            ($decoded['__enc'] ?? null) !== 1
            || (int) ($decoded['v'] ?? 0) !== self::FORMAT_VERSION
            || ($decoded['mode'] ?? null) !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE
            || ($decoded['alg'] ?? null) !== 'aes-256-gcm'
            || empty($decoded['iv'])
            || ! is_string($decoded['iv'])
            || ! isset($decoded['ct'])
            || ! is_string($decoded['ct'])
        ) {
            throw new EncryptionException('INVALID_CLIENT_ENVELOPE', 'Malformed client-encrypted envelope structure.');
        }

        // Strict guard: never allow plaintext password or recovery key fields inside ciphertext envelope
        foreach (['password', 'passphrase', 'recovery_key', 'raw_dek', 'totp', 'totp_code'] as $forbidden) {
            if (array_key_exists($forbidden, $decoded)) {
                throw new EncryptionException('FORBIDDEN_SECRET_FIELD', 'Secret material must never be transmitted to the server.');
            }
        }
    }

    /**
     * Validate client E2EE key-wrapping metadata (salt, iv, wrapped DEK, optional recovery key wrap).
     *
     * @param  array<string, mixed>  $metadata
     * @return array<string, mixed>
     */
    public static function validateMetadata(array $metadata): array
    {
        foreach (['password', 'passphrase', 'recovery_key', 'raw_dek', 'plaintext', 'totp', 'totp_code'] as $forbidden) {
            if (array_key_exists($forbidden, $metadata)) {
                throw new EncryptionException('FORBIDDEN_SECRET_FIELD', 'Plaintext secrets must never be stored in encryption metadata.');
            }
        }

        $requiredStrings = ['pw_salt', 'pw_iv', 'wrapped_dek_pw'];
        foreach ($requiredStrings as $key) {
            if (empty($metadata[$key]) || ! is_string($metadata[$key])) {
                throw new EncryptionException('INVALID_CLIENT_METADATA', "Missing required encryption metadata field: {$key}.");
            }
        }

        $iterations = (int) ($metadata['kdf_iterations'] ?? 0);
        if ($iterations < 100000 || $iterations > 2000000) {
            throw new EncryptionException('INVALID_KDF_ITERATIONS', 'Invalid KDF iteration count.');
        }

        $hasRecovery = (bool) ($metadata['has_recovery_key'] ?? false);
        if ($hasRecovery) {
            foreach (['rk_salt', 'rk_iv', 'wrapped_dek_rk'] as $key) {
                if (empty($metadata[$key]) || ! is_string($metadata[$key])) {
                    throw new EncryptionException('INVALID_RECOVERY_METADATA', "Missing recovery metadata field: {$key}.");
                }
            }
        }

        return [
            'mode' => EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE,
            'algorithm' => 'aes-256-gcm',
            'format_version' => self::FORMAT_VERSION,
            'kdf' => 'PBKDF2-SHA-256',
            'kdf_iterations' => $iterations,
            'pw_salt' => $metadata['pw_salt'],
            'pw_iv' => $metadata['pw_iv'],
            'wrapped_dek_pw' => $metadata['wrapped_dek_pw'],
            'has_recovery_key' => $hasRecovery,
            'rk_salt' => $hasRecovery ? $metadata['rk_salt'] : null,
            'rk_iv' => $hasRecovery ? $metadata['rk_iv'] : null,
            'wrapped_dek_rk' => $hasRecovery ? $metadata['wrapped_dek_rk'] : null,
            'encrypted_at' => (string) ($metadata['encrypted_at'] ?? now()->toISOString()),
        ];
    }
}
