<?php

namespace App\DocumentIntelligence\Contracts;

interface EmbeddingProviderInterface
{
    public function name(): string;

    public function model(): string;

    /**
     * Generate an embedding vector (float[]) for the given text.
     *
     * @return array<int, float>
     */
    public function embed(string $text): array;
}
