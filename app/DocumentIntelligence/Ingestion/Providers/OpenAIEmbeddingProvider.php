<?php

namespace App\DocumentIntelligence\Ingestion\Providers;

use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class OpenAIEmbeddingProvider implements EmbeddingProviderInterface
{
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
        return 'openai';
    }

    public function model(): string
    {
        return (string) config('document_intelligence.embeddings.openai_model', 'text-embedding-3-small');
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
        $batch = $this->embedBatch([0 => $text]);

        return $batch[0];
    }

    /**
     * Embed multiple texts using token-aware batching, per-batch retry backoff,
     * response-index mapping, and strict count + uniform dimension validation.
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

        $apiKey = (string) config('ai.providers.openai.api_key', '');
        if ($apiKey === '') {
            throw new RuntimeException('OpenAI API key is not configured for embeddings.');
        }

        $base = rtrim((string) config('ai.providers.openai.base_url', 'https://api.openai.com/v1'), '/');
        $url = "{$base}/embeddings";
        $maxBatchSize = max(1, min(100, (int) config('document_intelligence.embeddings.batch_size', 50)));
        $maxBatchTokens = max(500, (int) config('document_intelligence.embeddings.max_batch_tokens', 24000));

        $subBatches = $this->splitIntoTokenAwareBatches($texts, $maxBatchSize, $maxBatchTokens);
        $results = [];
        $expectedDimensions = null;

        foreach ($subBatches as $batch) {
            $batchKeys = array_keys($batch);
            $batchInputs = array_values(array_map(static fn ($t): string => (string) $t, $batch));

            $this->lastBatchStats['batches_sent']++;
            $response = $this->postBatchWithRetry($url, $apiKey, [
                'model' => $this->model(),
                'input' => $batchInputs,
            ]);

            $items = data_get($response->json(), 'data');
            if (! is_array($items) || count($items) !== count($batchKeys)) {
                $this->lastBatchStats['failed_batches']++;
                throw new RuntimeException('OpenAI batch embedding response count did not match request count.');
            }

            foreach ($items as $pos => $item) {
                $respIndex = isset($item['index']) && is_numeric($item['index'])
                    ? (int) $item['index']
                    : (int) $pos;

                if (! array_key_exists($respIndex, $batchKeys)) {
                    $this->lastBatchStats['failed_batches']++;
                    throw new RuntimeException('OpenAI batch embedding returned an out-of-range index.');
                }

                $values = $item['embedding'] ?? null;
                if (! is_array($values) || $values === []) {
                    $this->lastBatchStats['failed_batches']++;
                    throw new RuntimeException('OpenAI embedding response item did not contain a vector.');
                }

                $vector = array_map(static fn ($v): float => (float) $v, $values);
                $dims = count($vector);

                if ($expectedDimensions === null) {
                    $expectedDimensions = $dims;
                } elseif ($dims !== $expectedDimensions) {
                    $this->lastBatchStats['failed_batches']++;
                    throw new RuntimeException("OpenAI embedding dimension mismatch: expected {$expectedDimensions}, got {$dims}.");
                }

                $results[$batchKeys[$respIndex]] = $vector;
            }
        }

        if (count($results) !== count($texts)) {
            throw new RuntimeException('OpenAI batch embedding result count did not match input count.');
        }

        $this->lastBatchStats['dimensions'] = (int) ($expectedDimensions ?? 0);

        return $results;
    }

    /**
     * Split keyed texts into sub-batches respecting both max item count and conservative token budget.
     *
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

    /**
     * @param  array<string, mixed>  $payload
     */
    protected function postBatchWithRetry(string $url, string $apiKey, array $payload): Response
    {
        $timeout = (int) config('document_intelligence.embeddings.timeout', 30);
        $maxRetries = max(0, (int) config('document_intelligence.embeddings.retry_times', 3));
        $baseSleepMs = max(10, (int) config('document_intelligence.embeddings.retry_sleep_ms', 500));
        $attempt = 0;

        while (true) {
            try {
                $response = Http::withToken($apiKey)
                    ->acceptJson()
                    ->asJson()
                    ->timeout($timeout)
                    ->post($url, $payload);
            } catch (ConnectionException $e) {
                if ($attempt >= $maxRetries) {
                    $this->lastBatchStats['failed_batches']++;
                    throw new RuntimeException('OpenAI embedding request timed out after retries: ' . $e->getMessage(), 0, $e);
                }

                $this->lastBatchStats['retried_batches']++;
                usleep((int) ($baseSleepMs * (2 ** $attempt) * 1000));
                $attempt++;
                continue;
            }

            if ($response->successful()) {
                return $response;
            }

            $status = $response->status();
            $errorCode = (string) data_get($response->json(), 'error.code', '');
            $retryable = ($status === 429 && $errorCode !== 'insufficient_quota')
                || ($status >= 500 && $status < 600);

            if (! $retryable || $attempt >= $maxRetries) {
                $this->lastBatchStats['failed_batches']++;
                throw new RuntimeException('OpenAI embedding request failed with status ' . $status . '.');
            }

            $this->lastBatchStats['retried_batches']++;
            usleep((int) ($baseSleepMs * (2 ** $attempt) * 1000));
            $attempt++;
        }
    }
}
