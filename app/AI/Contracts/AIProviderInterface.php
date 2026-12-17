<?php

namespace App\AI\Contracts;

use App\AI\DTOs\AIRequest;
use App\AI\DTOs\AIResponse;

interface AIProviderInterface
{
    /**
     * Unique provider identifier (e.g. "openai").
     */
    public function name(): string;

    /**
     * Execute a synchronous (non-streaming) text completion request.
     */
    public function generate(AIRequest $request): AIResponse;

    /**
     * Execute a streaming completion request, invoking $onDelta(string $chunk)
     * as text tokens arrive, and returning the final assembled AIResponse.
     *
     * @param  callable(string): void  $onDelta
     */
    public function stream(AIRequest $request, callable $onDelta): AIResponse;
}
