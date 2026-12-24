<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class ExtractedPage
{
    /**
     * @param  array<int, string>  $sectionPath
     */
    public function __construct(
        public ?int $pageNumber,
        public ?string $sectionTitle,
        public string $text,
        public array $sectionPath = [],
        public string $extractionMethod = 'text',
        public string $detectedEncoding = 'unicode',
        public string $language = 'en',
        public string $extractionQuality = 'good',
        public string $validationStatus = 'passed',
        public float $qualityScore = 1.0,
    ) {}
}
