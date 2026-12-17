<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class SummaryResultDTO
{
    public function __construct(
        public string $documentUuid,
        public string $documentTitle,
        public int $versionNumber,
        public string $mode,
        public string $summary,
        public ?int $inputTokens,
        public ?int $outputTokens,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'document_uuid' => $this->documentUuid,
            'document_title' => $this->documentTitle,
            'version' => $this->versionNumber,
            'mode' => $this->mode,
            'summary' => $this->summary,
            'input_tokens' => $this->inputTokens,
            'output_tokens' => $this->outputTokens,
        ];
    }
}
