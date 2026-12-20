<?php

namespace Tests\Unit\AI\ContentCreator;

use App\AI\ContentCreator\Exceptions\ContentCreatorException;
use App\AI\ContentCreator\Services\BrandKnowledgeService;
use App\AI\ContentCreator\Services\ContentCreatorOrchestrator;
use App\AI\ContentCreator\Services\PromptAssembler;
use App\AI\ContentCreator\Services\PromptConfigurationService;
use App\AI\Services\AIService;
use App\AI\Services\AIUsageService;
use PHPUnit\Framework\TestCase;

class ContentCreatorOrchestratorTest extends TestCase
{
    private function makeOrchestrator(): ContentCreatorOrchestrator
    {
        return new ContentCreatorOrchestrator(
            $this->createMock(AIService::class),
            $this->createMock(AIUsageService::class),
            $this->createMock(BrandKnowledgeService::class),
            $this->createMock(PromptConfigurationService::class),
            new PromptAssembler(),
        );
    }

    public function test_extracts_json_from_markdown_code_fence(): void
    {
        $orch = $this->makeOrchestrator();
        $raw = "Here is the refined output:\n```json\n{\"headline\":\"Title\",\"body\":\"Refined body\"}\n```";

        $parsed = $orch->extractJsonObject($raw);

        $this->assertSame('Title', $parsed['headline']);
        $this->assertSame('Refined body', $parsed['body']);
    }

    public function test_parses_three_variations_from_fenced_json(): void
    {
        $orch = $this->makeOrchestrator();
        $payload = json_encode([
            'variations' => [
                ['headline' => 'H1', 'body' => 'B1'],
                ['headline' => 'H2', 'body' => 'B2'],
                ['headline' => 'H3', 'body' => 'B3'],
            ],
        ]);

        $items = $orch->parseVariations("```json\n{$payload}\n```");

        $this->assertCount(3, $items);
        $this->assertSame('B2', $items[1]['body']);
    }

    public function test_rejects_fewer_than_three_variations(): void
    {
        $orch = $this->makeOrchestrator();
        $this->expectException(ContentCreatorException::class);

        $orch->parseVariations(json_encode([
            'variations' => [
                ['headline' => 'H1', 'body' => 'B1'],
            ],
        ]));
    }

    public function test_computes_restricted_term_flags_across_headline_and_body(): void
    {
        $orch = $this->makeOrchestrator();
        $flags = $orch->computeFlags(
            'Guaranteed Best Gold',
            'ကျွန်တော်တို့၏ ဝန်ဆောင်မှုသည် အကောင်းဆုံးဖြစ်သည်။ politics discussion',
            [
                'brand_name' => 'STT Gold',
                'restricted_terms' => ['guaranteed', 'အကောင်းဆုံး', 'unused_term'],
                'sensitive_topics' => ['politics'],
            ],
        );

        $types = array_column($flags, 'type');
        $this->assertContains('restricted_term', $types);
        $this->assertContains('sensitive_topic', $types);
        $this->assertContains('brand_name_missing', $types);
        $this->assertCount(4, $flags);
    }

    public function test_brand_name_missing_flag_is_not_added_when_burmese_spelling_matches(): void
    {
        $orch = $this->makeOrchestrator();
        $flags = $orch->computeFlags(
            'အက်စ်တီတီ ရွှေဆိုင်',
            'ယုံကြည်စိတ်ချရသော လက်ရာ',
            [
                'brand_name' => 'STT Gold',
                'brand_name_spelling' => 'STT Gold / အက်စ်တီတီ ရွှေဆိုင်',
            ],
        );

        $this->assertSame([], $flags);
    }
}
