<?php

namespace App\AI\Transcription\Exceptions;

use RuntimeException;

class DuplicateChunkException extends RuntimeException
{
    public function __construct(
        public readonly int $sequence,
        public readonly bool $checksumMatches,
        public readonly int $existingChunkId,
    ) {
        $detail = $checksumMatches
            ? "Chunk sequence {$sequence} was already uploaded."
            : "Chunk sequence {$sequence} already exists with a different checksum.";

        parent::__construct($detail, 409);
    }
}
