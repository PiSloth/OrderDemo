<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;

class EmbeddingService
{
    public function __construct(
        protected EmbeddingProviderInterface $provider,
    ) {}

    public function providerName(): string
    {
        return $this->provider->name();
    }

    public function modelName(): string
    {
        return $this->provider->model();
    }

    /**
     * @return array<int, float>
     */
    public function embed(string $text): array
    {
        return $this->provider->embed($text);
    }

    /**
     * Compute cosine similarity between two equal-length float vectors.
     *
     * @param  array<int, float>  $a
     * @param  array<int, float>  $b
     */
    public function cosineSimilarity(array $a, array $b): float
    {
        $count = min(count($a), count($b));
        if ($count === 0) {
            return 0.0;
        }

        $dot = 0.0;
        $normA = 0.0;
        $normB = 0.0;

        for ($i = 0; $i < $count; $i++) {
            $va = (float) $a[$i];
            $vb = (float) $b[$i];
            $dot += $va * $vb;
            $normA += $va * $va;
            $normB += $vb * $vb;
        }

        if ($normA <= 0.0 || $normB <= 0.0) {
            return 0.0;
        }

        return $dot / (sqrt($normA) * sqrt($normB));
    }
}
