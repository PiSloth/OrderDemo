<?php

namespace App\Security\Encryption\Contracts;

use App\Security\Encryption\DTOs\EncryptedPayload;

interface EncryptionProviderInterface
{
    public function algorithm(): string;

    public function mode(): string;

    public function formatVersion(): int;

    public function encrypt(string $plaintext, string $rawKey, string $keyVersion, string $aad): EncryptedPayload;

    public function decrypt(EncryptedPayload $payload, string $rawKey, string $aad): string;
}
