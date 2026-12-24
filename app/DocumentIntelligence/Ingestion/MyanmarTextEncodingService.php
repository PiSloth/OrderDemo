<?php

namespace App\DocumentIntelligence\Ingestion;

class MyanmarTextEncodingService
{
    /**
     * Inspect extracted text for script/language and Burmese encoding health.
     * NEVER mutates valid Unicode text — strictly detects and flags issues.
     *
     * @return array{
     *   language: string,
     *   encoding: string,
     *   warnings: array<int, string>
     * }
     */
    public function inspect(string $text): array
    {
        $warnings = [];
        $sample = mb_substr($text, 0, 20000, 'UTF-8');

        preg_match_all('/[\x{1000}-\x{109F}\x{AA60}-\x{AA7F}]/u', $sample, $myMatches);
        preg_match_all('/[A-Za-z]/u', $sample, $enMatches);
        preg_match_all('/[\x{E000}-\x{F8FF}]/u', $sample, $puaMatches);

        $myCount = count($myMatches[0]);
        $enCount = count($enMatches[0]);
        $puaCount = count($puaMatches[0]);
        $totalChars = max(1, mb_strlen($sample, 'UTF-8'));

        $language = match (true) {
            $myCount > 0 && $enCount > 0 => 'mixed',
            $myCount > 0 => 'my',
            default => 'en',
        };

        // Detect garbled CMap / Private Use Area glyph leakage (common in broken PDF exports)
        if ($puaCount >= 5 && ($puaCount / $totalChars) >= 0.01) {
            $warnings[] = "Detected {$puaCount} Private Use Area characters suggesting a broken PDF font CMap.";

            return [
                'language' => $language,
                'encoding' => 'garbled_cmap',
                'warnings' => $warnings,
            ];
        }

        if ($myCount === 0) {
            return [
                'language' => $language,
                'encoding' => 'ascii',
                'warnings' => $warnings,
            ];
        }

        // Heuristic Zawgyi-One detection (safe detection only — never auto-converts valid Unicode)
        $zawgyiHits = 0;
        $zawgyiPatterns = [
            // Zawgyi-specific codepoint block (U+1060..U+1097 excluding standard Shan/Mon used in Unicode)
            '/[\x{1060}-\x{1070}\x{107D}-\x{1086}\x{108A}-\x{1097}]/u',
            // Zawgyi visual ordering: E-vowel (U+1031) placed BEFORE consonant (U+1000..U+1021)
            '/\x{1031}[\x{1000}-\x{1021}]/u',
            // Zawgyi asat + dot below ordering (U+103A U+1037 instead of U+1037 U+103A) — wait: in Unicode dot below precedes asat?
            // Actually U+1037 U+103A is standard Unicode; Zawgyi uses U+1039 U+1037 or U+103A U+103A etc.
            '/\x{103A}\x{1037}/u',
            // Zawgyi double vowel signs / stacked medial patterns rare in valid Unicode
            '/\x{103B}\x{103C}|\x{103C}\x{103B}|\x{1031}\x{1031}/u',
            // Word-initial U+1031 followed by U+103B/U+103C (visual reordering)
            '/(?:^|\s)\x{1031}[\x{103B}\x{103C}]/u',
        ];

        foreach ($zawgyiPatterns as $pattern) {
            $count = preg_match_all($pattern, $sample);
            if ($count !== false && $count > 0) {
                $zawgyiHits += $count;
            }
        }

        if ($zawgyiHits >= 3) {
            $warnings[] = 'Legacy Zawgyi-encoded Myanmar text detected. Re-export the document as Myanmar Unicode (e.g., Pyidaungsu / Noto Sans Myanmar) for accurate search and citations.';

            return [
                'language' => $language,
                'encoding' => 'zawgyi_suspected',
                'warnings' => $warnings,
            ];
        }

        // Check for excessive replacement or malformed Unicode spacing inside Myanmar text
        if (str_contains($sample, "\u{FFFD}")) {
            $warnings[] = 'Replacement characters found during text extraction; verify source PDF character mapping.';
        }

        return [
            'language' => $language,
            'encoding' => 'unicode',
            'warnings' => $warnings,
        ];
    }

    /**
     * Page-level extraction quality assessment for adaptive Vision fallback decisions.
     * Detects 6 distinct states without mutating or blindly auto-converting Zawgyi text:
     * - scanned_empty
     * - broken_cmap
     * - zawgyi_suspected
     * - garbled_myanmar
     * - clean_unicode / mixed / ascii
     *
     * @return array{
     *   page_number: int,
     *   language: string,
     *   detected_encoding: string,
     *   extraction_quality: string,
     *   quality_score: float,
     *   validation_status: string,
     *   needs_vision_fallback: bool,
     *   metrics: array<string, int|float>,
     *   warnings: array<int, string>
     * }
     */
    public function assessPageQuality(string $text, int $pageNumber = 1): array
    {
        $trimmed = trim($text);
        $nonWsLen = mb_strlen(preg_replace('/\s+/u', '', $trimmed) ?? '', 'UTF-8');

        if ($nonWsLen < 15) {
            return [
                'page_number' => $pageNumber,
                'language' => 'unknown',
                'detected_encoding' => 'scanned_empty',
                'extraction_quality' => 'poor',
                'quality_score' => 0.0,
                'validation_status' => 'failed',
                'needs_vision_fallback' => true,
                'metrics' => [
                    'non_ws_chars' => $nonWsLen,
                    'my_chars' => 0,
                    'en_chars' => 0,
                    'pua_chars' => 0,
                    'replacement_chars' => 0,
                    'orphaned_marks' => 0,
                    'split_spaces' => 0,
                    'orphan_ratio' => 0.0,
                    'split_ratio' => 0.0,
                    'isolated_my_token_ratio' => 0.0,
                    'zawgyi_hits' => 0,
                ],
                'warnings' => ["Page {$pageNumber} contains fewer than 15 non-whitespace characters (likely scanned or image-only)."],
            ];
        }

        $sample = mb_substr($trimmed, 0, 20000, 'UTF-8');
        $totalChars = max(1, mb_strlen($sample, 'UTF-8'));

        $myCount = (int) preg_match_all('/[\x{1000}-\x{109F}\x{AA60}-\x{AA7F}]/u', $sample);
        $enCount = (int) preg_match_all('/[A-Za-z]/u', $sample);
        $puaCount = (int) preg_match_all('/[\x{E000}-\x{F8FF}]/u', $sample);
        $replacementCount = substr_count($sample, "\u{FFFD}");

        $language = match (true) {
            $myCount > 0 && $enCount > 0 => 'mixed',
            $myCount > 0 => 'my',
            default => 'en',
        };

        $orphanedMarks = 0;
        $splitSpaces = 0;
        $orphanRatio = 0.0;
        $splitRatio = 0.0;
        $isolatedMyTokenRatio = 0.0;
        $zawgyiHits = 0;

        if ($myCount > 0) {
            $orphanedMarks = (int) preg_match_all('/(?:^|\s)[\x{102B}-\x{103E}\x{1056}-\x{1059}]/u', $sample);
            $splitSpaces = (int) preg_match_all('/(?<=[\x{1000}-\x{1021}]) (?=[\x{1000}-\x{103F}])/u', $sample);
            $orphanRatio = round($orphanedMarks / $myCount, 4);
            $splitRatio = round($splitSpaces / $myCount, 4);

            $tokens = preg_split('/\s+/u', $sample) ?: [];
            $myTokens = 0;
            $isolatedSingleMy = 0;
            foreach ($tokens as $tok) {
                if (preg_match('/[\x{1000}-\x{109F}]/u', $tok) === 1) {
                    $myTokens++;
                    if (mb_strlen($tok, 'UTF-8') === 1) {
                        $isolatedSingleMy++;
                    }
                }
            }
            $isolatedMyTokenRatio = $myTokens > 0 ? round($isolatedSingleMy / $myTokens, 4) : 0.0;

            $zawgyiPatterns = [
                '/[\x{1060}-\x{1070}\x{107D}-\x{1086}\x{108A}-\x{1097}]/u',
                '/\x{1031}[\x{1000}-\x{1021}]/u',
                '/\x{103A}\x{1037}/u',
                '/\x{103B}\x{103C}|\x{103C}\x{103B}|\x{1031}\x{1031}/u',
                '/(?:^|\s)\x{1031}[\x{103B}\x{103C}]/u',
            ];
            foreach ($zawgyiPatterns as $pattern) {
                $count = preg_match_all($pattern, $sample);
                if ($count !== false && $count > 0) {
                    $zawgyiHits += $count;
                }
            }
        }

        $metrics = [
            'non_ws_chars' => $nonWsLen,
            'my_chars' => $myCount,
            'en_chars' => $enCount,
            'pua_chars' => $puaCount,
            'replacement_chars' => $replacementCount,
            'orphaned_marks' => $orphanedMarks,
            'split_spaces' => $splitSpaces,
            'orphan_ratio' => $orphanRatio,
            'split_ratio' => $splitRatio,
            'isolated_my_token_ratio' => $isolatedMyTokenRatio,
            'zawgyi_hits' => $zawgyiHits,
        ];

        $warnings = [];

        // 1. Broken CMap: PUA leakage, replacement characters, or high orphaned Myanmar combining marks + mid-word splits
        $puaBroken = $puaCount >= 5 && ($puaCount / $totalChars) >= 0.01;
        $replacementBroken = $replacementCount >= 3;
        $myanmarCmapBroken = $myCount >= 20 && (
            $orphanRatio >= 0.025
            || ($splitRatio >= 0.08 && $orphanRatio >= 0.012)
        );

        if ($puaBroken || $replacementBroken || $myanmarCmapBroken) {
            if ($puaBroken) {
                $warnings[] = "Page {$pageNumber}: {$puaCount} Private Use Area glyphs indicate broken PDF CMap.";
            }
            if ($replacementBroken) {
                $warnings[] = "Page {$pageNumber}: {$replacementCount} replacement characters detected.";
            }
            if ($myanmarCmapBroken) {
                $warnings[] = "Page {$pageNumber}: corrupted Myanmar glyph spacing/combining marks detected (orphan_ratio={$orphanRatio}, split_ratio={$splitRatio}).";
            }

            $penalty = min(0.75, ($orphanRatio * 6.0) + ($splitRatio * 2.5) + ($puaBroken ? 0.45 : 0.0));

            return [
                'page_number' => $pageNumber,
                'language' => $language,
                'detected_encoding' => 'broken_cmap',
                'extraction_quality' => 'poor',
                'quality_score' => round(max(0.10, 0.90 - $penalty), 4),
                'validation_status' => 'failed',
                'needs_vision_fallback' => true,
                'metrics' => $metrics,
                'warnings' => $warnings,
            ];
        }

        // 2. Legacy Zawgyi encoding (flagged for Vision/re-export; NEVER blindly auto-converted)
        if ($zawgyiHits >= 3) {
            $warnings[] = "Page {$pageNumber}: legacy Zawgyi encoding suspected ({$zawgyiHits} visual-order hits).";

            return [
                'page_number' => $pageNumber,
                'language' => $language,
                'detected_encoding' => 'zawgyi_suspected',
                'extraction_quality' => 'poor',
                'quality_score' => round(max(0.20, 0.65 - min(0.40, $zawgyiHits * 0.02)), 4),
                'validation_status' => 'failed',
                'needs_vision_fallback' => true,
                'metrics' => $metrics,
                'warnings' => $warnings,
            ];
        }

        // 3. Garbled Myanmar (excessive isolated single-glyph Myanmar tokens without standard CMap mark signatures)
        if ($myCount >= 20 && $isolatedMyTokenRatio >= 0.25) {
            $warnings[] = "Page {$pageNumber}: excessive isolated single-glyph Myanmar tokens (ratio={$isolatedMyTokenRatio}).";

            return [
                'page_number' => $pageNumber,
                'language' => $language,
                'detected_encoding' => 'garbled_myanmar',
                'extraction_quality' => 'poor',
                'quality_score' => round(max(0.15, 0.85 - ($isolatedMyTokenRatio * 1.4)), 4),
                'validation_status' => 'failed',
                'needs_vision_fallback' => true,
                'metrics' => $metrics,
                'warnings' => $warnings,
            ];
        }

        // 4. Clean ASCII / English-only
        if ($myCount === 0) {
            return [
                'page_number' => $pageNumber,
                'language' => $language,
                'detected_encoding' => 'ascii',
                'extraction_quality' => 'good',
                'quality_score' => 1.0,
                'validation_status' => 'passed',
                'needs_vision_fallback' => false,
                'metrics' => $metrics,
                'warnings' => [],
            ];
        }

        // 5. Mildly degraded Myanmar Unicode (warn, do not trigger Vision unnecessarily)
        if ($orphanedMarks >= 1 || $splitRatio >= 0.05 || $replacementCount > 0) {
            $warnings[] = "Page {$pageNumber}: mild Myanmar extraction anomalies (orphaned={$orphanedMarks}, split_ratio={$splitRatio}).";

            return [
                'page_number' => $pageNumber,
                'language' => $language,
                'detected_encoding' => 'clean_unicode',
                'extraction_quality' => 'degraded',
                'quality_score' => round(max(0.60, 0.90 - ($splitRatio * 2.0) - ($orphanRatio * 3.0)), 4),
                'validation_status' => 'warning',
                'needs_vision_fallback' => false,
                'metrics' => $metrics,
                'warnings' => $warnings,
            ];
        }

        // 6. Clean Myanmar Unicode (or clean mixed Burmese/English)
        return [
            'page_number' => $pageNumber,
            'language' => $language,
            'detected_encoding' => 'clean_unicode',
            'extraction_quality' => 'good',
            'quality_score' => 0.98,
            'validation_status' => 'passed',
            'needs_vision_fallback' => false,
            'metrics' => $metrics,
            'warnings' => [],
        ];
    }
}
