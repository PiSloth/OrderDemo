<?php

namespace App\DocumentIntelligence\Ingestion\Extractors;

use App\DocumentIntelligence\Contracts\DocumentExtractorInterface;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use RuntimeException;
use Smalot\PdfParser\Parser;

class PdfExtractor implements DocumentExtractorInterface
{
    public function supportedExtensions(): array
    {
        return ['pdf'];
    }

    public function extract(string $absoluteFilePath): ExtractedDocument
    {
        if (! is_file($absoluteFilePath)) {
            throw new RuntimeException('PDF file could not be found for extraction.');
        }

        if (! class_exists(Parser::class)) {
            throw new RuntimeException('PDF parser library is not installed.');
        }

        $parser = new Parser();
        $pdf = $parser->parseFile($absoluteFilePath);
        $rawPages = $pdf->getPages();

        $extractedPages = [];
        $pageNum = 0;

        foreach ($rawPages as $page) {
            $pageNum++;
            $text = trim((string) $page->getText());
            $text = preg_replace('/[ \t]+/', ' ', $text) ?? $text;
            $text = preg_replace('/\n{3,}/', "\n\n", $text) ?? $text;

            if ($text === '') {
                continue;
            }

            $heading = $this->detectFirstHeading($text);
            $extractedPages[] = new ExtractedPage($pageNum, $heading, $text);
        }

        if ($extractedPages === []) {
            throw new RuntimeException('No selectable text found in this PDF. Scanned image PDFs require OCR before AI indexing.');
        }

        return new ExtractedDocument(
            pages: $extractedPages,
            pageCount: max(1, $pageNum),
        );
    }

    protected function detectFirstHeading(string $pageText): ?string
    {
        $firstLine = trim(strtok($pageText, "\n") ?: '');
        if ($firstLine !== '' && mb_strlen($firstLine) >= 3 && mb_strlen($firstLine) <= 120) {
            return $firstLine;
        }

        return null;
    }
}
