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
        public float $semanticScore = 0.0,
        public float $keywordScore = 0.0,
        public float $titleScore = 0.0,
        public ?float $rerankScore = null,
        public ?bool $directlyAddressesSubject = null,
        public ?bool $directlyAddressesAction = null,
        public ?string $rejectReason = null,
        public bool $matchedOnlyContactInfo = false,
    ) {}

    public function withSourceIndex(int $sourceIndex): self
    {
        return new self(
            sourceIndex: $sourceIndex,
            chunk: $this->chunk,
            document: $this->document,
            revision: $this->revision,
            score: $this->score,
            matchType: $this->matchType,
            semanticScore: $this->semanticScore,
            keywordScore: $this->keywordScore,
            titleScore: $this->titleScore,
            rerankScore: $this->rerankScore,
            directlyAddressesSubject: $this->directlyAddressesSubject,
            directlyAddressesAction: $this->directlyAddressesAction,
            rejectReason: $this->rejectReason,
            matchedOnlyContactInfo: $this->matchedOnlyContactInfo,
        );
    }

    public function withRerankAssessment(
        float $rerankScore,
        ?bool $directlyAddressesSubject = null,
        ?bool $directlyAddressesAction = null,
        ?string $rejectReason = null,
    ): self {
        return new self(
            sourceIndex: $this->sourceIndex,
            chunk: $this->chunk,
            document: $this->document,
            revision: $this->revision,
            score: $this->score,
            matchType: $this->matchType,
            semanticScore: $this->semanticScore,
            keywordScore: $this->keywordScore,
            titleScore: $this->titleScore,
            rerankScore: $rerankScore,
            directlyAddressesSubject: $directlyAddressesSubject,
            directlyAddressesAction: $directlyAddressesAction,
            rejectReason: $rejectReason,
            matchedOnlyContactInfo: $this->matchedOnlyContactInfo,
        );
    }

    public function effectiveScore(): float
    {
        return $this->rerankScore ?? $this->score;
    }
}
