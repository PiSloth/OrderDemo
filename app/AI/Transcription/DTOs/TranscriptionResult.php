<?php

namespace App\AI\Transcription\DTOs;

class TranscriptionResult
{
    /**
     * @param  array<int, TranscriptSegmentData>  $segments
     */
    public function __construct(
        public readonly array $segments,
        public readonly string $provider,
        public readonly string $model,
        public readonly ?string $providerResponseId = null,
        public readonly ?int $inputTokens = null,
        public readonly ?int $outputTokens = null,
        public readonly ?int $latencyMs = null,
        public readonly ?string $requestId = null,
    ) {}
}
