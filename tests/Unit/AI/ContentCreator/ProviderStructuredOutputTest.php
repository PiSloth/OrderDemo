<?php

namespace Tests\Unit\AI\ContentCreator;

use App\AI\ContentCreator\Services\ContentCreatorOrchestrator;
use App\AI\DTOs\AIRequest;
use App\AI\Providers\GeminiProvider;
use App\AI\Providers\OpenAIProvider;
use PHPUnit\Framework\TestCase;
use ReflectionMethod;

class ProviderStructuredOutputTest extends TestCase
{
    public function test_openai_provider_includes_temperature_and_strict_json_schema_when_provided(): void
    {
        $provider = new OpenAIProvider;
        $method = new ReflectionMethod(OpenAIProvider::class, 'buildPayload');
        $method->setAccessible(true);

        $request = new AIRequest(
            model: 'gpt-4.1',
            messages: [['role' => 'user', 'content' => 'Brief']],
            systemPrompt: 'System rules',
            maxOutputTokens: 6500,
            temperature: 0.85,
            responseFormat: 'json_schema',
            responseSchema: ContentCreatorOrchestrator::VARIATIONS_SCHEMA,
            responseSchemaName: 'content_creator_variations',
        );

        $payload = $method->invoke($provider, $request, false, ['max_output_tokens' => 2048]);

        $this->assertSame('System rules', $payload['instructions']);
        $this->assertSame(0.85, $payload['temperature']);
        $this->assertSame(6500, $payload['max_output_tokens']);
        $this->assertSame('json_schema', $payload['text']['format']['type']);
        $this->assertSame('content_creator_variations', $payload['text']['format']['name']);
        $this->assertTrue($payload['text']['format']['strict']);
        $this->assertSame(ContentCreatorOrchestrator::VARIATIONS_SCHEMA, $payload['text']['format']['schema']);
    }

    public function test_openai_provider_omits_optional_fields_when_null(): void
    {
        $provider = new OpenAIProvider;
        $method = new ReflectionMethod(OpenAIProvider::class, 'buildPayload');
        $method->setAccessible(true);

        $request = new AIRequest(
            model: 'gpt-4.1-mini',
            messages: [['role' => 'user', 'content' => 'Hello']],
            systemPrompt: 'Chat system',
        );

        $payload = $method->invoke($provider, $request, false, ['max_output_tokens' => 2048]);

        $this->assertArrayNotHasKey('temperature', $payload);
        $this->assertArrayNotHasKey('text', $payload);
    }

    public function test_gemini_provider_includes_temperature_mime_type_and_normalized_schema(): void
    {
        $provider = new GeminiProvider;
        $method = new ReflectionMethod(GeminiProvider::class, 'buildPayload');
        $method->setAccessible(true);

        $request = new AIRequest(
            model: 'gemini-3.5-flash',
            messages: [['role' => 'user', 'content' => 'Brief']],
            systemPrompt: 'System rules',
            maxOutputTokens: 6500,
            temperature: 0.85,
            responseFormat: 'json_schema',
            responseSchema: ContentCreatorOrchestrator::VARIATIONS_SCHEMA,
            responseSchemaName: 'content_creator_variations',
        );

        $payload = $method->invoke($provider, $request, ['max_output_tokens' => 2048]);

        $this->assertSame('System rules', $payload['systemInstruction']['parts'][0]['text']);
        $this->assertSame(0.85, $payload['generationConfig']['temperature']);
        $this->assertSame(6500, $payload['generationConfig']['maxOutputTokens']);
        $this->assertSame('application/json', $payload['generationConfig']['responseMimeType']);

        $schema = $payload['generationConfig']['responseSchema'];
        $this->assertArrayNotHasKey('additionalProperties', $schema);
        $itemProps = $schema['properties']['variations']['items']['properties'];
        $this->assertArrayNotHasKey('additionalProperties', $schema['properties']['variations']['items']);
        $this->assertSame('string', $itemProps['headline']['type']);
        $this->assertTrue($itemProps['headline']['nullable']);
        $this->assertSame('string', $itemProps['body']['type']);
    }

    public function test_gemini_provider_omits_optional_fields_when_null(): void
    {
        $provider = new GeminiProvider;
        $method = new ReflectionMethod(GeminiProvider::class, 'buildPayload');
        $method->setAccessible(true);

        $request = new AIRequest(
            model: 'gemini-3.5-flash-lite',
            messages: [['role' => 'user', 'content' => 'Hello']],
            systemPrompt: 'Chat system',
        );

        $payload = $method->invoke($provider, $request, ['max_output_tokens' => 2048]);

        $this->assertArrayNotHasKey('temperature', $payload['generationConfig']);
        $this->assertArrayNotHasKey('responseMimeType', $payload['generationConfig']);
        $this->assertArrayNotHasKey('responseSchema', $payload['generationConfig']);
    }
}
