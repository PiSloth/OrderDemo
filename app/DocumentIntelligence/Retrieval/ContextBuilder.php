<?php

namespace App\DocumentIntelligence\Retrieval;

use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;

class ContextBuilder
{
    /**
     * Build a compact, source-numbered context block within max_context_tokens.
     *
     * @param  array<int, RetrievedChunkDTO>  $retrievedChunks
     * @return array{context: string, used_chunks: array<int, RetrievedChunkDTO>}
     */
    public function build(array $retrievedChunks): array
    {
        $maxTokens = max(500, (int) config('document_intelligence.retrieval.max_context_tokens', 3500));
        $usedTokens = 0;
        $blocks = [];
        $used = [];
        $seqIndex = 1;

        foreach ($retrievedChunks as $item) {
            $chunkTokens = max(1, (int) $item->chunk->token_estimate) + 25;
            if ($usedTokens + $chunkTokens > $maxTokens && $used !== []) {
                break;
            }

            $normalizedItem = $item->sourceIndex === $seqIndex
                ? $item
                : $item->withSourceIndex($seqIndex);

            $metaParts = [
                "Document: {$normalizedItem->document->title}",
                "Version: v{$normalizedItem->revision->version}",
            ];
            if ($normalizedItem->chunk->page_number !== null) {
                $metaParts[] = "Page: {$normalizedItem->chunk->page_number}";
            }
            if ($normalizedItem->chunk->section_title !== null && trim($normalizedItem->chunk->section_title) !== '') {
                $metaParts[] = "Section: {$normalizedItem->chunk->section_title}";
            }

            $blocks[] = "[SOURCE {$normalizedItem->sourceIndex}] (" . implode(' | ', $metaParts) . ")\n" . trim($normalizedItem->chunk->content);
            $usedTokens += $chunkTokens;
            $used[] = $normalizedItem;
            $seqIndex++;
        }

        return [
            'context' => implode("\n\n---\n\n", $blocks),
            'used_chunks' => $used,
        ];
    }
}
