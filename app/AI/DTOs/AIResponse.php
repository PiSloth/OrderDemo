<?php

namespace App\AI\DTOs;

final readonly class AIResponse
{
    /**
     * @param  array<string, mixed>  $metadata
     */
    public function __construct(
        public string $content,
        public string $provider,
        public string $model,
        public ?string $providerResponseId = null,
        public ?int $inputTokens = null,
        public ?int $outputTokens = null,
        public ?string $finishReason = null,
        public array $metadata = [],
        public bool $cancelled = false,
        public ?int $cachedTokens = null,
        public ?string $requestId = null,
        public ?int $latencyMs = null,
        public array $toolCalls = [],
    ) {}
}
