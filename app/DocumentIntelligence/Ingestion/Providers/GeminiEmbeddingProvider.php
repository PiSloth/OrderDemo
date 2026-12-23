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

    /**
     * @var array<string, mixed>
     */
    protected array $lastBatchStats = [
        'batches_sent' => 0,
        'retried_batches' => 0,
        'failed_batches' => 0,
        'dimensions' => 0,
    ];

    public function name(): string
    {
        return 'gemini';
    }

    public function model(): string
    {
        return (string) config('document_intelligence.embeddings.gemini_model', 'gemini-embedding-001');
    }

    /**
     * @return array<string, mixed>
     */
    public function lastBatchStats(): array
    {
        return $this->lastBatchStats;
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

        $vector = array_map(static fn ($v): float => (float) $v, $values);
        $this->lastBatchStats = [
            'batches_sent' => 1,
            'retried_batches' => 0,
            'failed_batches' => 0,
            'dimensions' => count($vector),
        ];

        return $vector;
    }

    /**
     * Embed multiple texts in batches via Gemini :batchEmbedContents honoring configurable batch & token limits.
     *
     * @param  array<int|string, string>  $texts
     * @return array<int|string, array<int, float>>
     */
    public function embedBatch(array $texts): array
    {
        $this->lastBatchStats = [
            'batches_sent' => 0,
            'retried_batches' => 0,
            'failed_batches' => 0,
            'dimensions' => 0,
        ];

        if ($texts === []) {
            return [];
        }

        if (count($texts) === 1) {
            $firstKey = array_key_first($texts);

            return [$firstKey => $this->embed((string) $texts[$firstKey])];
        }

        $model = $this->model();
        $url = $this->baseUrl() . '/models/' . rawurlencode($model) . ':batchEmbedContents';
        $maxBatchSize = max(1, min(self::MAX_BATCH_SIZE, (int) config('document_intelligence.embeddings.batch_size', self::MAX_BATCH_SIZE)));
        $maxBatchTokens = max(500, (int) config('document_intelligence.embeddings.max_batch_tokens', 24000));

        $subBatches = $this->splitIntoTokenAwareBatches($texts, $maxBatchSize, $maxBatchTokens);
        $results = [];
        $expectedDimensions = null;

        foreach ($subBatches as $batch) {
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

            $this->lastBatchStats['batches_sent']++;
            $response = $this->postWithRetry($url, ['requests' => $requests]);
            $embeddings = data_get($response->json(), 'embeddings');

            if (! is_array($embeddings) || count($embeddings) !== count($keys)) {
                $this->lastBatchStats['failed_batches']++;
                throw new RuntimeException('Gemini batch embedding response count did not match request count.');
            }

            foreach ($keys as $idx => $originalKey) {
                $values = $embeddings[$idx]['values'] ?? null;
                if (! is_array($values) || $values === []) {
                    $this->lastBatchStats['failed_batches']++;
                    throw new RuntimeException('Gemini batch embedding item did not contain a vector.');
                }

                $vector = array_map(static fn ($v): float => (float) $v, $values);
                $dims = count($vector);

                if ($expectedDimensions === null) {
                    $expectedDimensions = $dims;
                } elseif ($dims !== $expectedDimensions) {
                    $this->lastBatchStats['failed_batches']++;
                    throw new RuntimeException("Gemini embedding dimension mismatch: expected {$expectedDimensions}, got {$dims}.");
                }

                $results[$originalKey] = $vector;
            }
        }

        $this->lastBatchStats['dimensions'] = (int) ($expectedDimensions ?? 0);

        return $results;
    }

    /**
     * @param  array<int|string, string>  $texts
     * @return array<int, array<int|string, string>>
     */
    protected function splitIntoTokenAwareBatches(array $texts, int $maxBatchSize, int $maxBatchTokens): array
    {
        $batches = [];
        $current = [];
        $currentTokens = 0;

        foreach ($texts as $key => $text) {
            $str = (string) $text;
            $estimated = max(1, (int) ceil(mb_strlen($str, 'UTF-8') / 2.5)) + 10;

            if ($current !== [] && (count($current) >= $maxBatchSize || ($currentTokens + $estimated) > $maxBatchTokens)) {
                $batches[] = $current;
                $current = [];
                $currentTokens = 0;
            }

            $current[$key] = $str;
            $currentTokens += $estimated;
        }

        if ($current !== []) {
            $batches[] = $current;
        }

        return $batches;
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
        $maxRetries = max(0, (int) config('document_intelligence.embeddings.retry_times', self::MAX_RETRIES));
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

            if (! $retryable || $attempt >= $maxRetries) {
                $this->lastBatchStats['failed_batches']++;
                $detail = data_get($response->json(), 'error.message');
                $suffix = is_string($detail) && $detail !== '' ? ' (' . mb_substr($detail, 0, 180) . ')' : '';
                throw new RuntimeException("Gemini embedding request failed with status {$status}.{$suffix}");
            }

            $this->lastBatchStats['retried_batches']++;
            $retryAfter = (int) $response->header('Retry-After');
            $delay = $retryAfter > 0
                ? min($retryAfter, 30)
                : ($backoffSeconds[$attempt] ?? 20);

            sleep($delay);
            $attempt++;
        }
    }
}
