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
     * @return array<string, mixed>
     */
    public function lastBatchStats(): array
    {
        if (method_exists($this->provider, 'lastBatchStats')) {
            return $this->provider->lastBatchStats();
        }

        return [
            'batches_sent' => 0,
            'retried_batches' => 0,
            'failed_batches' => 0,
            'dimensions' => 0,
        ];
    }

    /**
     * @return array<int, float>
     */
    public function embed(string $text): array
    {
        return $this->provider->embed($text);
    }

    /**
     * Embed multiple texts using provider batching when supported.
     *
     * @param  array<int, string>  $texts
     * @return array<int, array<int, float>>
     */
    public function embedMany(array $texts): array
    {
        if ($texts === []) {
            return [];
        }

        if (method_exists($this->provider, 'embedBatch')) {
            return $this->provider->embedBatch($texts);
        }

        $vectors = [];
        foreach ($texts as $key => $text) {
            $vectors[$key] = $this->provider->embed((string) $text);
        }

        return $vectors;
    }

    /**
     * Embed a single batch with zero blocking sleep() retries (used by background queue batch jobs).
     *
     * @param  array<int|string, string>  $texts
     * @return array<int|string, array<int, float>>
     */
    public function embedBatchSingleAttempt(array $texts): array
    {
        if ($texts === []) {
            return [];
        }

        if (method_exists($this->provider, 'embedBatchSingleAttempt')) {
            return $this->provider->embedBatchSingleAttempt($texts);
        }

        return $this->embedMany($texts);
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
