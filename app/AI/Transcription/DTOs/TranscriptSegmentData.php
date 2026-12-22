<?php

namespace App\AI\Transcription\DTOs;

class TranscriptSegmentData
{
    public function __construct(
        public readonly int $startTimeMs,
        public readonly int $endTimeMs,
        public readonly string $text,
        public readonly ?string $language = null,
        public readonly ?string $speakerLabel = null,
        public readonly ?float $confidence = null,
    ) {}
}
