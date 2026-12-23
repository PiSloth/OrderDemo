<?php

namespace App\DocumentIntelligence\RAG\DTOs;

use App\DocumentIntelligence\DTOs\CitationDTO;

final readonly class RagValidationResultDTO
{
    /**
     * @param  array<int, CitationDTO>  $citations
     * @param  array<int, int>  $strippedInvalidCitations
     * @param  array<int, string>  $issues
     */
    public function __construct(
        public bool $passed,
        public string $answer,
        public bool $insufficientEvidence,
        public array $citations,
        public bool $languageCompliant,
        public bool $abstentionDetected,
        public array $strippedInvalidCitations = [],
        public array $issues = [],
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toTelemetryArray(): array
    {
        return [
            'passed' => $this->passed,
            'insufficient_evidence' => $this->insufficientEvidence,
            'language_compliant' => $this->languageCompliant,
            'abstention_detected' => $this->abstentionDetected,
            'citation_count' => count($this->citations),
            'stripped_invalid_citations' => $this->strippedInvalidCitations,
            'issues' => $this->issues,
        ];
    }
}
