<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class DocumentChunkDTO
{
    public function __construct(
        public int $chunkIndex,
        public ?int $pageNumber,
        public ?string $sectionTitle,
        public string $content,
        public int $tokenEstimate,
        public string $contentHash,
    ) {}
}
