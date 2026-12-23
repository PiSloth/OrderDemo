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
    ) {}
}
