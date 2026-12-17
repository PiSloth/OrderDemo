<?php

namespace App\DocumentIntelligence\DTOs;

final readonly class ExtractedDocument
{
    /**
     * @param  array<int, ExtractedPage>  $pages
     * @param  array<string, mixed>  $metadata
     */
    public function __construct(
        public array $pages,
        public ?int $pageCount = null,
        public array $metadata = [],
    ) {}

    public function fullText(): string
    {
        return trim(implode("\n\n", array_map(
            static fn (ExtractedPage $p): string => $p->text,
            $this->pages
        )));
    }
}
