<?php

namespace App\DocumentIntelligence\Ingestion\Providers;

use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class OpenAIEmbeddingProvider implements EmbeddingProviderInterface
{
    public function name(): string
    {
        return 'openai';
    }

    public function model(): string
    {
        return (string) config('document_intelligence.embeddings.openai_model', 'text-embedding-3-small');
    }

    public function embed(string $text): array
    {
        $apiKey = (string) config('ai.providers.openai.api_key', '');
        if ($apiKey === '') {
            throw new RuntimeException('OpenAI API key is not configured for embeddings.');
        }

        $base = rtrim((string) config('ai.providers.openai.base_url', 'https://api.openai.com/v1'), '/');

        $response = Http::withToken($apiKey)
            ->acceptJson()
            ->asJson()
            ->timeout((int) config('document_intelligence.embeddings.timeout', 30))
            ->post("{$base}/embeddings", [
                'model' => $this->model(),
                'input' => $text,
            ]);

        if ($response->failed()) {
            throw new RuntimeException('OpenAI embedding request failed with status ' . $response->status() . '.');
        }

        $values = data_get($response->json(), 'data.0.embedding');
        if (! is_array($values) || $values === []) {
            throw new RuntimeException('OpenAI embedding response did not contain a vector.');
        }

        return array_map(static fn ($v): float => (float) $v, $values);
    }
}
