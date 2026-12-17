<?php

namespace App\DocumentIntelligence\Contracts;

use App\DocumentIntelligence\DTOs\ExtractedDocument;

interface DocumentExtractorInterface
{
    /**
     * @return array<int, string>
     */
    public function supportedExtensions(): array;

    public function extract(string $absoluteFilePath): ExtractedDocument;
}
