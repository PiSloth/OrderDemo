<?php

namespace App\AI\Services;

use App\AI\Contracts\AIProviderInterface;
use App\AI\DTOs\AIRequest;
use App\AI\DTOs\AIResponse;
use Illuminate\Support\Str;
use InvalidArgumentException;

class AIService
{
    public function __construct(
        protected AIProviderInterface $provider
    ) {}

    public function providerName(): string
    {
        return $this->provider->name();
    }

    public function defaultModel(): string
    {
        $provider = $this->provider->name();

        return (string) config("ai.providers.{$provider}.default_model", 'gpt-4.1-mini');
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function availableModels(): array
    {
        $models = (array) config('ai.models', []);
        $activeProvider = $this->providerName();
        $result = [];

        foreach ($models as $id => $meta) {
            if (! is_array($meta)) {
                continue;
            }

            $modelProvider = (string) ($meta['provider'] ?? $activeProvider);
            if ($modelProvider !== $activeProvider) {
                continue;
            }

            $result[] = [
                'id' => (string) $id,
                'provider' => $modelProvider,
                'label' => (string) ($meta['label'] ?? $id),
                'description' => (string) ($meta['description'] ?? ''),
                'pricing_available' => is_numeric($meta['input_per_million'] ?? null)
                    && is_numeric($meta['output_per_million'] ?? null),
                'currency' => (string) ($meta['currency'] ?? 'USD'),
            ];
        }

        return $result;
    }

    public function isAllowedModel(string $model): bool
    {
        $models = (array) config('ai.models', []);
        if (! array_key_exists($model, $models) || ! is_array($models[$model])) {
            return false;
        }

        $modelProvider = (string) ($models[$model]['provider'] ?? $this->providerName());

        return $modelProvider === $this->providerName();
    }

    public function resolveModel(?string $requestedModel): string
    {
        if ($requestedModel === null || trim($requestedModel) === '') {
            return $this->defaultModel();
        }

        $model = trim($requestedModel);
        if (! $this->isAllowedModel($model)) {
            throw new InvalidArgumentException("Unsupported AI model [{$model}].");
        }

        return $model;
    }

    /**
     * Build a normalized AIRequest with server-side system prompt.
     * Future RAG retrieval (app/AI/Retrieval/*) can enrich $messages / $contextMetadata here.
     *
     * @param  array<int, array{role: string, content: string}>  $messages
     * @param  array<string, mixed>  $contextMetadata
     */
    public function buildRequest(
        array $messages,
        ?string $model = null,
        ?string $userIdentifier = null,
        array $contextMetadata = []
    ): AIRequest {
        $resolvedModel = $this->resolveModel($model);
        $provider = $this->providerName();

        return new AIRequest(
            model: $resolvedModel,
            messages: $messages,
            systemPrompt: (string) config('ai.system_prompt'),
            maxOutputTokens: (int) config("ai.providers.{$provider}.max_output_tokens", 2048),
            userIdentifier: $userIdentifier,
            contextMetadata: $contextMetadata,
            requestId: Str::uuid()->toString(),
        );
    }

    public function generate(AIRequest $request): AIResponse
    {
        $trackedRequest = $this->withRequestId($request);
        $startedAt = microtime(true);
        $response = $this->provider->generate($trackedRequest);

        return $this->enrichResponse($response, $trackedRequest->requestId, $startedAt);
    }

    /**
     * @param  callable(string): void  $onDelta
     */
    public function stream(AIRequest $request, callable $onDelta): AIResponse
    {
        $trackedRequest = $this->withRequestId($request);
        $startedAt = microtime(true);
        $response = $this->provider->stream($trackedRequest, $onDelta);

        return $this->enrichResponse($response, $trackedRequest->requestId, $startedAt);
    }

    protected function withRequestId(AIRequest $request): AIRequest
    {
        if ($request->requestId !== null && $request->requestId !== '') {
            return $request;
        }

        return new AIRequest(
            model: $request->model,
            messages: $request->messages,
            systemPrompt: $request->systemPrompt,
            maxOutputTokens: $request->maxOutputTokens,
            userIdentifier: $request->userIdentifier,
            contextMetadata: $request->contextMetadata,
            promptCacheKey: $request->promptCacheKey,
            requestId: Str::uuid()->toString(),
            tools: $request->tools,
            inputItems: $request->inputItems,
            temperature: $request->temperature,
            responseFormat: $request->responseFormat,
            responseSchema: $request->responseSchema,
            responseSchemaName: $request->responseSchemaName,
        );
    }

    protected function enrichResponse(AIResponse $response, ?string $requestId, float $startedAt): AIResponse
    {
        $latencyMs = $response->latencyMs ?? (int) round((microtime(true) - $startedAt) * 1000);
        $resolvedRequestId = $response->requestId ?? $requestId;

        return new AIResponse(
            content: $response->content,
            provider: $response->provider,
            model: $response->model,
            providerResponseId: $response->providerResponseId,
            inputTokens: $response->inputTokens,
            outputTokens: $response->outputTokens,
            finishReason: $response->finishReason,
            metadata: $response->metadata,
            cancelled: $response->cancelled,
            cachedTokens: $response->cachedTokens,
            requestId: $resolvedRequestId,
            latencyMs: $latencyMs,
            toolCalls: $response->toolCalls,
        );
    }
}
