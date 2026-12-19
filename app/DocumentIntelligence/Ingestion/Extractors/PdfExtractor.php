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
            $text = $this->sanitizeUtf8((string) $page->getText());
            $text = preg_replace('/[ \t]+/u', ' ', $text) ?? $text;
            $text = preg_replace('/\n{3,}/u', "\n\n", $text) ?? $text;
            $text = trim($text);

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

    protected function sanitizeUtf8(string $text): string
    {
        if ($text === '') {
            return '';
        }

        // Convert / strip any invalid UTF-8 byte sequences emitted by Smalot\PdfParser
        if (function_exists('iconv')) {
            $cleaned = @iconv('UTF-8', 'UTF-8//IGNORE', $text);
            if ($cleaned !== false) {
                $text = $cleaned;
            }
        }

        if (! mb_check_encoding($text, 'UTF-8')) {
            $text = mb_scrub($text, 'UTF-8');
        }

        // Remove ASCII control characters (except \t, \n, \r) and Unicode replacement chars
        $text = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/', '', $text) ?? $text;
        $text = str_replace("\u{FFFD}", '', $text);

        return $text;
    }
}
