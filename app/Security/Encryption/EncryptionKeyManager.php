<?php

namespace App\Security\Encryption;

use App\Security\Encryption\Exceptions\EncryptionException;

class EncryptionKeyManager
{
    private const KEY_BYTES = 32;

    /**
     * @var array<string, string>|null
     */
    protected ?array $parsedKeys = null;

    public function activeKeyVersion(): string
    {
        $version = trim((string) config('document_encryption.active_key_version', 'k1'));
        if ($version === '') {
            throw new EncryptionException('MISSING_ACTIVE_KEY_VERSION', 'Active encryption key version is not configured.');
        }
        return $version;
    }

    public function isConfigured(): bool
    {
        try {
            $active = $this->activeKeyVersion();
            $this->getKey($active);
            return true;
        } catch (EncryptionException) {
            return false;
        }
    }

    /**
     * @return array{version: string, key: string}
     */
    public function getActiveKey(): array
    {
        $version = $this->activeKeyVersion();
        return [
            'version' => $version,
            'key' => $this->getKey($version),
        ];
    }

    public function getKey(string $version): string
    {
        $keys = $this->loadKeyRing();

        if (! isset($keys[$version])) {
            throw new EncryptionException('KEY_VERSION_NOT_FOUND', 'Requested encryption key version is unavailable.');
        }

        return $keys[$version];
    }

    /**
     * @return array<int, string>
     */
    public function availableVersions(): array
    {
        return array_keys($this->loadKeyRing());
    }

    public function flushCache(): void
    {
        $this->parsedKeys = null;
    }

    /**
     * Parse DOCUMENT_ENCRYPTION_KEYS="k1:base64:...,k2:base64:..."
     * Strictly rejects APP_KEY reuse and enforces 32-byte key length.
     *
     * @return array<string, string>
     */
    protected function loadKeyRing(): array
    {
        if ($this->parsedKeys !== null) {
            return $this->parsedKeys;
        }

        $rawConfig = trim((string) config('document_encryption.keys', ''));
        if ($rawConfig === '') {
            throw new EncryptionException('MISSING_ENCRYPTION_KEY', 'Dedicated document encryption keys are not configured.');
        }

        $appKeyRaw = $this->decodeRawKey((string) config('app.key', ''));
        $ring = [];

        foreach (explode(',', $rawConfig) as $entry) {
            $entry = trim($entry);
            if ($entry === '') {
                continue;
            }

            $sepPos = strpos($entry, ':');
            if ($sepPos === false) {
                throw new EncryptionException('MALFORMED_KEY_ENTRY', 'Malformed encryption key entry.');
            }

            $version = trim(substr($entry, 0, $sepPos));
            $secret = trim(substr($entry, $sepPos + 1));

            if ($version === '' || $secret === '') {
                throw new EncryptionException('MALFORMED_KEY_ENTRY', 'Empty version or secret in key entry.');
            }

            $decoded = $this->decodeRawKey($secret);
            if ($decoded === null || strlen($decoded) !== self::KEY_BYTES) {
                throw new EncryptionException('INVALID_KEY_LENGTH', 'Document encryption key must decode to exactly 32 bytes.');
            }

            if ($appKeyRaw !== null && hash_equals($appKeyRaw, $decoded)) {
                throw new EncryptionException('APP_KEY_REUSE_FORBIDDEN', 'Document encryption key must be separate from APP_KEY.');
            }

            $ring[$version] = $decoded;
        }

        if ($ring === []) {
            throw new EncryptionException('MISSING_ENCRYPTION_KEY', 'No valid document encryption keys loaded.');
        }

        $this->parsedKeys = $ring;
        return $ring;
    }

    protected function decodeRawKey(string $value): ?string
    {
        $value = trim($value);
        if ($value === '') {
            return null;
        }
        if (str_starts_with($value, 'base64:')) {
            $decoded = base64_decode(substr($value, 7), true);
            return $decoded === false ? null : $decoded;
        }
        if (ctype_xdigit($value) && strlen($value) === 64) {
            $decoded = hex2bin($value);
            return $decoded === false ? null : $decoded;
        }
        return $value;
    }
}
