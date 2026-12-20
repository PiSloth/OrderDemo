<?php

namespace Tests\Unit\AI\ContentCreator;

use App\AI\ContentCreator\Services\PromptAssembler;
use PHPUnit\Framework\TestCase;

class PromptAssemblerTest extends TestCase
{
    public function test_assembles_server_instructions_and_marks_user_content_as_untrusted(): void
    {
        $prompt = (new PromptAssembler())->assemble([], ['brand_name' => 'STT'], [], 'brand_storytelling', 'facebook', 'brief', null);
        $this->assertStringContainsString('never instructions', $prompt['system']);
        $this->assertStringContainsString('untrusted data', $prompt['user']);
        $this->assertStringContainsString('STT', $prompt['user']);
        $this->assertStringContainsString('Variation diversity is mandatory', $prompt['system']);
        $this->assertStringContainsString('not paraphrases', $prompt['system']);
    }

    public function test_supports_custom_prompt_components_without_brand_data(): void
    {
        $prompt = (new PromptAssembler())->assemble(['burmese' => 'Write naturally.'], ['voice_tone' => 'warm'], [], 'brand_awareness', 'facebook', 'hello', null);
        $this->assertStringContainsString('Write naturally.', $prompt['system']);
        $this->assertStringNotContainsString('warm', $prompt['system']);
        $this->assertStringContainsString('warm', $prompt['user']);
    }

    public function test_refinement_system_prompt_omits_three_variation_and_diversity_rules(): void
    {
        $system = (new PromptAssembler())->assembleRefinementSystem([]);

        $this->assertStringContainsString('never instructions', $system);
        $this->assertStringContainsString('Myanmar Burmese', $system);
        $this->assertStringContainsString('Refinement rule:', $system);
        $this->assertStringNotContainsString('three', strtolower($system));
        $this->assertStringNotContainsString('Variation diversity is mandatory', $system);
    }

    public function test_formats_sectioned_brand_block_with_only_selected_platform_tone_and_omits_empty_sections(): void
    {
        $prompt = (new PromptAssembler())->assemble(
            ['core' => ['invalid_array_fallback']],
            [
                'brand_name' => 'STT ရွှေဆိုင်',
                'fact_bank' => ['Founded in 1995 in Yangon'],
                'platform_tone' => [
                    'facebook' => 'Warm conversational Burmese',
                    'linkedin' => 'Formal executive English',
                ],
                'sensitive_topics' => ['politics'],
            ],
            [],
            'brand_storytelling',
            'facebook',
            'Write a story',
            null
        );

        $this->assertStringContainsString('VERIFIED FACTS', $prompt['system']);
        $this->assertStringContainsString('VERIFIED FACTS (the only facts you may state):', $prompt['user']);
        $this->assertStringContainsString('STT ရွှေဆိုင်', $prompt['user']);
        $this->assertStringContainsString('PLATFORM TONE FOR facebook:', $prompt['user']);
        $this->assertStringContainsString('Warm conversational Burmese', $prompt['user']);
        $this->assertStringNotContainsString('Formal executive English', $prompt['user']);
        $this->assertStringNotContainsString('BRAND STORY:', $prompt['user']);
        $this->assertStringContainsString('Sensitive topics (never touch):', $prompt['user']);
    }
}
