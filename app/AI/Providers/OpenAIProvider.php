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

class OpenAIProvider implements AIProviderInterface
{
    public function name(): string
    {
        return 'openai';
    }

    public function generate(AIRequest $request): AIResponse
    {
        $config = $this->config();
        $this->ensureConfigured($config);

        $payload = $this->buildPayload($request, false, $config);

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

                            // Only retry transient server errors and rate limits (not quota exhaustion).
                            if ($status === 429) {
                                $errorCode = (string) data_get($exception->response->json(), 'error.code', '');

                                return $errorCode !== 'insufficient_quota';
                            }

                            return $status >= 500 && $status < 600;
                        }

                        return false;
                    },
                    false
                )
                ->post($this->responsesEndpoint($config), $payload);
        } catch (ConnectionException $e) {
            Log::warning('OpenAI Responses API connection timeout', [
                'request_id' => $request->requestId,
                'provider' => $this->name(),
                'model' => $request->model,
            ]);

            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('OpenAI Responses API unexpected transport error', [
                'request_id' => $request->requestId,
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

        return $this->parseCompletedPayload($data, $request->model);
    }

    public function stream(AIRequest $request, callable $onDelta): AIResponse
    {
        $config = $this->config();
        $this->ensureConfigured($config);

        $payload = $this->buildPayload($request, true, $config);

        try {
            $response = $this->httpClient($config)
                ->withHeaders(['Accept' => 'text/event-stream'])
                ->withOptions(['stream' => true])
                ->post($this->responsesEndpoint($config), $payload);
        } catch (ConnectionException $e) {
            Log::warning('OpenAI Responses API stream connection timeout', [
                'request_id' => $request->requestId,
                'provider' => $this->name(),
                'model' => $request->model,
            ]);

            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('OpenAI Responses API unexpected stream error', [
                'request_id' => $request->requestId,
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
            finishReason: $cancelled ? 'cancelled' : ($finishReason ?? 'completed'),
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
    protected function buildPayload(AIRequest $request, bool $stream, array $config): array
    {
        $input = [];
        foreach ($request->messages as $message) {
            $role = $message['role'] ?? 'user';
            if (! in_array($role, ['user', 'assistant', 'system', 'developer'], true)) {
                continue;
            }

            $input[] = [
                'role' => $role,
                'content' => (string) ($message['content'] ?? ''),
            ];
        }

        foreach ($request->inputItems as $extraItem) {
            if (is_array($extraItem)) {
                $input[] = $extraItem;
            }
        }

        $payload = [
            'model' => $request->model,
            'input' => $input,
            'max_output_tokens' => $request->maxOutputTokens ?? (int) ($config['max_output_tokens'] ?? 2048),
            'store' => false,
        ];

        if ($request->tools !== []) {
            $payload['tools'] = $request->tools;
        }

        if ($request->systemPrompt !== null && trim($request->systemPrompt) !== '') {
            $payload['instructions'] = $request->systemPrompt;
        }

        if ($request->temperature !== null) {
            $payload['temperature'] = $request->temperature;
        }

        if ($request->responseFormat === 'json_schema' && is_array($request->responseSchema)) {
            $payload['text'] = [
                'format' => [
                    'type' => 'json_schema',
                    'name' => $request->responseSchemaName ?: 'structured_output',
                    'strict' => true,
                    'schema' => $request->responseSchema,
                ],
            ];
        } elseif ($request->responseFormat === 'json_object') {
            $payload['text'] = [
                'format' => [
                    'type' => 'json_object',
                ],
            ];
        }

        if ($stream) {
            $payload['stream'] = true;
        }

        if ($request->promptCacheKey !== null && trim($request->promptCacheKey) !== '') {
            $payload['prompt_cache_key'] = $request->promptCacheKey;
        }

        return $payload;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    protected function parseCompletedPayload(array $data, string $fallbackModel): AIResponse
    {
        $text = $this->extractOutputText($data);
        $toolCalls = $this->extractToolCalls($data);

        $inputTokens = data_get($data, 'usage.input_tokens');
        $outputTokens = data_get($data, 'usage.output_tokens');
        $cachedTokens = data_get($data, 'usage.input_tokens_details.cached_tokens');

        return new AIResponse(
            content: $text,
            provider: $this->name(),
            model: (string) ($data['model'] ?? $fallbackModel),
            providerResponseId: isset($data['id']) ? (string) $data['id'] : null,
            inputTokens: is_numeric($inputTokens) ? (int) $inputTokens : null,
            outputTokens: is_numeric($outputTokens) ? (int) $outputTokens : null,
            finishReason: isset($data['status']) ? (string) $data['status'] : 'completed',
            metadata: array_filter([
                'incomplete_details' => $data['incomplete_details'] ?? null,
            ], static fn ($value) => $value !== null),
            cachedTokens: is_numeric($cachedTokens) ? (int) $cachedTokens : null,
            toolCalls: $toolCalls,
        );
    }

    /**
     * Extract function_call items from an OpenAI Responses API payload.
     *
     * @param  array<string, mixed>  $data
     * @return array<int, array{call_id: string, name: string, arguments: array<string, mixed>, raw_arguments: string}>
     */
    protected function extractToolCalls(array $data): array
    {
        $calls = [];
        $outputs = $data['output'] ?? [];
        if (! is_array($outputs)) {
            return [];
        }

        foreach ($outputs as $item) {
            if (! is_array($item) || ($item['type'] ?? null) !== 'function_call') {
                continue;
            }

            $name = (string) ($item['name'] ?? '');
            $callId = (string) ($item['call_id'] ?? ($item['id'] ?? ''));
            $rawArgs = is_string($item['arguments'] ?? null)
                ? $item['arguments']
                : (string) json_encode($item['arguments'] ?? []);

            if ($name === '' || $callId === '') {
                continue;
            }

            $decoded = json_decode($rawArgs, true);

            $calls[] = [
                'call_id' => $callId,
                'name' => $name,
                'arguments' => is_array($decoded) ? $decoded : [],
                'raw_arguments' => $rawArgs,
            ];
        }

        return $calls;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    protected function extractOutputText(array $data): string
    {
        if (isset($data['output_text']) && is_string($data['output_text'])) {
            return $data['output_text'];
        }

        $chunks = [];
        $outputs = $data['output'] ?? [];
        if (is_array($outputs)) {
            foreach ($outputs as $item) {
                if (! is_array($item) || ($item['type'] ?? null) !== 'message') {
                    continue;
                }

                $contentItems = $item['content'] ?? [];
                if (! is_array($contentItems)) {
                    continue;
                }

                foreach ($contentItems as $part) {
                    if (! is_array($part)) {
                        continue;
                    }

                    if (($part['type'] ?? null) === 'output_text' && isset($part['text']) && is_string($part['text'])) {
                        $chunks[] = $part['text'];
                    }
                }
            }
        }

        return implode('', $chunks);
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
        $eventName = null;

        foreach (explode("\n", $rawEvent) as $line) {
            if (str_starts_with($line, 'event:')) {
                $eventName = trim(substr($line, 6));
            } elseif (str_starts_with($line, 'data:')) {
                $dataLines[] = ltrim(substr($line, 5));
            }
        }

        if ($dataLines === []) {
            return;
        }

        $jsonPayload = implode("\n", $dataLines);
        if (trim($jsonPayload) === '[DONE]') {
            return;
        }

        $decoded = json_decode($jsonPayload, true);
        if (! is_array($decoded)) {
            return;
        }

        $type = (string) ($decoded['type'] ?? $eventName ?? '');

        if ($type === 'response.output_text.delta' && isset($decoded['delta']) && is_string($decoded['delta'])) {
            $accumulatedText .= $decoded['delta'];
            $onDelta($decoded['delta']);

            return;
        }

        if ($type === 'response.created' && isset($decoded['response']['id'])) {
            $responseId = (string) $decoded['response']['id'];
            if (isset($decoded['response']['model'])) {
                $resolvedModel = (string) $decoded['response']['model'];
            }

            return;
        }

        if ($type === 'response.completed' || $type === 'response.incomplete') {
            $resp = is_array($decoded['response'] ?? null) ? $decoded['response'] : [];
            if (isset($resp['id'])) {
                $responseId = (string) $resp['id'];
            }
            if (isset($resp['model'])) {
                $resolvedModel = (string) $resp['model'];
            }
            if (isset($resp['status'])) {
                $finishReason = (string) $resp['status'];
            }

            $usageIn = data_get($resp, 'usage.input_tokens');
            $usageOut = data_get($resp, 'usage.output_tokens');
            $usageCached = data_get($resp, 'usage.input_tokens_details.cached_tokens');
            if (is_numeric($usageIn)) {
                $inputTokens = (int) $usageIn;
            }
            if (is_numeric($usageOut)) {
                $outputTokens = (int) $usageOut;
            }
            if (is_numeric($usageCached)) {
                $cachedTokens = (int) $usageCached;
            }

            if ($accumulatedText === '') {
                $fallbackText = $this->extractOutputText($resp);
                if ($fallbackText !== '') {
                    $accumulatedText = $fallbackText;
                    $onDelta($fallbackText);
                }
            }

            return;
        }

        if ($type === 'response.failed' || $type === 'error') {
            $errorCode = (string) (data_get($decoded, 'response.error.code') ?? data_get($decoded, 'error.code') ?? '');
            Log::warning('OpenAI Responses API stream returned error event', [
                'provider' => $this->name(),
                'model' => $resolvedModel,
                'error_code' => $errorCode,
            ]);

            if ($errorCode === 'insufficient_quota') {
                throw AIProviderException::insufficientQuota();
            }

            if ($errorCode === 'rate_limit_exceeded') {
                throw AIProviderException::rateLimited();
            }

            throw AIProviderException::providerUnavailable();
        }
    }

    protected function mapErrorResponse(Response $response, string $model): AIProviderException
    {
        $status = $response->status();
        $errorCode = (string) data_get($response->json(), 'error.code', '');
        $errorType = (string) data_get($response->json(), 'error.type', '');

        Log::warning('OpenAI Responses API returned error status', [
            'provider' => $this->name(),
            'model' => $model,
            'http_status' => $status,
            'provider_error_code' => $errorCode,
            'provider_error_type' => $errorType,
        ]);

        if ($errorCode === 'insufficient_quota' || $errorType === 'insufficient_quota' || $status === 402) {
            return AIProviderException::insufficientQuota();
        }

        return match (true) {
            $status === 401 || $status === 403 => AIProviderException::authenticationFailed(),
            $status === 429 => AIProviderException::rateLimited(),
            $status === 400 || $status === 422 => AIProviderException::invalidRequest(),
            $status === 408 || $status === 504 => AIProviderException::timeout(),
            default => AIProviderException::providerUnavailable(),
        };
    }

    /**
     * @param  array<string, mixed>  $config
     */
    protected function httpClient(array $config): PendingRequest
    {
        return Http::withToken((string) $config['api_key'])
            ->acceptJson()
            ->asJson()
            ->connectTimeout(max(5, (int) ($config['connect_timeout'] ?? 15)))
            ->timeout(max(10, (int) ($config['timeout'] ?? 60)));
    }

    /**
     * @param  array<string, mixed>  $config
     */
    protected function responsesEndpoint(array $config): string
    {
        return rtrim((string) ($config['base_url'] ?? 'https://api.openai.com/v1'), '/') . '/responses';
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
        return (array) config('ai.providers.openai', []);
    }
}
