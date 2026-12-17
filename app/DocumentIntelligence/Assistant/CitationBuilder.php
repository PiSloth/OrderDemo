<?php

namespace App\DocumentIntelligence\Assistant;

use App\DocumentIntelligence\DTOs\CitationDTO;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use Illuminate\Support\Str;

class CitationBuilder
{
    /**
     * Validate cited source indices referenced in the AI answer against the actual retrieved chunks.
     * Any hallucinated index not present in $retrievedChunks is strictly discarded.
     *
     * @param  array<int, RetrievedChunkDTO>  $retrievedChunks
     * @return array<int, CitationDTO>
     */
    public function buildValidatedCitations(string $answerText, array $retrievedChunks): array
    {
        if ($retrievedChunks === []) {
            return [];
        }

        $byIndex = [];
        foreach ($retrievedChunks as $item) {
            $byIndex[$item->sourceIndex] = $item;
        }

        $citedIndices = [];
        if (preg_match_all('/\[SOURCE\s+(\d+)\]/i', $answerText, $matches)) {
            foreach ($matches[1] as $rawIdx) {
                $idx = (int) $rawIdx;
                if (isset($byIndex[$idx])) {
                    $citedIndices[$idx] = true;
                }
            }
        }

        // If the model grounded its answer in the retrieved sources without explicit [SOURCE N] tags,
        // include the top retrieved verified chunks so the user can always inspect the exact sources.
        $selectedItems = $citedIndices !== []
            ? array_values(array_intersect_key($byIndex, $citedIndices))
            : array_slice($retrievedChunks, 0, min(3, count($retrievedChunks)));

        return array_map(static fn (RetrievedChunkDTO $item): CitationDTO => new CitationDTO(
            sourceIndex: $item->sourceIndex,
            chunkId: (int) $item->chunk->id,
            documentUuid: (string) $item->document->uuid,
            documentTitle: (string) $item->document->title,
            versionNumber: (int) $item->revision->version,
            pageNumber: $item->chunk->page_number,
            sectionTitle: $item->chunk->section_title,
            excerpt: Str::limit(preg_replace('/\s+/u', ' ', trim($item->chunk->content)) ?? '', 220, '...'),
            relevanceScore: $item->score,
        ), $selectedItems);
    }
}
