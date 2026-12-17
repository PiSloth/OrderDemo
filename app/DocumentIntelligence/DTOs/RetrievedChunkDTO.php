<?php

namespace App\DocumentIntelligence\DTOs;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;

final readonly class RetrievedChunkDTO
{
    public function __construct(
        public int $sourceIndex,
        public CompanyDocumentChunk $chunk,
        public CompanyDocument $document,
        public CompanyDocumentRevision $revision,
        public float $score,
        public string $matchType, // 'hybrid' | 'semantic' | 'keyword'
    ) {}
}
