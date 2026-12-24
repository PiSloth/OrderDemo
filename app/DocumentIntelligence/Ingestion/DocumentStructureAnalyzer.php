<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\DTOs\ExtractedPage;

class DocumentStructureAnalyzer
{
    /**
     * Strip repeating page headers/footers and standalone page numbers, then parse
     * hierarchical English & Burmese headings into section_path stacks carried across pages.
     *
     * @param  array<int, array{page_number: int, text: string}>  $rawPages
     * @return array{
     *   pages: array<int, ExtractedPage>,
     *   stripped_header_footer_lines: int,
     *   headings_detected: int
     * }
     */
    public function cleanAndAnalyzePages(array $rawPages, ?string $documentTitle = null): array
    {
        if ($rawPages === []) {
            return [
                'pages' => [],
                'stripped_header_footer_lines' => 0,
                'headings_detected' => 0,
            ];
        }

        $stripEnabled = (bool) config('document_intelligence.indexing.strip_repeating_headers_footers', true);
        $minRatio = max(0.3, min(1.0, (float) config('document_intelligence.indexing.header_footer_min_page_ratio', 0.5)));

        $repeatingHeaderFooters = [];
        if ($stripEnabled && count($rawPages) >= 3) {
            $repeatingHeaderFooters = $this->detectRepeatingHeaderFooterLines($rawPages, $minRatio);
        }

        $strippedCount = 0;
        $headingsDetected = 0;
        $headingStack = [];
        $structuredPages = [];

        foreach ($rawPages as $entry) {
            $pageNumber = (int) $entry['page_number'];
            $extractionMethod = (string) ($entry['extraction_method'] ?? 'text');
            $detectedEncoding = (string) ($entry['detected_encoding'] ?? 'unicode');
            $language = (string) ($entry['language'] ?? 'en');
            $extractionQuality = (string) ($entry['extraction_quality'] ?? 'good');
            $validationStatus = (string) ($entry['validation_status'] ?? 'passed');
            $qualityScore = (float) ($entry['quality_score'] ?? 1.0);

            $lines = preg_split("/\r\n|\n|\r/", (string) $entry['text']) ?: [];
            $cleanedLines = $this->stripPageBoilerplate($lines, $repeatingHeaderFooters, $stripEnabled, $strippedCount);

            $currentBlockLines = [];

            foreach ($cleanedLines as $line) {
                $trimmed = trim($line);
                if ($trimmed === '') {
                    if ($currentBlockLines !== [] && end($currentBlockLines) !== '') {
                        $currentBlockLines[] = '';
                    }
                    continue;
                }

                $headingInfo = $this->parseHeading($trimmed);
                if ($headingInfo !== null) {
                    // Flush content gathered under the previous heading on this page
                    $blockText = trim(implode("\n", $currentBlockLines));
                    if ($blockText !== '') {
                        $path = $this->orderedPath($headingStack);
                        $structuredPages[] = new ExtractedPage(
                            pageNumber: $pageNumber,
                            sectionTitle: $path !== [] ? implode(' > ', $path) : $documentTitle,
                            text: $blockText,
                            sectionPath: $path,
                            extractionMethod: $extractionMethod,
                            detectedEncoding: $detectedEncoding,
                            language: $language,
                            extractionQuality: $extractionQuality,
                            validationStatus: $validationStatus,
                            qualityScore: $qualityScore,
                        );
                        $currentBlockLines = [];
                    }

                    $level = $headingInfo['level'];
                    $label = mb_substr($headingInfo['label'], 0, 180, 'UTF-8');
                    $headingStack[$level] = $label;

                    // Clear deeper levels whenever a higher/equal heading begins
                    foreach (array_keys($headingStack) as $existingLevel) {
                        if ($existingLevel > $level) {
                            unset($headingStack[$existingLevel]);
                        }
                    }
                    ksort($headingStack);
                    $headingsDetected++;
                    $currentBlockLines[] = $trimmed;
                    continue;
                }

                $currentBlockLines[] = $trimmed;
            }

            $finalBlockText = trim(implode("\n", $currentBlockLines));
            if ($finalBlockText !== '') {
                $path = $this->orderedPath($headingStack);
                $structuredPages[] = new ExtractedPage(
                    pageNumber: $pageNumber,
                    sectionTitle: $path !== [] ? implode(' > ', $path) : $documentTitle,
                    text: $finalBlockText,
                    sectionPath: $path,
                    extractionMethod: $extractionMethod,
                    detectedEncoding: $detectedEncoding,
                    language: $language,
                    extractionQuality: $extractionQuality,
                    validationStatus: $validationStatus,
                    qualityScore: $qualityScore,
                );
            }
        }

        return [
            'pages' => $structuredPages,
            'stripped_header_footer_lines' => $strippedCount,
            'headings_detected' => $headingsDetected,
        ];
    }

    /**
     * Detect normalized top-2 / bottom-2 lines that repeat across >= $minRatio of pages.
     *
     * @param  array<int, array{page_number: int, text: string}>  $rawPages
     * @return array<string, true>
     */
    protected function detectRepeatingHeaderFooterLines(array $rawPages, float $minRatio): array
    {
        $totalPages = count($rawPages);
        $threshold = (int) ceil($totalPages * $minRatio);
        $linePageCounts = [];

        foreach ($rawPages as $entry) {
            $lines = array_values(array_filter(
                array_map('trim', preg_split("/\r\n|\n|\r/", (string) $entry['text']) ?: []),
                static fn (string $l): bool => $l !== ''
            ));

            if ($lines === []) {
                continue;
            }

            $edgeLines = array_merge(
                array_slice($lines, 0, min(2, count($lines))),
                count($lines) > 2 ? array_slice($lines, -2) : []
            );

            $seenOnPage = [];
            foreach ($edgeLines as $edge) {
                if (mb_strlen($edge, 'UTF-8') > 140) {
                    continue;
                }
                // Never strip actual numbered chapter/section headings as headers
                if ($this->parseHeading($edge) !== null && preg_match('/^(\d+\.|chapter|section|part|အခန်း)/iu', $edge) === 1) {
                    continue;
                }
                $norm = $this->normalizeEdgeLine($edge);
                if ($norm === '' || isset($seenOnPage[$norm])) {
                    continue;
                }
                $seenOnPage[$norm] = true;
                $linePageCounts[$norm] = ($linePageCounts[$norm] ?? 0) + 1;
            }
        }

        $repeating = [];
        foreach ($linePageCounts as $norm => $count) {
            if ($count >= $threshold) {
                $repeating[$norm] = true;
            }
        }

        return $repeating;
    }

    /**
     * @param  array<int, string>  $lines
     * @param  array<string, true>  $repeatingHeaderFooters
     * @return array<int, string>
     */
    protected function stripPageBoilerplate(
        array $lines,
        array $repeatingHeaderFooters,
        bool $stripEnabled,
        int &$strippedCount
    ): array {
        if (! $stripEnabled) {
            return $lines;
        }

        // Trim leading repeating headers / standalone page numbers (up to 3 non-empty lines)
        $checked = 0;
        $start = 0;
        $count = count($lines);
        while ($start < $count && $checked < 3) {
            $trimmed = trim($lines[$start]);
            if ($trimmed === '') {
                $start++;
                continue;
            }
            $checked++;
            if ($this->isBoilerplateEdgeLine($trimmed, $repeatingHeaderFooters)) {
                $strippedCount++;
                $start++;
                continue;
            }
            break;
        }

        // Trim trailing repeating footers / standalone page numbers (up to 3 non-empty lines)
        $checked = 0;
        $end = $count - 1;
        while ($end >= $start && $checked < 3) {
            $trimmed = trim($lines[$end]);
            if ($trimmed === '') {
                $end--;
                continue;
            }
            $checked++;
            if ($this->isBoilerplateEdgeLine($trimmed, $repeatingHeaderFooters)) {
                $strippedCount++;
                $end--;
                continue;
            }
            break;
        }

        if ($start > $end) {
            return [];
        }

        return array_slice($lines, $start, $end - $start + 1);
    }

    /**
     * @param  array<string, true>  $repeatingHeaderFooters
     */
    protected function isBoilerplateEdgeLine(string $trimmed, array $repeatingHeaderFooters): bool
    {
        if ($this->isStandalonePageNumber($trimmed)) {
            return true;
        }

        $norm = $this->normalizeEdgeLine($trimmed);

        return $norm !== '' && isset($repeatingHeaderFooters[$norm]);
    }

    protected function isStandalonePageNumber(string $line): bool
    {
        return preg_match('/^(?:page\s*[\d\x{1040}-\x{1049}]+(?:\s*(?:of|\/)\s*[\d\x{1040}-\x{1049}]+)?|[-–—]?\s*[\d\x{1040}-\x{1049}]+\s*[-–—]?|စာမျက်နှာ\s*[\d\x{1040}-\x{1049}]+(?:\s*\/\s*[\d\x{1040}-\x{1049}]+)?)$/iu', $line) === 1;
    }

    protected function normalizeEdgeLine(string $line): string
    {
        $lower = mb_strtolower(trim($line), 'UTF-8');
        $collapsed = preg_replace('/[\d\x{1040}-\x{1049}]+/u', '#', $lower) ?? $lower;

        return trim(preg_replace('/\s+/u', ' ', $collapsed) ?? $collapsed);
    }

    /**
     * Parse English & Burmese hierarchical headings and return level (1..3) + clean label.
     *
     * @return array{level: int, label: string}|null
     */
    public function parseHeading(string $line): ?array
    {
        $len = mb_strlen($line, 'UTF-8');
        if ($len < 3 || $len > 140) {
            return null;
        }

        // Markdown headings
        if (preg_match('/^(#{1,3})\s+(.+)$/u', $line, $m) === 1) {
            return [
                'level' => strlen($m[1]),
                'label' => trim($m[2]),
            ];
        }

        // Reject sentence-like lines ending in full stop / Myanmar full stop
        if (preg_match('/(?:\.|။)$/u', $line) === 1 && ! preg_match('/^(?:chapter|part|section|အခန်း)/iu', $line)) {
            return null;
        }

        // Level 3: 2.1.1 Subsection title
        if (preg_match('/^(?:[\d\x{1040}-\x{1049}]+\.[\d\x{1040}-\x{1049}]+\.[\d\x{1040}-\x{1049}]+\.?)\s+\S/u', $line) === 1) {
            return ['level' => 3, 'label' => $line];
        }

        // Level 2: 2.1 Working Hours / ၁.၁ ...
        if (preg_match('/^(?:[\d\x{1040}-\x{1049}]+\.[\d\x{1040}-\x{1049}]+\.?)\s+\S/u', $line) === 1) {
            return ['level' => 2, 'label' => $line];
        }

        // Level 1: Chapter / Part / Section / Burmese အခန်း
        if (preg_match('/^(?:chapter|part|section|appendix)\s+[\w\dIVX]+(?:\s*[:\-–—]?\s+.*)?$/iu', $line) === 1) {
            return ['level' => 1, 'label' => $line];
        }
        if (preg_match('/^အခန်း\s*[\(\[]?[\d\x{1040}-\x{1049}]+[\)\]]?\s*[:\-–—]?\s*\S*/u', $line) === 1) {
            return ['level' => 1, 'label' => $line];
        }

        // Level 1: Top-level numbered heading (e.g., "2. Attendance Policy") — keep strict so numbered list items aren't mistaken
        if ($len <= 80 && preg_match('/^([\d\x{1040}-\x{1049}]{1,2})\.\s+([A-Z\x{1000}-\x{109F}].*)$/u', $line) === 1) {
            $wordCount = count(preg_split('/\s+/u', $line) ?: []);
            if ($wordCount <= 9 && preg_match('/(policy|procedure|guideline|introduction|overview|scope|purpose|attendance|leave|overtime|disciplinary|benefits|conduct|security|access|email|ticket|setup|မူဝါဒ|လုပ်ထုံးလုပ်နည်း|နိဒါန်း|ရည်ရွယ်ချက်|ခွင့်|အချိန်ပို|စည်းကမ်း|လျှောက်ထား)/iu', $line) === 1) {
                return ['level' => 1, 'label' => $line];
            }
        }

        return null;
    }

    /**
     * @param  array<int, string>  $headingStack
     * @return array<int, string>
     */
    protected function orderedPath(array $headingStack): array
    {
        ksort($headingStack);

        return array_values(array_filter(array_map('trim', $headingStack), static fn (string $s): bool => $s !== ''));
    }
}
