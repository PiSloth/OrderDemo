<?php

namespace App\AI\Transcription\Contracts;

use App\AI\Transcription\DTOs\TranscriptionRequest;
use App\AI\Transcription\DTOs\TranscriptionResult;

interface TranscriptionProvider
{
    public function name(): string;

    public function transcribe(TranscriptionRequest $request): TranscriptionResult;
}
