<?php

namespace App\AI\Providers;

use App\AI\Contracts\AIProviderInterface;
use App\AI\DTOs\AIRequest;
use App\AI\DTOs\AIResponse;
use App\AI\Exceptions\AIProviderException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

class GeminiProvider implements AIProviderInterface
{
    public function name(): string
    {
        return 'gemini';
    }

    public function generate(AIRequest $request): AIResponse
    {
        $config = $this->config();
        $this->ensureConfigured($config);

        $payload = $this->buildPayload($request, $config);
        $url = $this->endpoint($config, $request->model, false);

        try {
            $response = $this->httpClient($config)
                ->retry(
                    max(0, (int) ($config['retry_times'] ?? 2)),
                    max(100, (int) ($config['retry_sleep_ms'] ?? 500)),
                    function (Throwable $exception, PendingRequest $pendingRequest): bool {
                        if ($exception instanceof ConnectionException) {
                            return true;
                        }

                        if ($exception instanceof RequestException && $exception->response) {
                            $status = $exception->response->status();

                            return $status === 429 || ($status >= 500 && $status < 600);
                        }

                        return false;
                    },
                    false
                )
                ->post($url, $payload);
        } catch (ConnectionException $e) {
            Log::warning('Gemini API connection timeout', [
                'provider' => $this->name(),
                'model' => $request->model,
            ]);

            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('Gemini API unexpected transport error', [
                'provider' => $this->name(),
                'model' => $request->model,
                'exception' => $e::class,
            ]);

            throw AIProviderException::providerUnavailable($e);
        }

        if ($response->failed()) {
            throw $this->mapErrorResponse($response, $request->model);
        }

        $data = $response->json();
        if (! is_array($data)) {
            throw AIProviderException::providerUnavailable();
        }

        return $this->parseResponsePayload($data, $request->model);
    }

    public function stream(AIRequest $request, callable $onDelta): AIResponse
    {
        $config = $this->config();
        $this->ensureConfigured($config);

        $payload = $this->buildPayload($request, $config);
        $url = $this->endpoint($config, $request->model, true);

        try {
            $response = $this->httpClient($config)
                ->withHeaders(['Accept' => 'text/event-stream'])
                ->withOptions(['stream' => true])
                ->post($url, $payload);
        } catch (ConnectionException $e) {
            Log::warning('Gemini API stream connection timeout', [
                'provider' => $this->name(),
                'model' => $request->model,
            ]);

            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('Gemini API unexpected stream error', [
                'provider' => $this->name(),
                'model' => $request->model,
                'exception' => $e::class,
            ]);

            throw AIProviderException::providerUnavailable($e);
        }

        if ($response->failed()) {
            throw $this->mapErrorResponse($response, $request->model);
        }

        $body = $response->toPsrResponse()->getBody();
        $buffer = '';
        $accumulatedText = '';
        $responseId = null;
        $resolvedModel = $request->model;
        $inputTokens = null;
        $outputTokens = null;
        $cachedTokens = null;
        $finishReason = null;
        $cancelled = false;

        try {
            while (! $body->eof()) {
                if (function_exists('connection_aborted') && connection_aborted()) {
                    $cancelled = true;
                    break;
                }

                $chunk = $body->read(1024);
                if ($chunk === '') {
                    continue;
                }

                $buffer .= str_replace("\r\n", "\n", $chunk);

                while (($separatorPos = strpos($buffer, "\n\n")) !== false) {
                    $rawEvent = substr($buffer, 0, $separatorPos);
                    $buffer = substr($buffer, $separatorPos + 2);

                    $this->processSseEvent(
                        $rawEvent,
                        $onDelta,
                        $accumulatedText,
                        $responseId,
                        $resolvedModel,
                        $inputTokens,
                        $outputTokens,
                        $cachedTokens,
                        $finishReason
                    );
                }
            }

            if (! $cancelled && trim($buffer) !== '') {
                $this->processSseEvent(
                    $buffer,
                    $onDelta,
                    $accumulatedText,
                    $responseId,
                    $resolvedModel,
                    $inputTokens,
                    $outputTokens,
                    $cachedTokens,
                    $finishReason
                );
            }
        } finally {
            $body->close();
        }

        return new AIResponse(
            content: $accumulatedText,
            provider: $this->name(),
            model: $resolvedModel,
            providerResponseId: $responseId,
            inputTokens: $inputTokens,
            outputTokens: $outputTokens,
            finishReason: $cancelled ? 'cancelled' : ($finishReason ?? 'STOP'),
            metadata: array_filter([
                'cancelled' => $cancelled ? true : null,
            ], static fn ($value) => $value !== null),
            cancelled: $cancelled,
            cachedTokens: $cachedTokens,
        );
    }

    /**
     * @param  array<string, mixed>  $config
     * @return array<string, mixed>
     */
    protected function buildPayload(AIRequest $request, array $config): array
    {
        $contents = [];
        foreach ($request->messages as $message) {
            $role = $message['role'] ?? 'user';
            if ($role === 'system') {
                continue;
            }

            $geminiRole = $role === 'assistant' ? 'model' : 'user';
            $text = (string) ($message['content'] ?? '');

            $contents[] = [
                'role' => $geminiRole,
                'parts' => [
                    ['text' => $text],
                ],
            ];
        }

        $generationConfig = [
            'maxOutputTokens' => $request->maxOutputTokens ?? (int) ($config['max_output_tokens'] ?? 2048),
        ];

        if ($request->temperature !== null) {
            $generationConfig['temperature'] = $request->temperature;
        }

        if ($request->responseFormat === 'json_schema' || $request->responseFormat === 'json_object') {
            $generationConfig['responseMimeType'] = 'application/json';
            if ($request->responseFormat === 'json_schema' && is_array($request->responseSchema)) {
                $generationConfig['responseSchema'] = self::normalizeGeminiSchema($request->responseSchema);
            }
        }

        $payload = [
            'contents' => $contents,
            'generationConfig' => $generationConfig,
        ];

        if ($request->systemPrompt !== null && trim($request->systemPrompt) !== '') {
            $payload['systemInstruction'] = [
                'parts' => [
                    ['text' => $request->systemPrompt],
                ],
            ];
        }

        return $payload;
    }

    /**
     * Normalize standard JSON Schema (OpenAI strict subset) to Gemini v1beta
     * responseSchema format (converts nullable type arrays and strips additionalProperties).
     *
     * @param  array<string, mixed>  $schema
     * @return array<string, mixed>
     */
    public static function normalizeGeminiSchema(array $schema): array
    {
        $normalized = [];

        foreach ($schema as $key => $value) {
            if ($key === 'additionalProperties') {
                continue;
            }

            if ($key === 'type' && is_array($value)) {
                $nonNull = array_values(array_filter($value, static fn ($t) => $t !== 'null'));
                $normalized['type'] = $nonNull[0] ?? 'string';
                if (in_array('null', $value, true)) {
                    $normalized['nullable'] = true;
                }
                continue;
            }

            if ($key === 'properties' && is_array($value)) {
                $props = [];
                foreach ($value as $propName => $propSchema) {
                    $props[$propName] = is_array($propSchema)
                        ? self::normalizeGeminiSchema($propSchema)
                        : $propSchema;
                }
                $normalized['properties'] = $props;
                continue;
            }

            if ($key === 'items' && is_array($value)) {
                $normalized['items'] = self::normalizeGeminiSchema($value);
                continue;
            }

            $normalized[$key] = $value;
        }

        return $normalized;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    protected function parseResponsePayload(array $data, string $fallbackModel): AIResponse
    {
        $text = $this->extractTextFromCandidate($data);
        $inputTokens = data_get($data, 'usageMetadata.promptTokenCount');
        $outputTokens = data_get($data, 'usageMetadata.candidatesTokenCount');
        $cachedTokens = data_get($data, 'usageMetadata.cachedContentTokenCount');
        $finishReason = data_get($data, 'candidates.0.finishReason');

        return new AIResponse(
            content: $text,
            provider: $this->name(),
            model: (string) ($data['modelVersion'] ?? $fallbackModel),
            providerResponseId: isset($data['responseId']) ? (string) $data['responseId'] : null,
            inputTokens: is_numeric($inputTokens) ? (int) $inputTokens : null,
            outputTokens: is_numeric($outputTokens) ? (int) $outputTokens : null,
            finishReason: is_string($finishReason) ? $finishReason : 'STOP',
            metadata: [],
            cachedTokens: is_numeric($cachedTokens) ? (int) $cachedTokens : null,
        );
    }

    /**
     * @param  callable(string): void  $onDelta
     */
    protected function processSseEvent(
        string $rawEvent,
        callable $onDelta,
        string &$accumulatedText,
        ?string &$responseId,
        string &$resolvedModel,
        ?int &$inputTokens,
        ?int &$outputTokens,
        ?int &$cachedTokens,
        ?string &$finishReason
    ): void {
        $dataLines = [];
        foreach (explode("\n", $rawEvent) as $line) {
            if (str_starts_with($line, 'data:')) {
                $dataLines[] = ltrim(substr($line, 5));
            }
        }

        if ($dataLines === []) {
            return;
        }

        $jsonPayload = implode("\n", $dataLines);
        if (trim($jsonPayload) === '' || trim($jsonPayload) === '[DONE]') {
            return;
        }

        $decoded = json_decode($jsonPayload, true);
        if (! is_array($decoded)) {
            return;
        }

        if (isset($decoded['error'])) {
            $status = (string) data_get($decoded, 'error.status', '');
            Log::warning('Gemini API stream returned error event', [
                'provider' => $this->name(),
                'model' => $resolvedModel,
                'error_status' => $status,
            ]);

            if ($status === 'RESOURCE_EXHAUSTED') {
                throw AIProviderException::rateLimited();
            }

            throw AIProviderException::providerUnavailable();
        }

        if (isset($decoded['responseId'])) {
            $responseId = (string) $decoded['responseId'];
        }
        if (isset($decoded['modelVersion'])) {
            $resolvedModel = (string) $decoded['modelVersion'];
        }

        $delta = $this->extractTextFromCandidate($decoded);
        if ($delta !== '') {
            $accumulatedText .= $delta;
            $onDelta($delta);
        }

        $candidateFinish = data_get($decoded, 'candidates.0.finishReason');
        if (is_string($candidateFinish) && $candidateFinish !== '') {
            $finishReason = $candidateFinish;
        }

        $usageIn = data_get($decoded, 'usageMetadata.promptTokenCount');
        $usageOut = data_get($decoded, 'usageMetadata.candidatesTokenCount');
        $usageCached = data_get($decoded, 'usageMetadata.cachedContentTokenCount');
        if (is_numeric($usageIn)) {
            $inputTokens = (int) $usageIn;
        }
        if (is_numeric($usageOut)) {
            $outputTokens = (int) $usageOut;
        }
        if (is_numeric($usageCached)) {
            $cachedTokens = (int) $usageCached;
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    protected function extractTextFromCandidate(array $data): string
    {
        $parts = data_get($data, 'candidates.0.content.parts', []);
        if (! is_array($parts)) {
            return '';
        }

        $chunks = [];
        foreach ($parts as $part) {
            if (is_array($part) && isset($part['text']) && is_string($part['text'])) {
                $chunks[] = $part['text'];
            }
        }

        return implode('', $chunks);
    }

    protected function mapErrorResponse(Response $response, string $model): AIProviderException
    {
        $status = $response->status();
        $errorStatus = (string) data_get($response->json(), 'error.status', '');
        $errorMessage = (string) data_get($response->json(), 'error.message', '');

        Log::warning('Gemini API returned error status', [
            'provider' => $this->name(),
            'model' => $model,
            'http_status' => $status,
            'provider_error_status' => $errorStatus,
            'provider_error_message' => $errorMessage,
        ]);

        if ($status === 429 || $errorStatus === 'RESOURCE_EXHAUSTED') {
            return AIProviderException::rateLimited();
        }

        if ($errorStatus === 'FAILED_PRECONDITION') {
            return AIProviderException::providerUnavailable();
        }

        return match (true) {
            $status === 401 || $status === 403 || $errorStatus === 'PERMISSION_DENIED' => AIProviderException::authenticationFailed(),
            $status === 400 || $status === 422 || $errorStatus === 'INVALID_ARGUMENT' => AIProviderException::invalidRequest(),
            $status === 408 || $status === 504 || $errorStatus === 'DEADLINE_EXCEEDED' => AIProviderException::timeout(),
            default => AIProviderException::providerUnavailable(),
        };
    }

    /**
     * @param  array<string, mixed>  $config
     */
    protected function httpClient(array $config): PendingRequest
    {
        return Http::withHeaders([
            'x-goog-api-key' => (string) $config['api_key'],
        ])
            ->acceptJson()
            ->asJson()
            ->connectTimeout(max(5, (int) ($config['connect_timeout'] ?? 15)))
            ->timeout(max(10, (int) ($config['timeout'] ?? 60)));
    }

    /**
     * @param  array<string, mixed>  $config
     */
    protected function endpoint(array $config, string $model, bool $stream): string
    {
        $base = rtrim((string) ($config['base_url'] ?? 'https://generativelanguage.googleapis.com/v1beta'), '/');
        $encodedModel = rawurlencode($model);

        return $stream
            ? "{$base}/models/{$encodedModel}:streamGenerateContent?alt=sse"
            : "{$base}/models/{$encodedModel}:generateContent";
    }

    /**
     * @param  array<string, mixed>  $config
     */
    protected function ensureConfigured(array $config): void
    {
        if (empty($config['api_key'])) {
            throw AIProviderException::notConfigured();
        }
    }

    /**
     * @return array<string, mixed>
     */
    protected function config(): array
    {
        return (array) config('ai.providers.gemini', []);
    }
}
