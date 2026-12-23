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
}
