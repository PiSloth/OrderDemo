<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\DTOs\DocumentChunkDTO;
use App\DocumentIntelligence\DTOs\ExtractedDocument;

class ChunkingService
{
    /**
     * Split extracted pages/sections into overlapping chunks while preserving page & section traceability.
     *
     * @return array<int, DocumentChunkDTO>
     */
    public function chunk(ExtractedDocument $document): array
    {
        $targetTokens = max(100, (int) config('document_intelligence.chunking.target_tokens', 450));
        $overlapTokens = max(0, min((int) config('document_intelligence.chunking.overlap_tokens', 60), (int) ($targetTokens / 2)));
        $targetChars = (int) round($targetTokens * 3.5);
        $overlapChars = (int) round($overlapTokens * 3.5);

        $chunks = [];
        $chunkIndex = 0;

        foreach ($document->pages as $page) {
            $text = trim($page->text);
            if ($text === '') {
                continue;
            }

            $paragraphs = preg_split('/\n{2,}/', $text) ?: [$text];
            $buffer = '';

            foreach ($paragraphs as $para) {
                $para = trim($para);
                if ($para === '') {
                    continue;
                }

                // If a single paragraph is larger than targetChars, split cleanly by sentences/length.
                if (mb_strlen($para) > $targetChars) {
                    if ($buffer !== '') {
                        $chunks[] = $this->makeChunk($chunkIndex++, $page->pageNumber, $page->sectionTitle, $buffer);
                        $buffer = $this->tailOverlap($buffer, $overlapChars);
                    }

                    $offset = 0;
                    $len = mb_strlen($para);
                    while ($offset < $len) {
                        $slice = trim(mb_substr($para, $offset, $targetChars));
                        if ($slice !== '') {
                            $chunks[] = $this->makeChunk($chunkIndex++, $page->pageNumber, $page->sectionTitle, $slice);
                        }
                        $step = max(100, $targetChars - $overlapChars);
                        $offset += $step;
                    }
                    $buffer = '';
                    continue;
                }

                $candidate = $buffer === '' ? $para : ($buffer . "\n\n" . $para);
                if (mb_strlen($candidate) > $targetChars && $buffer !== '') {
                    $chunks[] = $this->makeChunk($chunkIndex++, $page->pageNumber, $page->sectionTitle, $buffer);
                    $overlap = $this->tailOverlap($buffer, $overlapChars);
                    $buffer = $overlap !== '' ? ($overlap . "\n\n" . $para) : $para;
                } else {
                    $buffer = $candidate;
                }
            }

            if (trim($buffer) !== '') {
                $chunks[] = $this->makeChunk($chunkIndex++, $page->pageNumber, $page->sectionTitle, trim($buffer));
            }
        }

        return $chunks;
    }

    protected function makeChunk(int $index, ?int $pageNumber, ?string $sectionTitle, string $content): DocumentChunkDTO
    {
        $trimmed = trim($this->sanitizeUtf8($content));
        $cleanTitle = $sectionTitle !== null ? trim($this->sanitizeUtf8($sectionTitle)) : null;

        return new DocumentChunkDTO(
            chunkIndex: $index,
            pageNumber: $pageNumber,
            sectionTitle: ($cleanTitle !== null && $cleanTitle !== '') ? mb_substr($cleanTitle, 0, 255) : null,
            content: $trimmed,
            tokenEstimate: max(1, (int) ceil(mb_strlen($trimmed) / 3.5)),
            contentHash: hash('sha256', $trimmed),
        );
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

    protected function tailOverlap(string $text, int $overlapChars): string
    {
        if ($overlapChars <= 0 || mb_strlen($text) <= $overlapChars) {
            return '';
        }

        return trim(mb_substr($text, -$overlapChars));
    }
}
