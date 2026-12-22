<?php

namespace App\AI\Transcription\Exceptions;

use RuntimeException;

class IncompleteRecordingException extends RuntimeException
{
    /**
     * @param  array<int, int>  $missingSequences
     */
    public function __construct(
        public readonly array $missingSequences,
        string $message = 'Cannot finalize recording because some audio chunks are missing.',
    ) {
        parent::__construct($message, 422);
    }
}
