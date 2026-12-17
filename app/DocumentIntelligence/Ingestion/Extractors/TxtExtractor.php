<?php

namespace App\DocumentIntelligence\Ingestion\Extractors;

use App\DocumentIntelligence\Contracts\DocumentExtractorInterface;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use RuntimeException;

class TxtExtractor implements DocumentExtractorInterface
{
    public function supportedExtensions(): array
    {
        return ['txt', 'md'];
    }

    public function extract(string $absoluteFilePath): ExtractedDocument
    {
        if (! is_file($absoluteFilePath)) {
            throw new RuntimeException('Text file could not be found for extraction.');
        }

        $raw = (string) file_get_contents($absoluteFilePath);
        $clean = str_replace(["\r\n", "\r"], "\n", $raw);
        $clean = trim($clean);

        if ($clean === '') {
            throw new RuntimeException('The uploaded text file is empty.');
        }

        // Split by Markdown-style or uppercase section headings when present
        $lines = explode("\n", $clean);
        $pages = [];
        $currentHeading = null;
        $buffer = [];

        foreach ($lines as $line) {
            if (preg_match('/^#{1,4}\s+(.+)$/', trim($line), $match)) {
                if ($buffer !== []) {
                    $pages[] = new ExtractedPage(1, $currentHeading, trim(implode("\n", $buffer)));
                    $buffer = [];
                }
                $currentHeading = trim($match[1]);
                continue;
            }
            $buffer[] = $line;
        }

        if ($buffer !== []) {
            $pages[] = new ExtractedPage(1, $currentHeading, trim(implode("\n", $buffer)));
        }

        return new ExtractedDocument(
            pages: $pages !== [] ? $pages : [new ExtractedPage(1, null, $clean)],
            pageCount: 1,
        );
    }
}
