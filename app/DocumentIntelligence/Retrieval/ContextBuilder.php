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

        foreach ($retrievedChunks as $item) {
            $chunkTokens = max(1, (int) $item->chunk->token_estimate) + 25;
            if ($usedTokens + $chunkTokens > $maxTokens && $used !== []) {
                break;
            }

            $metaParts = [
                "Document: {$item->document->title}",
                "Version: v{$item->revision->version}",
            ];
            if ($item->chunk->page_number !== null) {
                $metaParts[] = "Page: {$item->chunk->page_number}";
            }
            if ($item->chunk->section_title !== null && trim($item->chunk->section_title) !== '') {
                $metaParts[] = "Section: {$item->chunk->section_title}";
            }

            $blocks[] = "[SOURCE {$item->sourceIndex}] (" . implode(' | ', $metaParts) . ")\n" . trim($item->chunk->content);
            $usedTokens += $chunkTokens;
            $used[] = $item;
        }

        return [
            'context' => implode("\n\n---\n\n", $blocks),
            'used_chunks' => $used,
        ];
    }
}
