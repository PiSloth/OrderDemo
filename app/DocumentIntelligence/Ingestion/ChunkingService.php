<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\DTOs\DocumentChunkDTO;
use App\DocumentIntelligence\DTOs\ExtractedDocument;

class ChunkingService
{
    public function __construct(
        protected ?MyanmarTextEncodingService $encodingService = null,
    ) {
        $this->encodingService ??= new MyanmarTextEncodingService;
    }

    /**
     * Structure-aware chunking with optional cross-page grouping inside the same section path.
     * Never mixes unrelated sections to fill a chunk, while preserving exact page_start/page_end
     * and hierarchical section_path metadata for citations.
     *
     * @return array<int, DocumentChunkDTO>
     */
    public function chunk(ExtractedDocument $document, ?string $documentTitle = null): array
    {
        $targetTokens = max(100, (int) config('document_intelligence.chunking.target_tokens', 450));
        $overlapTokens = max(0, min((int) config('document_intelligence.chunking.overlap_tokens', 60), (int) ($targetTokens / 2)));
        $crossPageEnabled = (bool) config('document_intelligence.chunking.cross_page_enabled', true);
        $respectSections = (bool) config('document_intelligence.chunking.respect_section_boundaries', true);

        $defaultEncoding = (string) ($document->extractionMetadata['detected_encoding'] ?? '');

        $chunks = [];
        $chunkIndex = 0;

        $buffer = '';
        $bufferPageStart = null;
        $bufferPageEnd = null;
        $currentSectionPath = [];
        $currentSectionTitle = null;
        $currentSectionKey = null;
        $currentProvenance = [];
        $currentExtractionMethod = null;

        $flush = function () use (
            &$chunks,
            &$chunkIndex,
            &$buffer,
            &$bufferPageStart,
            &$bufferPageEnd,
            &$currentSectionPath,
            &$currentSectionTitle,
            &$currentProvenance,
            $documentTitle,
            $defaultEncoding
        ): void {
            $trimmed = trim($buffer);
            if ($trimmed === '') {
                $buffer = '';
                $bufferPageStart = null;
                $bufferPageEnd = null;

                return;
            }

            $chunks[] = $this->makeChunk(
                index: $chunkIndex++,
                pageStart: $bufferPageStart,
                pageEnd: $bufferPageEnd ?? $bufferPageStart,
                sectionTitle: $currentSectionTitle,
                sectionPath: $currentSectionPath,
                content: $trimmed,
                documentTitle: $documentTitle,
                defaultEncoding: $defaultEncoding,
                provenance: $currentProvenance,
            );

            $buffer = '';
            $bufferPageStart = null;
            $bufferPageEnd = null;
        };

        foreach ($document->pages as $page) {
            $text = trim($page->text);
            if ($text === '') {
                continue;
            }

            $sectionPath = $page->sectionPath !== []
                ? array_values($page->sectionPath)
                : ($page->sectionTitle !== null && trim($page->sectionTitle) !== ''
                    ? [trim($page->sectionTitle)]
                    : []);
            $sectionTitle = $sectionPath !== []
                ? implode(' > ', $sectionPath)
                : ($page->sectionTitle !== null && trim($page->sectionTitle) !== '' ? trim($page->sectionTitle) : null);
            $sectionKey = mb_strtolower((string) ($sectionTitle ?? ''), 'UTF-8');

            $sectionChanged = $respectSections && $buffer !== '' && $sectionKey !== $currentSectionKey;
            $pageChanged = ! $crossPageEnabled && $buffer !== '' && $page->pageNumber !== $bufferPageEnd;
            $provenanceChanged = $buffer !== '' && $currentExtractionMethod !== null && $page->extractionMethod !== $currentExtractionMethod;

            if ($sectionChanged || $pageChanged || $provenanceChanged) {
                $flush();
            }

            $currentSectionPath = $sectionPath;
            $currentSectionTitle = $sectionTitle;
            $currentSectionKey = $sectionKey;
            $currentExtractionMethod = $page->extractionMethod;
            $currentProvenance = [
                'extraction_method' => $page->extractionMethod,
                'detected_encoding' => $page->detectedEncoding,
                'extraction_quality' => $page->extractionQuality,
                'validation_status' => $page->validationStatus,
                'quality_score' => $page->qualityScore,
            ];

            $paragraphs = preg_split('/\n{2,}/', $text) ?: [$text];

            foreach ($paragraphs as $para) {
                $para = trim($para);
                if ($para === '') {
                    continue;
                }

                $paraTokens = $this->estimateTokens($para);

                // Oversized single paragraph: flush existing buffer first, then slice cleanly
                if ($paraTokens > $targetTokens) {
                    if ($buffer !== '') {
                        $prevTail = $this->tailOverlapByTokens($buffer, $overlapTokens);
                        $prevPageEnd = $bufferPageEnd ?? $page->pageNumber;
                        $flush();
                        $para = $prevTail !== '' ? ($prevTail . "\n\n" . $para) : $para;
                        $slicePageStart = $prevTail !== '' ? $prevPageEnd : $page->pageNumber;
                    } else {
                        $slicePageStart = $page->pageNumber;
                    }

                    $targetChars = $this->charsForTokenBudget($para, $targetTokens);
                    $overlapChars = $this->charsForTokenBudget($para, $overlapTokens);
                    $offset = 0;
                    $len = mb_strlen($para, 'UTF-8');

                    while ($offset < $len) {
                        $slice = trim(mb_substr($para, $offset, $targetChars, 'UTF-8'));
                        if ($slice !== '') {
                            $chunks[] = $this->makeChunk(
                                index: $chunkIndex++,
                                pageStart: $offset === 0 ? $slicePageStart : $page->pageNumber,
                                pageEnd: $page->pageNumber,
                                sectionTitle: $currentSectionTitle,
                                sectionPath: $currentSectionPath,
                                content: $slice,
                                documentTitle: $documentTitle,
                                defaultEncoding: $defaultEncoding,
                                provenance: $currentProvenance,
                            );
                        }
                        $step = max(100, $targetChars - $overlapChars);
                        $offset += $step;
                    }
                    continue;
                }

                $candidate = $buffer === '' ? $para : ($buffer . "\n\n" . $para);
                if ($buffer !== '' && $this->estimateTokens($candidate) > $targetTokens) {
                    $prevTail = $this->tailOverlapByTokens($buffer, $overlapTokens);
                    $prevPageEnd = $bufferPageEnd ?? $page->pageNumber;
                    $flush();

                    if ($prevTail !== '') {
                        $buffer = $prevTail . "\n\n" . $para;
                        $bufferPageStart = $prevPageEnd;
                        $bufferPageEnd = $page->pageNumber;
                    } else {
                        $buffer = $para;
                        $bufferPageStart = $page->pageNumber;
                        $bufferPageEnd = $page->pageNumber;
                    }
                } else {
                    $buffer = $candidate;
                    $bufferPageStart ??= $page->pageNumber;
                    $bufferPageEnd = $page->pageNumber;
                }
            }
        }

        $flush();

        return $chunks;
    }

    /**
     * Calibrated multilingual token estimator distinguishing Myanmar Unicode density (~2.2 chars/token)
     * from English/Latin text (~3.8 chars/token).
     */
    public function estimateTokens(string $text): int
    {
        if ($text === '') {
            return 0;
        }

        $myCpt = max(1.0, (float) config('document_intelligence.chunking.myanmar_chars_per_token', 2.2));
        $enCpt = max(1.5, (float) config('document_intelligence.chunking.english_chars_per_token', 3.8));

        preg_match_all('/[\x{1000}-\x{109F}\x{AA60}-\x{AA7F}]/u', $text, $myMatches);
        $myChars = count($myMatches[0]);
        $totalChars = mb_strlen($text, 'UTF-8');
        $otherChars = max(0, $totalChars - $myChars);

        $estimate = ($myChars / $myCpt) + ($otherChars / $enCpt);

        return max(1, (int) ceil($estimate));
    }

    /**
     * @param  array<int, string>  $sectionPath
     * @param  array<string, mixed>  $provenance
     */
    protected function makeChunk(
        int $index,
        ?int $pageStart,
        ?int $pageEnd,
        ?string $sectionTitle,
        array $sectionPath,
        string $content,
        ?string $documentTitle,
        string $defaultEncoding,
        array $provenance = [],
    ): DocumentChunkDTO {
        $trimmed = trim($this->sanitizeUtf8($content));
        $cleanTitle = $sectionTitle !== null ? trim($this->sanitizeUtf8($sectionTitle)) : null;
        $cleanPath = array_values(array_filter(array_map(
            fn (string $p): string => trim($this->sanitizeUtf8($p)),
            $sectionPath
        ), static fn (string $p): bool => $p !== ''));

        $resolvedPageEnd = $pageEnd ?? $pageStart;
        $encodingInfo = $this->encodingService->inspect($trimmed);
        $encoding = $encodingInfo['encoding'] !== 'ascii'
            ? $encodingInfo['encoding']
            : ($defaultEncoding !== '' ? $defaultEncoding : 'ascii');

        $detectedEncoding = (string) ($provenance['detected_encoding'] ?? $encoding);
        $extractionMethod = (string) ($provenance['extraction_method'] ?? 'text');
        $extractionQuality = (string) ($provenance['extraction_quality'] ?? 'good');
        $validationStatus = (string) ($provenance['validation_status'] ?? 'passed');

        $metadata = array_filter([
            'document_title' => $documentTitle !== null && trim($documentTitle) !== '' ? trim($documentTitle) : null,
            'section_path' => $cleanPath,
            'page_start' => $pageStart,
            'page_end' => $resolvedPageEnd,
            'language' => $encodingInfo['language'],
            'encoding' => $encoding,
            'extraction_method' => $extractionMethod,
            'detected_encoding' => $detectedEncoding,
            'extraction_quality' => $extractionQuality,
            'validation_status' => $validationStatus,
        ], static fn ($v) => $v !== null);

        return new DocumentChunkDTO(
            chunkIndex: $index,
            pageNumber: $pageStart,
            sectionTitle: ($cleanTitle !== null && $cleanTitle !== '') ? mb_substr($cleanTitle, 0, 255, 'UTF-8') : null,
            content: $trimmed,
            tokenEstimate: $this->estimateTokens($trimmed),
            contentHash: hash('sha256', $trimmed),
            pageEnd: $resolvedPageEnd,
            sectionPath: $cleanPath,
            metadata: $metadata,
        );
    }

    protected function charsForTokenBudget(string $text, int $tokenBudget): int
    {
        if ($tokenBudget <= 0) {
            return 0;
        }

        $len = mb_strlen($text, 'UTF-8');
        $tokens = max(1, $this->estimateTokens($text));
        $avgCharsPerToken = $len / $tokens;

        return max(1, (int) round($tokenBudget * $avgCharsPerToken));
    }

    protected function sanitizeUtf8(string $text): string
    {
        if ($text === '') {
            return '';
        }

        if (function_exists('iconv')) {
            $cleaned = @iconv('UTF-8', 'UTF-8//IGNORE', $text);
            if ($cleaned !== false) {
                $text = $cleaned;
            }
        }

        if (! mb_check_encoding($text, 'UTF-8')) {
            $text = mb_scrub($text, 'UTF-8');
        }

        $text = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/', '', $text) ?? $text;

        return str_replace("\u{FFFD}", '', $text);
    }

    protected function tailOverlapByTokens(string $text, int $overlapTokens): string
    {
        if ($overlapTokens <= 0) {
            return '';
        }

        $overlapChars = $this->charsForTokenBudget($text, $overlapTokens);
        if ($overlapChars <= 0 || mb_strlen($text, 'UTF-8') <= $overlapChars) {
            return '';
        }

        return trim(mb_substr($text, -$overlapChars, null, 'UTF-8'));
    }
}
