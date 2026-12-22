<?php

namespace App\AI\Exceptions;

use RuntimeException;
use Throwable;

class AIProviderException extends RuntimeException
{
    public const CODE_NOT_CONFIGURED = 'provider_not_configured';
    public const CODE_AUTHENTICATION = 'authentication_failed';
    public const CODE_RATE_LIMITED = 'rate_limited';
    public const CODE_INSUFFICIENT_QUOTA = 'insufficient_quota';
    public const CODE_INVALID_REQUEST = 'invalid_request';
    public const CODE_TIMEOUT = 'timeout';
    public const CODE_PROVIDER_UNAVAILABLE = 'provider_unavailable';
    public const CODE_STREAM_ERROR = 'stream_error';
    public const CODE_INPUT_TOKEN_LIMIT = 'input_token_limit_exceeded';
    public const CODE_USAGE_LIMIT = 'usage_limit_exceeded';
    public const CODE_MODEL_NOT_AVAILABLE = 'model_not_available';

    public function __construct(
        public readonly string $errorCode,
        public readonly string $safeMessage,
        public readonly int $httpStatus = 502,
        ?Throwable $previous = null,
    ) {
        parent::__construct($safeMessage, $httpStatus, $previous);
    }

    public static function notConfigured(): self
    {
        return new self(
            self::CODE_NOT_CONFIGURED,
            'AI service is not configured yet. Please contact your administrator.',
            503
        );
    }

    public static function authenticationFailed(?Throwable $previous = null): self
    {
        return new self(
            self::CODE_AUTHENTICATION,
            'AI service authentication failed. Please contact your administrator.',
            502,
            $previous
        );
    }

    public static function rateLimited(?Throwable $previous = null): self
    {
        return new self(
            self::CODE_RATE_LIMITED,
            'The AI service is currently busy. Please wait a moment and try again.',
            429,
            $previous
        );
    }

    public static function insufficientQuota(?Throwable $previous = null): self
    {
        return new self(
            self::CODE_INSUFFICIENT_QUOTA,
            'AI service quota has been reached. Please contact your administrator.',
            503,
            $previous
        );
    }

    public static function invalidRequest(?Throwable $previous = null): self
    {
        return new self(
            self::CODE_INVALID_REQUEST,
            'Your request could not be processed by the AI model. Please shorten or rephrase your message.',
            422,
            $previous
        );
    }

    public static function timeout(?Throwable $previous = null): self
    {
        return new self(
            self::CODE_TIMEOUT,
            'The AI service took too long to respond. Please try again.',
            504,
            $previous
        );
    }

    public static function providerUnavailable(?Throwable $previous = null): self
    {
        return new self(
            self::CODE_PROVIDER_UNAVAILABLE,
            'The AI service is temporarily unavailable. Please try again shortly.',
            502,
            $previous
        );
    }

    public static function inputTokenLimitExceeded(int $maxTokens): self
    {
        return new self(
            self::CODE_INPUT_TOKEN_LIMIT,
            "Your message exceeds the configured input limit ({$maxTokens} tokens). Please shorten your message or start a new conversation so important context is not lost.",
            422
        );
    }

    public static function usageLimitExceeded(string $period = 'daily'): self
    {
        return new self(
            self::CODE_USAGE_LIMIT,
            "You have reached your {$period} AI token usage limit. Please contact an administrator if you need a higher allowance.",
            429
        );
    }

    public static function modelNotAvailable(string $model, ?Throwable $previous = null): self
    {
        return new self(
            self::CODE_MODEL_NOT_AVAILABLE,
            "Configured AI model [{$model}] is not available in your API project. Update GEMINI_TRANSCRIPTION_MODEL in .env.",
            404,
            $previous
        );
    }
}
