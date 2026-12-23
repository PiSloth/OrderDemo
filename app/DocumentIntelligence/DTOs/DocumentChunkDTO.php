<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class DocumentChunkDTO
{
    /**
     * @param  array<int, string>  $sectionPath
     * @param  array<string, mixed>  $metadata
     */
    public function __construct(
        public int $chunkIndex,
        public ?int $pageNumber,
        public ?string $sectionTitle,
        public string $content,
        public int $tokenEstimate,
        public string $contentHash,
        public ?int $pageEnd = null,
        public array $sectionPath = [],
        public array $metadata = [],
    ) {}
}
