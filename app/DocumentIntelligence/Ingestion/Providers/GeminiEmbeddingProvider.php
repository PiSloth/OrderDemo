<?php

namespace App\DocumentIntelligence\Ingestion\Providers;

use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;
use App\DocumentIntelligence\Exceptions\EmbeddingRateLimitException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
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

    /**
     * @var array<string, mixed>|null
     */
    protected ?array $lastErrorDiagnostics = null;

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
        $stats = $this->lastBatchStats;
        if ($this->lastErrorDiagnostics !== null) {
            $stats['last_error'] = $this->lastErrorDiagnostics;
        }

        return $stats;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function lastErrorDiagnostics(): ?array
    {
        return $this->lastErrorDiagnostics;
    }

    public function embed(string $text): array
    {
        $this->lastErrorDiagnostics = null;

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
        $this->lastErrorDiagnostics = null;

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
     * Send ONE embedding batch HTTP request with ZERO sleep() retries.
     * Throws typed `EmbeddingRateLimitException` on 429/5xx/auth/billing errors
     * so background queue jobs can release/schedule cleanly without blocking PHP workers.
     *
     * @param  array<int|string, string>  $texts
     * @return array<int|string, array<int, float>>
     */
    public function embedBatchSingleAttempt(array $texts): array
    {
        $this->lastErrorDiagnostics = null;
        if ($texts === []) {
            return [];
        }

        $apiKey = (string) config('ai.providers.gemini.api_key', '');
        if ($apiKey === '') {
            throw new EmbeddingRateLimitException(
                'Gemini API key is not configured for embeddings.',
                EmbeddingRateLimitException::CLASS_INVALID_API_KEY,
                0,
                ['http_status' => 401, 'model' => $this->model(), 'error_status' => 'API_KEY_MISSING']
            );
        }

        $model = $this->model();
        $timeout = (int) config('document_intelligence.embeddings.timeout', 30);

        if (count($texts) === 1) {
            $firstKey = array_key_first($texts);
            $url = $this->baseUrl() . '/models/' . rawurlencode($model) . ':embedContent';

            $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
                ->acceptJson()
                ->asJson()
                ->timeout($timeout)
                ->post($url, [
                    'model' => "models/{$model}",
                    'content' => [
                        'parts' => [['text' => (string) $texts[$firstKey]]],
                    ],
                ]);

            if (! $response->successful()) {
                $this->throwClassifiedError($response, $apiKey);
            }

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

            return [$firstKey => $vector];
        }

        $url = $this->baseUrl() . '/models/' . rawurlencode($model) . ':batchEmbedContents';
        $keys = array_keys($texts);
        $requests = [];
        foreach ($texts as $text) {
            $requests[] = [
                'model' => "models/{$model}",
                'content' => [
                    'parts' => [['text' => (string) $text]],
                ],
            ];
        }

        $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
            ->acceptJson()
            ->asJson()
            ->timeout($timeout)
            ->post($url, ['requests' => $requests]);

        if (! $response->successful()) {
            $this->throwClassifiedError($response, $apiKey);
        }

        $embeddings = data_get($response->json(), 'embeddings');
        if (! is_array($embeddings) || count($embeddings) !== count($keys)) {
            throw new RuntimeException('Gemini batch embedding response count did not match request count.');
        }

        $results = [];
        $expectedDimensions = null;
        foreach ($keys as $idx => $originalKey) {
            $values = $embeddings[$idx]['values'] ?? null;
            if (! is_array($values) || $values === []) {
                throw new RuntimeException('Gemini batch embedding item did not contain a vector.');
            }

            $vector = array_map(static fn ($v): float => (float) $v, $values);
            $dims = count($vector);
            if ($expectedDimensions === null) {
                $expectedDimensions = $dims;
            } elseif ($dims !== $expectedDimensions) {
                throw new RuntimeException("Gemini embedding dimension mismatch: expected {$expectedDimensions}, got {$dims}.");
            }

            $results[$originalKey] = $vector;
        }

        $this->lastBatchStats = [
            'batches_sent' => 1,
            'retried_batches' => 0,
            'failed_batches' => 0,
            'dimensions' => (int) ($expectedDimensions ?? 0),
        ];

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
            $diag = $this->parseSanitizedError($response, $apiKey);
            $classification = $this->classifyError($diag);
            $diag['classification'] = $classification;
            $retryable = in_array($classification, [
                EmbeddingRateLimitException::CLASS_PER_MINUTE,
                EmbeddingRateLimitException::CLASS_RPM,
                EmbeddingRateLimitException::CLASS_TEMPORARY_CAPACITY,
            ], true);

            if (! $retryable || $attempt >= $maxRetries) {
                $this->lastBatchStats['failed_batches']++;
                $this->lastErrorDiagnostics = $diag;

                Log::warning('Gemini embedding API error', $diag);

                $delaySeconds = $this->computeRetryDelaySeconds($diag, $response);

                throw new EmbeddingRateLimitException(
                    $this->formatErrorMessage($diag),
                    $classification,
                    $delaySeconds,
                    $diag,
                    $status
                );
            }

            $this->lastBatchStats['retried_batches']++;
            $delay = $this->computeRetryDelaySeconds($diag, $response, $backoffSeconds[$attempt] ?? 20);

            sleep($delay);
            $attempt++;
        }
    }

    protected function throwClassifiedError(Response $response, string $apiKey): never
    {
        $diag = $this->parseSanitizedError($response, $apiKey);
        $classification = $this->classifyError($diag);
        $diag['classification'] = $classification;

        $this->lastBatchStats['failed_batches'] = ($this->lastBatchStats['failed_batches'] ?? 0) + 1;
        $this->lastErrorDiagnostics = $diag;

        Log::warning('Gemini embedding API error', $diag);

        $retrySeconds = $this->computeRetryDelaySeconds($diag, $response);

        throw new EmbeddingRateLimitException(
            $this->formatErrorMessage($diag),
            $classification,
            $retrySeconds,
            $diag,
            $response->status()
        );
    }

    /**
     * Compute retry delay respecting Google's full `retryDelay` + small jitter (NEVER capping valid 41s+ delays down to 30s).
     *
     * @param  array<string, mixed>  $diag
     */
    protected function computeRetryDelaySeconds(array $diag, Response $response, int $fallbackSeconds = 35): int
    {
        $jitter = random_int(2, 5);
        $parsedRetryDelay = (int) ($diag['retry_delay_seconds'] ?? 0);
        if ($parsedRetryDelay > 0) {
            return $parsedRetryDelay + $jitter;
        }

        $retryAfterHeader = (int) $response->header('Retry-After');
        if ($retryAfterHeader > 0) {
            return $retryAfterHeader + $jitter;
        }

        return $fallbackSeconds + $jitter;
    }

    /**
     * Extract structured, secret-redacted diagnostic fields from a Gemini API error response
     * (`status`, `message`, `details`, `quotaMetric`, `quotaId`, `quotaValue`, `retryDelay`, `violations`).
     *
     * @return array<string, mixed>
     */
    protected function parseSanitizedError(Response $response, string $apiKey): array
    {
        $body = $response->json();
        $rawStatus = is_array($body) ? data_get($body, 'error.status') : null;
        $rawMessage = is_array($body) ? data_get($body, 'error.message') : null;
        $rawDetails = is_array($body) ? data_get($body, 'error.details') : null;

        $violations = [];
        $retryDelay = null;
        $retryDelaySeconds = null;
        $errorInfo = [];
        $sanitizedDetails = [];

        if (is_array($rawDetails)) {
            foreach ($rawDetails as $detail) {
                if (! is_array($detail)) {
                    continue;
                }

                $type = $this->redactSecrets((string) ($detail['@type'] ?? ''), $apiKey);
                $sanitizedEntry = array_filter([
                    '@type' => $type !== '' ? $type : null,
                ]);

                if (! empty($detail['violations']) && is_array($detail['violations'])) {
                    $entryViolations = [];
                    foreach ($detail['violations'] as $v) {
                        if (! is_array($v)) {
                            continue;
                        }
                        $dimensions = [];
                        if (! empty($v['quotaDimensions']) && is_array($v['quotaDimensions'])) {
                            foreach ($v['quotaDimensions'] as $dk => $dv) {
                                $dimensions[$this->redactSecrets((string) $dk, $apiKey)] = $this->redactSecrets((string) $dv, $apiKey);
                            }
                        }

                        $cleanViolation = array_filter([
                            'quotaMetric' => isset($v['quotaMetric']) ? $this->redactSecrets((string) $v['quotaMetric'], $apiKey) : null,
                            'quotaId' => isset($v['quotaId']) ? $this->redactSecrets((string) $v['quotaId'], $apiKey) : null,
                            'quotaValue' => isset($v['quotaValue']) ? $this->redactSecrets((string) $v['quotaValue'], $apiKey) : null,
                            'quotaDimensions' => $dimensions !== [] ? $dimensions : null,
                            'subject' => isset($v['subject']) ? $this->redactSecrets((string) $v['subject'], $apiKey) : null,
                            'description' => isset($v['description']) ? $this->redactSecrets((string) $v['description'], $apiKey) : null,
                        ], static fn ($val) => $val !== null && $val !== '');

                        if ($cleanViolation !== []) {
                            $violations[] = $cleanViolation;
                            $entryViolations[] = $cleanViolation;
                        }
                    }
                    if ($entryViolations !== []) {
                        $sanitizedEntry['violations'] = $entryViolations;
                    }
                }

                if (isset($detail['retryDelay']) && is_string($detail['retryDelay']) && trim($detail['retryDelay']) !== '') {
                    $retryDelay = $this->redactSecrets(trim($detail['retryDelay']), $apiKey);
                    $sanitizedEntry['retryDelay'] = $retryDelay;
                    if (preg_match('/^(\d+(?:\.\d+)?)s$/i', $retryDelay, $m) === 1) {
                        $retryDelaySeconds = (int) ceil((float) $m[1]);
                    }
                }

                if (isset($detail['reason']) || isset($detail['domain']) || isset($detail['metadata'])) {
                    $meta = [];
                    if (isset($detail['metadata']) && is_array($detail['metadata'])) {
                        foreach ($detail['metadata'] as $mk => $mv) {
                            $meta[$this->redactSecrets((string) $mk, $apiKey)] = $this->redactSecrets((string) $mv, $apiKey);
                        }
                    }
                    $info = array_filter([
                        'reason' => isset($detail['reason']) ? $this->redactSecrets((string) $detail['reason'], $apiKey) : null,
                        'domain' => isset($detail['domain']) ? $this->redactSecrets((string) $detail['domain'], $apiKey) : null,
                        'metadata' => $meta !== [] ? $meta : null,
                    ], static fn ($val) => $val !== null && $val !== '');
                    if ($info !== []) {
                        $errorInfo[] = $info;
                        $sanitizedEntry = array_merge($sanitizedEntry, $info);
                    }
                }

                if ($sanitizedEntry !== []) {
                    $sanitizedDetails[] = $sanitizedEntry;
                }
            }
        }

        return [
            'http_status' => $response->status(),
            'model' => $this->model(),
            'error_status' => is_string($rawStatus) && $rawStatus !== '' ? $this->redactSecrets($rawStatus, $apiKey) : null,
            'message' => is_string($rawMessage) && $rawMessage !== '' ? $this->redactSecrets($rawMessage, $apiKey) : null,
            'violations' => $violations,
            'retry_delay' => $retryDelay,
            'retry_delay_seconds' => $retryDelaySeconds,
            'error_info' => $errorInfo,
            'details' => $sanitizedDetails,
        ];
    }

    /**
     * Precisely classify a parsed Gemini API error into retryable vs daily-paused vs permanent auth/billing.
     * NEVER classifies an error as hard/billing exhaustion merely because the generic message says "billing details".
     *
     * @param  array<string, mixed>  $diag
     */
    public function classifyError(array $diag): string
    {
        $httpStatus = (int) ($diag['http_status'] ?? 0);
        $errorStatus = strtoupper((string) ($diag['error_status'] ?? ''));
        $message = (string) ($diag['message'] ?? '');

        if (in_array($httpStatus, [401, 403], true)
            || in_array($errorStatus, ['UNAUTHENTICATED', 'PERMISSION_DENIED'], true)
            || preg_match('/API_KEY_INVALID|invalid\s+api\s+key|billing\s+is\s+not\s+enabled|billing\s+disabled/i', $message) === 1
        ) {
            if (preg_match('/billing\s+(?:is\s+not\s+enabled|disabled|account\s+not\s+found)/i', $message) === 1) {
                return EmbeddingRateLimitException::CLASS_BILLING_DISABLED;
            }

            return EmbeddingRateLimitException::CLASS_INVALID_API_KEY;
        }

        foreach (($diag['error_info'] ?? []) as $info) {
            if (! is_array($info)) {
                continue;
            }
            $reason = strtoupper((string) ($info['reason'] ?? ''));
            if (in_array($reason, ['API_KEY_INVALID', 'API_KEY_EXPIRED'], true)) {
                return EmbeddingRateLimitException::CLASS_INVALID_API_KEY;
            }
            if (str_contains($reason, 'BILLING_DISABLED')) {
                return EmbeddingRateLimitException::CLASS_BILLING_DISABLED;
            }
        }

        $sawPerMinute = false;
        $sawDaily = false;
        $sawBillingDisabled = false;

        foreach (($diag['violations'] ?? []) as $v) {
            if (! is_array($v)) {
                continue;
            }
            $value = isset($v['quotaValue']) ? trim((string) $v['quotaValue']) : null;
            $quotaId = (string) ($v['quotaId'] ?? '');
            $quotaMetric = (string) ($v['quotaMetric'] ?? '');
            $description = (string) ($v['description'] ?? '');
            $haystack = "{$quotaId} {$quotaMetric} {$description}";

            if ($value === '0' && preg_match('/(billing|BillingNotEnabled|disabled)/i', $haystack) === 1) {
                $sawBillingDisabled = true;
            } elseif (preg_match('/(PerDay|Daily)/i', $haystack) === 1) {
                $sawDaily = true;
            } elseif (preg_match('/(PerMinute|RequestsPerMinute|TokensPerMinute)/i', $haystack) === 1 && $value !== '0') {
                $sawPerMinute = true;
            } elseif ($value === '0') {
                $sawDaily = true;
            }
        }

        if ($sawBillingDisabled) {
            return EmbeddingRateLimitException::CLASS_BILLING_DISABLED;
        }
        if ($sawDaily) {
            return EmbeddingRateLimitException::CLASS_DAILY_QUOTA;
        }
        if ($sawPerMinute) {
            return EmbeddingRateLimitException::CLASS_PER_MINUTE;
        }

        if ($httpStatus === 429) {
            if (preg_match('/\blimit:\s*0\b|daily\s+quota|per\s+day/i', $message) === 1) {
                return EmbeddingRateLimitException::CLASS_DAILY_QUOTA;
            }
            if (preg_match('/per\s+minute|requests\s+per\s+minute|rpm|retry\s+in\s+\d/i', $message) === 1) {
                return EmbeddingRateLimitException::CLASS_RPM;
            }

            return EmbeddingRateLimitException::CLASS_TEMPORARY_CAPACITY;
        }

        if (in_array($httpStatus, [500, 502, 503, 504], true)) {
            return EmbeddingRateLimitException::CLASS_TEMPORARY_CAPACITY;
        }

        return EmbeddingRateLimitException::CLASS_PERMANENT;
    }

    /**
     * Identify hard daily/zero-limit/billing quota errors that will NOT succeed on short retries.
     *
     * @param  array<string, mixed>  $diag
     */
    protected function isHardQuotaExhausted(array $diag): bool
    {
        return ! in_array($this->classifyError($diag), [
            EmbeddingRateLimitException::CLASS_PER_MINUTE,
            EmbeddingRateLimitException::CLASS_RPM,
            EmbeddingRateLimitException::CLASS_TEMPORARY_CAPACITY,
        ], true);
    }

    /**
     * Build a compact, non-truncated diagnostic exception message that leads with structured quota facts
     * so `company_document_revisions.indexing_error` (500 chars) never loses `quotaId`/`quotaMetric`/`retryDelay`.
     *
     * @param  array<string, mixed>  $diag
     */
    protected function formatErrorMessage(array $diag): string
    {
        $status = (int) ($diag['http_status'] ?? 0);
        $metaParts = [];

        if (! empty($diag['error_status'])) {
            $metaParts[] = (string) $diag['error_status'];
        }
        $metaParts[] = 'model=' . (string) ($diag['model'] ?? $this->model());

        $firstViolation = $diag['violations'][0] ?? null;
        if (is_array($firstViolation)) {
            if (! empty($firstViolation['quotaId'])) {
                $metaParts[] = 'quotaId=' . $firstViolation['quotaId'];
            }
            if (! empty($firstViolation['quotaMetric'])) {
                $metaParts[] = 'quotaMetric=' . $firstViolation['quotaMetric'];
            }
            if (isset($firstViolation['quotaValue']) && $firstViolation['quotaValue'] !== '') {
                $metaParts[] = 'quotaValue=' . $firstViolation['quotaValue'];
            }
        }

        if (! empty($diag['retry_delay'])) {
            $metaParts[] = 'retryDelay=' . $diag['retry_delay'];
        }

        $header = "Gemini embedding request failed with status {$status} [" . implode(' | ', $metaParts) . '].';
        $message = trim((string) ($diag['message'] ?? ''));

        if ($message === '') {
            return $header;
        }

        $remaining = max(60, 495 - mb_strlen($header, 'UTF-8'));
        $clippedMessage = mb_strlen($message, 'UTF-8') > $remaining
            ? mb_substr($message, 0, $remaining - 3, 'UTF-8') . '...'
            : $message;

        return "{$header} {$clippedMessage}";
    }

    protected function redactSecrets(string $text, string $apiKey): string
    {
        if ($text === '') {
            return '';
        }

        if ($apiKey !== '') {
            $text = str_replace($apiKey, '[REDACTED]', $text);
        }

        return preg_replace('/AIza[A-Za-z0-9_\-]{10,}/', '[REDACTED]', $text) ?? $text;
    }
}
