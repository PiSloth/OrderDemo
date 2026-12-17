<?php

namespace App\Security\Encryption\Exceptions;

use RuntimeException;

class EncryptionException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message = 'Document encryption operation failed.',
        ?\Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }

    public function safeUserMessage(): string
    {
        return 'Unable to access encrypted document content. Please contact your system administrator.';
    }
}
