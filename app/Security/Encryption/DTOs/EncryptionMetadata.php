<?php

namespace App\Security\Encryption\DTOs;

final class EncryptionMetadata
{
    public const MODE_NONE = 'none';
    public const MODE_SERVER_AES_256_GCM = 'server_aes_256_gcm';
    public const MODE_CLIENT_PASSPHRASE_E2EE = 'client_passphrase_e2ee';

    public function __construct(
        public readonly string $mode,
        public readonly string $algorithm,
        public readonly int $formatVersion,
        public readonly string $keyVersion,
        public readonly string $encryptedAtIso,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'mode' => $this->mode,
            'algorithm' => $this->algorithm,
            'format_version' => $this->formatVersion,
            'key_version' => $this->keyVersion,
            'encrypted_at' => $this->encryptedAtIso,
        ];
    }
}
