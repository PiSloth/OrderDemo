<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class ExtractedPage
{
    public function __construct(
        public ?int $pageNumber,
        public ?string $sectionTitle,
        public string $text,
    ) {}
}
