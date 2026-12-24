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
        protected ?PdfVisionExtractor $visionExtractor = null,
    ) {
        $this->structureAnalyzer ??= new DocumentStructureAnalyzer;
        $this->encodingService ??= new MyanmarTextEncodingService;
        $this->visionExtractor ??= new PdfVisionExtractor;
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

        // Page-level Burmese & extraction quality validation (NEVER blindly auto-converts Zawgyi)
        $pagesPassed = 0;
        $pagesDegraded = 0;
        $pagesPoor = 0;
        $pagesVisionExtracted = 0;
        $pagesVisionFailed = 0;
        $visionDurationMs = 0;
        $failingPageNumbers = [];
        $qualityByPage = [];

        foreach ($collected as $idx => $entry) {
            $pNum = (int) $entry['page_number'];
            $q = $this->encodingService->assessPageQuality((string) $entry['text'], $pNum);
            $qualityByPage[$idx] = $q;

            if ($q['extraction_quality'] === 'good') {
                $pagesPassed++;
            } elseif ($q['extraction_quality'] === 'degraded') {
                $pagesDegraded++;
            } else {
                $pagesPoor++;
                if ($q['needs_vision_fallback']) {
                    $failingPageNumbers[] = $pNum;
                }
            }
        }

        // Selective opt-in Gemini Vision fallback ONLY for pages failing text extraction validation
        $visionEnabled = $this->visionExtractor->isEnabled();
        if ($visionEnabled && $failingPageNumbers !== []) {
            $visionStarted = microtime(true);
            $visionResults = $this->visionExtractor->extractPages($absoluteFilePath, $failingPageNumbers);
            $visionDurationMs = (int) round((microtime(true) - $visionStarted) * 1000);

            foreach ($collected as $idx => &$entry) {
                $pNum = (int) $entry['page_number'];
                if (! in_array($pNum, $failingPageNumbers, true)) {
                    continue;
                }

                $vis = $visionResults[$pNum] ?? null;
                if ($vis === null || trim((string) ($vis['text'] ?? '')) === '') {
                    $pagesVisionFailed++;
                    continue;
                }

                $visQuality = $this->encodingService->assessPageQuality((string) $vis['text'], $pNum);
                $oldScore = (float) ($qualityByPage[$idx]['quality_score'] ?? 0.0);

                // Replace raw text ONLY when Vision strictly improves quality or passes validation
                if ($visQuality['validation_status'] === 'passed' || $visQuality['quality_score'] > $oldScore) {
                    $entry['text'] = $this->normalizePageText((string) $vis['text']);
                    $visQuality['validation_status'] = 'recovered_via_vision';
                    $entry['extraction_method'] = 'gemini_vision';
                    $qualityByPage[$idx] = $visQuality;
                    $pagesVisionExtracted++;
                } else {
                    $pagesVisionFailed++;
                }
            }
            unset($entry);
        }

        // Attach per-page provenance and drop any remaining empty/scanned pages
        $usablePages = [];
        foreach ($collected as $idx => $entry) {
            $trimmedText = trim((string) $entry['text']);
            if ($trimmedText === '') {
                continue;
            }
            $q = $qualityByPage[$idx];
            $usablePages[] = [
                'page_number' => (int) $entry['page_number'],
                'text' => $trimmedText,
                'extraction_method' => (string) ($entry['extraction_method'] ?? $extractorUsed),
                'detected_encoding' => (string) ($q['detected_encoding'] ?? 'unicode'),
                'language' => (string) ($q['language'] ?? 'en'),
                'extraction_quality' => (string) ($q['extraction_quality'] ?? 'good'),
                'validation_status' => (string) ($q['validation_status'] ?? 'passed'),
                'quality_score' => (float) ($q['quality_score'] ?? 1.0),
            ];
        }

        if ($usablePages === []) {
            throw new RuntimeException('No selectable text found in this PDF. Scanned image PDFs require OCR before AI indexing.');
        }

        $analyzed = $this->structureAnalyzer->cleanAndAnalyzePages($usablePages);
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
                'pages_passed' => $pagesPassed,
                'pages_degraded' => $pagesDegraded,
                'pages_poor' => $pagesPoor,
                'pages_vision_extracted' => $pagesVisionExtracted,
                'pages_vision_failed' => $pagesVisionFailed,
                'vision_enabled' => $visionEnabled,
                'vision_duration_ms' => $visionDurationMs,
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
            $collected[] = [
                'page_number' => $idx + 1,
                'text' => $this->normalizePageText($rawText),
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
            $collected[] = [
                'page_number' => $pageNum,
                'text' => $this->normalizePageText((string) $page->getText()),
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
