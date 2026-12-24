<?php

namespace App\DocumentIntelligence\Exceptions;

use RuntimeException;
use Throwable;

class EmbeddingRateLimitException extends RuntimeException
{
    public const CLASS_PER_MINUTE = 'per_minute';
    public const CLASS_RPM = 'rpm';
    public const CLASS_TEMPORARY_CAPACITY = 'temporary_capacity';
    public const CLASS_DAILY_QUOTA = 'daily_quota';
    public const CLASS_BILLING_DISABLED = 'billing_disabled';
    public const CLASS_INVALID_API_KEY = 'invalid_api_key';
    public const CLASS_PERMANENT = 'permanent';

    /**
     * @param  array<string, mixed>  $diagnostics
     */
    public function __construct(
        string $message,
        public readonly string $classification = self::CLASS_TEMPORARY_CAPACITY,
        public readonly int $retryAfterSeconds = 0,
        public readonly array $diagnostics = [],
        int $code = 0,
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, $code, $previous);
    }

    public function isRetryable(): bool
    {
        return in_array($this->classification, [
            self::CLASS_PER_MINUTE,
            self::CLASS_RPM,
            self::CLASS_TEMPORARY_CAPACITY,
        ], true);
    }

    public function isDailyQuota(): bool
    {
        return $this->classification === self::CLASS_DAILY_QUOTA;
    }

    public function isPermanentAuthOrBilling(): bool
    {
        return in_array($this->classification, [
            self::CLASS_BILLING_DISABLED,
            self::CLASS_INVALID_API_KEY,
        ], true);
    }
}
