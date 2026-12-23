<?php

namespace App\DocumentIntelligence\Ingestion\Extractors;

use App\DocumentIntelligence\Contracts\DocumentExtractorInterface;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\Ingestion\DocumentStructureAnalyzer;
use App\DocumentIntelligence\Ingestion\MyanmarTextEncodingService;
use RuntimeException;
use Smalot\PdfParser\Parser;
use Symfony\Component\Process\Process;
use Throwable;

class PdfExtractor implements DocumentExtractorInterface
{
    public function __construct(
        protected ?DocumentStructureAnalyzer $structureAnalyzer = null,
        protected ?MyanmarTextEncodingService $encodingService = null,
    ) {
        $this->structureAnalyzer ??= new DocumentStructureAnalyzer;
        $this->encodingService ??= new MyanmarTextEncodingService;
    }

    public function supportedExtensions(): array
    {
        return ['pdf'];
    }

    public function extract(string $absoluteFilePath): ExtractedDocument
    {
        if (! is_file($absoluteFilePath)) {
            throw new RuntimeException('PDF file could not be found for extraction.');
        }

        $collected = null;
        $pageNum = 0;
        $extractorUsed = 'smalot_pdfparser';

        // Fast-path: use native Poppler `pdftotext` when available (orders of magnitude faster and low PHP RAM)
        if ((bool) config('document_intelligence.indexing.prefer_pdftotext', true)) {
            $native = $this->extractRawPagesViaPdftotext($absoluteFilePath);
            if ($native !== null && $native['pages'] !== []) {
                $collected = $native['pages'];
                $pageNum = $native['page_count'];
                $extractorUsed = 'pdftotext';
            }
        }

        // Seamless pure-PHP fallback when `pdftotext` is unavailable or fails
        if ($collected === null) {
            $fallback = $this->extractRawPagesViaSmalot($absoluteFilePath);
            $collected = $fallback['pages'];
            $pageNum = $fallback['page_count'];
            $extractorUsed = 'smalot_pdfparser';
        }

        if ($collected === []) {
            throw new RuntimeException('No selectable text found in this PDF. Scanned image PDFs require OCR before AI indexing.');
        }

        $analyzed = $this->structureAnalyzer->cleanAndAnalyzePages($collected);
        $pages = $analyzed['pages'];

        $sampleText = implode("\n\n", array_map(static fn ($p): string => $p->text, array_slice($pages, 0, 10)));
        $encodingInfo = $this->encodingService->inspect($sampleText);

        return new ExtractedDocument(
            pages: $pages,
            pageCount: max(1, $pageNum),
            metadata: [],
            extractionMetadata: [
                'extractor' => $extractorUsed,
                'stripped_header_footer_lines' => $analyzed['stripped_header_footer_lines'],
                'headings_detected' => $analyzed['headings_detected'],
                'detected_language' => $encodingInfo['language'],
                'detected_encoding' => $encodingInfo['encoding'],
                'encoding_warnings' => $encodingInfo['warnings'],
            ],
        );
    }

    /**
     * Extract per-page text via native `pdftotext` binary when installed.
     * Returns null on missing binary or non-zero exit so fallback to Smalot\PdfParser runs cleanly.
     *
     * @return array{pages: array<int, array{page_number: int, text: string}>, page_count: int}|null
     */
    protected function extractRawPagesViaPdftotext(string $absoluteFilePath): ?array
    {
        $binary = trim((string) config('document_intelligence.indexing.pdftotext_binary', 'pdftotext'));
        if ($binary === '') {
            return null;
        }

        $timeout = max(5, (int) config('document_intelligence.indexing.pdftotext_timeout', 60));

        try {
            $process = new Process([$binary, '-enc', 'UTF-8', $absoluteFilePath, '-']);
            $process->setTimeout($timeout);
            $process->run();

            if (! $process->isSuccessful()) {
                return null;
            }

            $output = $process->getOutput();
            if ($output === '') {
                return null;
            }

            $pages = $this->splitPdftotextOutput($output);
            $rawSplits = explode("\f", $output);
            // Poppler appends a trailing form-feed after the final page
            if (count($rawSplits) > 1 && trim((string) end($rawSplits)) === '') {
                array_pop($rawSplits);
            }

            return [
                'pages' => $pages,
                'page_count' => max(count($rawSplits), count($pages)),
            ];
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Split form-feed (\f) delimited `pdftotext` stdout into normalized 1-based page entries.
     *
     * @return array<int, array{page_number: int, text: string}>
     */
    public function splitPdftotextOutput(string $rawOutput): array
    {
        $rawSplits = explode("\f", $rawOutput);
        if (count($rawSplits) > 1 && trim((string) end($rawSplits)) === '') {
            array_pop($rawSplits);
        }

        $collected = [];
        foreach ($rawSplits as $idx => $rawText) {
            $text = $this->normalizePageText($rawText);
            if ($text === '') {
                continue;
            }

            $collected[] = [
                'page_number' => $idx + 1,
                'text' => $text,
            ];
        }

        return $collected;
    }

    /**
     * @return array{pages: array<int, array{page_number: int, text: string}>, page_count: int}
     */
    protected function extractRawPagesViaSmalot(string $absoluteFilePath): array
    {
        if (! class_exists(Parser::class)) {
            throw new RuntimeException('PDF parser library is not installed.');
        }

        $parser = new Parser();
        $pdf = $parser->parseFile($absoluteFilePath);
        $rawPages = $pdf->getPages();

        $collected = [];
        $pageNum = 0;

        foreach ($rawPages as $page) {
            $pageNum++;
            $text = $this->normalizePageText((string) $page->getText());
            if ($text === '') {
                continue;
            }

            $collected[] = [
                'page_number' => $pageNum,
                'text' => $text,
            ];
        }

        return [
            'pages' => $collected,
            'page_count' => max(1, $pageNum),
        ];
    }

    protected function normalizePageText(string $rawText): string
    {
        $text = $this->sanitizeUtf8($rawText);
        $text = preg_replace('/[ \t]+/u', ' ', $text) ?? $text;
        $text = preg_replace('/\n{3,}/u', "\n\n", $text) ?? $text;

        return trim($text);
    }

    protected function sanitizeUtf8(string $text): string
    {
        if ($text === '') {
            return '';
        }

        // Convert / strip any invalid UTF-8 byte sequences emitted by PDF parsers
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
