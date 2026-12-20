<?php

namespace App\AI\DTOs;

final readonly class AIRequest
{
    /**
     * @param  array<int, array{role: string, content: string}>  $messages
     * @param  array<string, mixed>  $contextMetadata  Extensible metadata for future RAG context/citations.
     * @param  array<string, mixed>|null  $responseSchema  JSON Schema when responseFormat is 'json_schema'.
     */
    public function __construct(
        public string $model,
        public array $messages,
        public ?string $systemPrompt = null,
        public ?int $maxOutputTokens = null,
        public ?string $userIdentifier = null,
        public array $contextMetadata = [],
        public ?string $promptCacheKey = null,
        public ?string $requestId = null,
        public array $tools = [],
        public array $inputItems = [],
        public ?float $temperature = null,
        public ?string $responseFormat = null,
        public ?array $responseSchema = null,
        public ?string $responseSchemaName = null,
    ) {}
}
