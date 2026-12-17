<?php

namespace App\Security\Encryption\DTOs;

use App\Security\Encryption\Exceptions\EncryptionException;

final class EncryptedPayload
{
    public const ENVELOPE_MARKER = 1;

    public function __construct(
        public readonly int $formatVersion,
        public readonly string $mode,
        public readonly string $algorithm,
        public readonly string $keyVersion,
        public readonly string $ivBase64,
        public readonly string $tagBase64,
        public readonly string $ciphertextBase64,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            '__enc' => self::ENVELOPE_MARKER,
            'v' => $this->formatVersion,
            'mode' => $this->mode,
            'alg' => $this->algorithm,
            'kv' => $this->keyVersion,
            'iv' => $this->ivBase64,
            'tag' => $this->tagBase64,
            'ct' => $this->ciphertextBase64,
        ];
    }

    public function toJson(): string
    {
        $json = json_encode($this->toArray(), JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return $json;
    }

    public static function isEnvelopeArray(mixed $value): bool
    {
        return is_array($value)
            && isset($value['__enc'])
            && (int) $value['__enc'] === self::ENVELOPE_MARKER;
    }

    public static function isEnvelopeJson(?string $value): bool
    {
        if ($value === null || $value === '') {
            return false;
        }
        $trimmed = ltrim($value);
        if (! str_starts_with($trimmed, '{') || ! str_contains($trimmed, '"__enc"')) {
            return false;
        }
        $decoded = json_decode($trimmed, true);
        return self::isEnvelopeArray($decoded);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public static function fromArray(array $data): self
    {
        if (! self::isEnvelopeArray($data)) {
            throw new EncryptionException('INVALID_ENVELOPE', 'Invalid encrypted payload envelope.');
        }

        foreach (['v', 'mode', 'alg', 'kv', 'iv', 'tag', 'ct'] as $required) {
            if (! array_key_exists($required, $data) || $data[$required] === '' || $data[$required] === null) {
                throw new EncryptionException('INVALID_METADATA', "Missing encrypted envelope field.");
            }
        }

        if (! is_int($data['v']) && ! ctype_digit((string) $data['v'])) {
            throw new EncryptionException('INVALID_METADATA', 'Invalid encryption format version.');
        }

        return new self(
            formatVersion: (int) $data['v'],
            mode: (string) $data['mode'],
            algorithm: (string) $data['alg'],
            keyVersion: (string) $data['kv'],
            ivBase64: (string) $data['iv'],
            tagBase64: (string) $data['tag'],
            ciphertextBase64: (string) $data['ct'],
        );
    }

    public static function fromJson(string $json): self
    {
        $decoded = json_decode($json, true);
        if (! is_array($decoded)) {
            throw new EncryptionException('INVALID_ENVELOPE', 'Malformed encrypted JSON envelope.');
        }
        return self::fromArray($decoded);
    }
}
