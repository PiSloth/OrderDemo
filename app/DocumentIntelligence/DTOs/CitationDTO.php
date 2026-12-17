<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class CitationDTO
{
    public function __construct(
        public int $sourceIndex,
        public int $chunkId,
        public string $documentUuid,
        public string $documentTitle,
        public int $versionNumber,
        public ?int $pageNumber,
        public ?string $sectionTitle,
        public string $excerpt,
        public float $relevanceScore,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'source_index' => $this->sourceIndex,
            'chunk_id' => $this->chunkId,
            'document_uuid' => $this->documentUuid,
            'document_title' => $this->documentTitle,
            'version' => $this->versionNumber,
            'page_number' => $this->pageNumber,
            'section_title' => $this->sectionTitle,
            'excerpt' => $this->excerpt,
            'relevance_score' => round($this->relevanceScore, 3),
        ];
    }
}
