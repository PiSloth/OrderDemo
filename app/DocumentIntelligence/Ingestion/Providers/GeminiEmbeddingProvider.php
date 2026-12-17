<?php

namespace App\DocumentIntelligence\Ingestion\Providers;

use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class GeminiEmbeddingProvider implements EmbeddingProviderInterface
{
    public function name(): string
    {
        return 'gemini';
    }

    public function model(): string
    {
        return (string) config('document_intelligence.embeddings.gemini_model', 'gemini-embedding-001');
    }

    public function embed(string $text): array
    {
        $apiKey = (string) config('ai.providers.gemini.api_key', '');
        if ($apiKey === '') {
            throw new RuntimeException('Gemini API key is not configured for embeddings.');
        }

        $base = rtrim((string) config('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta'), '/');
        $model = $this->model();
        $url = "{$base}/models/" . rawurlencode($model) . ':embedContent';

        $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
            ->acceptJson()
            ->asJson()
            ->timeout((int) config('document_intelligence.embeddings.timeout', 30))
            ->post($url, [
                'model' => "models/{$model}",
                'content' => [
                    'parts' => [['text' => $text]],
                ],
            ]);

        if ($response->failed()) {
            throw new RuntimeException('Gemini embedding request failed with status ' . $response->status() . '.');
        }

        $values = data_get($response->json(), 'embedding.values');
        if (! is_array($values) || $values === []) {
            throw new RuntimeException('Gemini embedding response did not contain a vector.');
        }

        return array_map(static fn ($v): float => (float) $v, $values);
    }
}
