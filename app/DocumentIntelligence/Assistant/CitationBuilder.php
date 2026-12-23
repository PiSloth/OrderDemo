<?php

namespace App\DocumentIntelligence\Assistant;

use App\DocumentIntelligence\DTOs\CitationDTO;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use Illuminate\Support\Str;

class CitationBuilder
{
    /**
     * Validate cited source indices referenced in the AI answer against the actual retrieved chunks.
     * Supports single `[SOURCE 1]` and grouped `[SOURCE 2, 3, 5]` / `[SOURCE 1, SOURCE 2]` tags.
     * Any hallucinated index not present in $retrievedChunks is strictly discarded.
     *
     * @param  array<int, RetrievedChunkDTO>  $retrievedChunks
     * @return array<int, CitationDTO>
     */
    public function buildValidatedCitations(
        string $answerText,
        array $retrievedChunks,
        bool $allowFallbackWhenUncited = false
    ): array {
        if ($retrievedChunks === []) {
            return [];
        }

        $byIndex = [];
        foreach ($retrievedChunks as $item) {
            $byIndex[$item->sourceIndex] = $item;
        }

        $referencedIndices = $this->extractReferencedIndices($answerText);
        $citedIndices = [];
        foreach ($referencedIndices as $idx) {
            if (isset($byIndex[$idx])) {
                $citedIndices[$idx] = true;
            }
        }

        if ($citedIndices !== []) {
            $selectedItems = array_values(array_intersect_key($byIndex, $citedIndices));
        } elseif ($allowFallbackWhenUncited) {
            $selectedItems = array_slice($retrievedChunks, 0, min(3, count($retrievedChunks)));
        } else {
            return [];
        }

        return array_map(static function (RetrievedChunkDTO $item): CitationDTO {
            $meta = is_array($item->chunk->metadata) ? $item->chunk->metadata : [];
            $pageStart = $meta['page_start'] ?? $item->chunk->page_number;
            $pageEnd = $meta['page_end'] ?? $pageStart;
            $sectionPath = is_array($meta['section_path'] ?? null)
                ? array_values(array_filter($meta['section_path'], static fn ($s) => is_string($s) && trim($s) !== ''))
                : [];

            return new CitationDTO(
                sourceIndex: $item->sourceIndex,
                chunkId: (int) $item->chunk->id,
                documentUuid: (string) $item->document->uuid,
                documentTitle: (string) $item->document->title,
                versionNumber: (int) $item->revision->version,
                pageNumber: $pageStart !== null ? (int) $pageStart : null,
                sectionTitle: $item->chunk->section_title,
                excerpt: Str::limit(preg_replace('/\s+/u', ' ', trim((string) $item->chunk->content)) ?? '', 220, '...'),
                relevanceScore: $item->effectiveScore(),
                pageEnd: $pageEnd !== null ? (int) $pageEnd : null,
                sectionPath: $sectionPath,
            );
        }, $selectedItems);
    }

    /**
     * Return any cited [SOURCE N] indices that do not exist in $retrievedChunks.
     *
     * @param  array<int, RetrievedChunkDTO>  $retrievedChunks
     * @return array<int, int>
     */
    public function findInvalidIndices(string $answerText, array $retrievedChunks): array
    {
        $valid = [];
        foreach ($retrievedChunks as $item) {
            $valid[$item->sourceIndex] = true;
        }

        $invalid = [];
        foreach ($this->extractReferencedIndices($answerText) as $idx) {
            if (! isset($valid[$idx])) {
                $invalid[$idx] = $idx;
            }
        }

        return array_values($invalid);
    }

    /**
     * Remove hallucinated [SOURCE N] references from the answer text while preserving valid markers.
     *
     * @param  array<int, RetrievedChunkDTO>  $retrievedChunks
     */
    public function stripInvalidSourceMarkers(string $answerText, array $retrievedChunks): string
    {
        $valid = [];
        foreach ($retrievedChunks as $item) {
            $valid[$item->sourceIndex] = true;
        }

        $sanitized = preg_replace_callback(
            '/\[SOURCE\s*\d+(?:\s*,\s*(?:SOURCE\s*)?\d+)*\]/iu',
            static function (array $matches) use ($valid): string {
                preg_match_all('/\d+/', $matches[0], $nums);
                $kept = [];
                foreach ($nums[0] ?? [] as $raw) {
                    $idx = (int) $raw;
                    if (isset($valid[$idx])) {
                        $kept[$idx] = $idx;
                    }
                }

                if ($kept === []) {
                    return '';
                }

                if (count($kept) === 1) {
                    $single = reset($kept);

                    return "[SOURCE {$single}]";
                }

                return '[SOURCE ' . implode(', ', array_values($kept)) . ']';
            },
            $answerText
        ) ?? $answerText;

        // Clean up double spaces left behind before punctuation
        $sanitized = preg_replace('/[ \t]{2,}/', ' ', $sanitized) ?? $sanitized;
        $sanitized = preg_replace('/\s+([.,;!?])/', '$1', $sanitized) ?? $sanitized;

        return trim($sanitized);
    }

    /**
     * Extract all numeric source indices referenced in `[SOURCE 1]` or `[SOURCE 2, 3, 5]` tags.
     *
     * @return array<int, int>
     */
    public function extractReferencedIndices(string $answerText): array
    {
        if (! preg_match_all('/\[SOURCE\s*\d+(?:\s*,\s*(?:SOURCE\s*)?\d+)*\]/iu', $answerText, $groupMatches)) {
            return [];
        }

        $indices = [];
        foreach ($groupMatches[0] as $tag) {
            if (preg_match_all('/\d+/', $tag, $nums)) {
                foreach ($nums[0] as $raw) {
                    $idx = (int) $raw;
                    $indices[$idx] = $idx;
                }
            }
        }

        return array_values($indices);
    }
}
