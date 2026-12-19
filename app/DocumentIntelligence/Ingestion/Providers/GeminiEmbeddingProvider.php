<?php

namespace App\DocumentIntelligence\Ingestion\Providers;

use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class GeminiEmbeddingProvider implements EmbeddingProviderInterface
{
    protected const MAX_BATCH_SIZE = 50;

    protected const MAX_RETRIES = 4;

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
        $model = $this->model();
        $url = $this->baseUrl() . '/models/' . rawurlencode($model) . ':embedContent';

        $response = $this->postWithRetry($url, [
            'model' => "models/{$model}",
            'content' => [
                'parts' => [['text' => $text]],
            ],
        ]);

        $values = data_get($response->json(), 'embedding.values');
        if (! is_array($values) || $values === []) {
            throw new RuntimeException('Gemini embedding response did not contain a vector.');
        }

        return array_map(static fn ($v): float => (float) $v, $values);
    }

    /**
     * Embed multiple texts in batches via Gemini :batchEmbedContents to drastically reduce RPM usage.
     *
     * @param  array<int, string>  $texts
     * @return array<int, array<int, float>>
     */
    public function embedBatch(array $texts): array
    {
        if ($texts === []) {
            return [];
        }

        if (count($texts) === 1) {
            $firstKey = array_key_first($texts);

            return [$firstKey => $this->embed((string) $texts[$firstKey])];
        }

        $model = $this->model();
        $url = $this->baseUrl() . '/models/' . rawurlencode($model) . ':batchEmbedContents';
        $results = [];

        foreach (array_chunk($texts, self::MAX_BATCH_SIZE, true) as $batch) {
            $keys = array_keys($batch);
            $requests = [];
            foreach ($batch as $text) {
                $requests[] = [
                    'model' => "models/{$model}",
                    'content' => [
                        'parts' => [['text' => (string) $text]],
                    ],
                ];
            }

            $response = $this->postWithRetry($url, ['requests' => $requests]);
            $embeddings = data_get($response->json(), 'embeddings');

            if (! is_array($embeddings) || count($embeddings) !== count($keys)) {
                throw new RuntimeException('Gemini batch embedding response count did not match request count.');
            }

            foreach ($keys as $idx => $originalKey) {
                $values = $embeddings[$idx]['values'] ?? null;
                if (! is_array($values) || $values === []) {
                    throw new RuntimeException('Gemini batch embedding item did not contain a vector.');
                }
                $results[$originalKey] = array_map(static fn ($v): float => (float) $v, $values);
            }
        }

        return $results;
    }

    protected function baseUrl(): string
    {
        return rtrim((string) config('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta'), '/');
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    protected function postWithRetry(string $url, array $payload): Response
    {
        $apiKey = (string) config('ai.providers.gemini.api_key', '');
        if ($apiKey === '') {
            throw new RuntimeException('Gemini API key is not configured for embeddings.');
        }

        $timeout = (int) config('document_intelligence.embeddings.timeout', 30);
        $backoffSeconds = [2, 5, 10, 20];
        $attempt = 0;

        while (true) {
            $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
                ->acceptJson()
                ->asJson()
                ->timeout($timeout)
                ->post($url, $payload);

            if ($response->successful()) {
                return $response;
            }

            $status = $response->status();
            $retryable = in_array($status, [429, 503, 504], true);

            if (! $retryable || $attempt >= self::MAX_RETRIES) {
                $detail = data_get($response->json(), 'error.message');
                $suffix = is_string($detail) && $detail !== '' ? ' (' . mb_substr($detail, 0, 180) . ')' : '';
                throw new RuntimeException("Gemini embedding request failed with status {$status}.{$suffix}");
            }

            $retryAfter = (int) $response->header('Retry-After');
            $delay = $retryAfter > 0
                ? min($retryAfter, 30)
                : ($backoffSeconds[$attempt] ?? 20);

            sleep($delay);
            $attempt++;
        }
    }
}
