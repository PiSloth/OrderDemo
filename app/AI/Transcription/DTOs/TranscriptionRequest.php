<?php

namespace App\AI\Transcription\DTOs;

class TranscriptionRequest
{
    public function __construct(
        public readonly string $audioPath,
        public readonly string $audioDisk,
        public readonly string $mimeType,
        public readonly string $model,
        public readonly int $segmentIndex = 0,
        public readonly int $segmentOffsetMs = 0,
        public readonly ?int $durationMs = null,
        public readonly int $timeoutSeconds = 150,
        public readonly ?string $requestId = null,
        public readonly ?int $recordingId = null,
    ) {}
}
