<?php

namespace App\AI\Analysis\Exceptions;

use RuntimeException;

class AnalysisException extends RuntimeException
{
    public const CODE_NOT_FOUND = 'analysis_not_found';
    public const CODE_DISABLED = 'analysis_disabled';
    public const CODE_UNAUTHORIZED = 'analysis_unauthorized';
    public const CODE_INVALID_PARAMETERS = 'invalid_parameters';
    public const CODE_EXECUTION_FAILED = 'execution_failed';

    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $httpStatus = 422,
    ) {
        parent::__construct($message, $httpStatus);
    }
}
