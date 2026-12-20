<?php

namespace Tests\Feature\AI;

use App\AI\ContentCreator\Services\BrandKnowledgeService;
use App\AI\ContentCreator\Services\ContentCreatorOrchestrator;
use App\AI\ContentCreator\Services\PromptConfigurationService;
use App\AI\Contracts\AIProviderInterface;
use App\AI\DTOs\AIRequest;
use App\AI\DTOs\AIResponse;
use App\AI\Exceptions\AIProviderException;
use App\AI\Services\AISettingsService;
use App\Models\AI\AIUsageLog;
use App\Models\AI\BrandReferenceExample;
use App\Models\AI\ContentCreatorGeneration;
use App\Models\AI\ContentCreatorVariation;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class ContentCreatorApiTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
    }

    private function createTestUser(bool $grantManager = false): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'suspended' => false,
        ]);

        Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);
        $user->givePermissionTo('ai.access');

        if ($grantManager) {
            Permission::firstOrCreate(['name' => 'ai.content_creator.manage', 'guard_name' => 'web']);
            $user->givePermissionTo('ai.content_creator.manage');
        }

        return $user;
    }

    private function publishBrandAndPrompts(User $user, array $brandOverrides = []): void
    {
        $brandService = app(BrandKnowledgeService::class);
        $brandService->saveDraft(array_merge([
            'brand_name' => 'STT Gold & Jewelry',
            'identity' => 'Trusted Myanmar craftsmanship.',
            'restricted_terms' => ['guaranteed'],
        ], $brandOverrides), $user->id);
        $brandService->publish($user->id);

        $promptService = app(PromptConfigurationService::class);
        $promptService->publish($user->id);
    }

    private function bindMockProvider(callable $onGenerate): void
    {
        $provider = new class($onGenerate) implements AIProviderInterface
        {
            public function __construct(private $callback) {}

            public function name(): string
            {
                return 'openai';
            }

            public function generate(AIRequest $request): AIResponse
            {
                return ($this->callback)($request);
            }

            public function stream(AIRequest $request, callable $onChunk): AIResponse
            {
                return ($this->callback)($request);
            }
        };

        $this->app->instance(AIProviderInterface::class, $provider);
    }

    private function sampleThreeVariationsJson(): string
    {
        return json_encode([
            'variations' => [
                ['headline' => 'Headline One', 'body' => 'Body content one.'],
                ['headline' => 'Headline Two', 'body' => 'Body content two.'],
                ['headline' => 'Headline Three', 'body' => 'Body content three.'],
            ],
        ], JSON_UNESCAPED_UNICODE);
    }

    public function test_other_user_cannot_show_update_or_refine_another_users_generation(): void
    {
        $owner = $this->createTestUser();
        $other = $this->createTestUser();
        $this->publishBrandAndPrompts($owner);

        $this->bindMockProvider(fn () => new AIResponse(
            content: $this->sampleThreeVariationsJson(),
            provider: 'openai',
            model: 'gpt-4.1-mini',
            inputTokens: 100,
            outputTokens: 120,
        ));

        Sanctum::actingAs($owner);
        $created = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Share our brand heritage story.',
        ])->assertCreated();

        $uuid = $created->json('uuid');
        $variationId = $created->json('variations.0.id');

        Sanctum::actingAs($other);

        $this->getJson("/api/v1/ai/content-creator/generations/{$uuid}")
            ->assertNotFound();

        $this->putJson("/api/v1/ai/content-creator/variations/{$variationId}", [
            'headline' => 'Hijacked',
            'body' => 'Hijacked body',
        ])->assertNotFound();

        $this->postJson("/api/v1/ai/content-creator/variations/{$variationId}/refine", [
            'instruction' => 'Make shorter',
        ])->assertNotFound();
    }

    public function test_admin_endpoints_return_403_for_non_managers_and_succeed_for_managers(): void
    {
        $regularUser = $this->createTestUser(false);
        $manager = $this->createTestUser(true);

        Sanctum::actingAs($regularUser);
        $this->getJson('/api/v1/ai/content-creator/admin/brand')->assertForbidden();
        $this->putJson('/api/v1/ai/content-creator/admin/brand/draft', ['data' => ['brand_name' => 'X']])->assertForbidden();
        $this->postJson('/api/v1/ai/content-creator/admin/prompts/publish')->assertForbidden();
        $this->getJson('/api/v1/ai/content-creator/admin/references')->assertForbidden();

        Sanctum::actingAs($manager);
        $this->getJson('/api/v1/ai/content-creator/admin/brand')->assertOk();
        $this->getJson('/api/v1/ai/content-creator/admin/prompts')->assertOk();
        $this->getJson('/api/v1/ai/content-creator/admin/references')->assertOk();
    }

    public function test_assembled_prompt_is_hidden_from_generation_and_show_responses(): void
    {
        $user = $this->createTestUser();
        $this->publishBrandAndPrompts($user);

        $this->bindMockProvider(fn () => new AIResponse(
            content: $this->sampleThreeVariationsJson(),
            provider: 'openai',
            model: 'gpt-4.1-mini',
            inputTokens: 100,
            outputTokens: 120,
        ));

        Sanctum::actingAs($user);

        $createRes = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_awareness',
            'platform' => 'facebook',
            'brief' => 'Introduce our craftsmanship.',
        ])->assertCreated();

        $this->assertArrayNotHasKey('assembled_prompt', $createRes->json());

        $uuid = $createRes->json('uuid');
        $showRes = $this->getJson("/api/v1/ai/content-creator/generations/{$uuid}")->assertOk();
        $this->assertArrayNotHasKey('assembled_prompt', $showRes->json());
    }

    public function test_generation_failure_marks_generation_failed_and_logs_usage_failure(): void
    {
        $user = $this->createTestUser();
        $this->publishBrandAndPrompts($user);

        $this->bindMockProvider(function () {
            throw AIProviderException::providerUnavailable();
        });

        Sanctum::actingAs($user);

        $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_trust',
            'platform' => 'facebook',
            'brief' => 'Highlight our trust and transparency.',
        ])->assertStatus(502)
            ->assertJsonPath('error_code', AIProviderException::CODE_PROVIDER_UNAVAILABLE);

        $generation = ContentCreatorGeneration::where('user_id', $user->id)->latest('id')->first();
        $this->assertNotNull($generation);
        $this->assertSame('failed', $generation->status);
        $this->assertSame(AIProviderException::CODE_PROVIDER_UNAVAILABLE, $generation->error_code);

        $usageLog = AIUsageLog::where('content_creator_generation_id', $generation->id)->first();
        $this->assertNotNull($usageLog);
        $this->assertSame(AIUsageLog::STATUS_FAILED, $usageLog->request_status);
        $this->assertSame(AIProviderException::CODE_PROVIDER_UNAVAILABLE, $usageLog->error_code);
    }

    public function test_usage_limit_exceeded_returns_429_on_generate_refine_and_prompt_test(): void
    {
        $manager = $this->createTestUser(true);
        $this->publishBrandAndPrompts($manager);

        // Configure a low daily token limit and record usage exceeding it
        app(AISettingsService::class)->update(['daily_token_limit_per_user' => 100], $manager);

        AIUsageLog::create([
            'user_id' => $manager->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'input_tokens' => 80,
            'output_tokens' => 50,
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
        ]);

        // Seed an existing generation/variation for refine test
        $gen = ContentCreatorGeneration::create([
            'uuid' => (string) \Illuminate\Support\Str::uuid(),
            'user_id' => $manager->id,
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Existing brief',
            'status' => 'completed',
            'assembled_prompt' => ['system' => 'sys', 'user' => 'usr'],
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
        ]);
        $variation = ContentCreatorVariation::create([
            'generation_id' => $gen->id,
            'ordinal' => 1,
            'headline' => 'Old headline',
            'body' => 'Old body',
        ]);

        Sanctum::actingAs($manager);

        $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Test over limit',
        ])->assertStatus(429)
            ->assertJsonPath('error_code', AIProviderException::CODE_USAGE_LIMIT);

        $this->postJson("/api/v1/ai/content-creator/variations/{$variation->id}/refine", [
            'instruction' => 'Make shorter',
        ])->assertStatus(429)
            ->assertJsonPath('error_code', AIProviderException::CODE_USAGE_LIMIT);

        $this->postJson('/api/v1/ai/content-creator/admin/prompts/test', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Test prompt over limit',
        ])->assertStatus(429)
            ->assertJsonPath('error_code', AIProviderException::CODE_USAGE_LIMIT);
    }

    public function test_reference_ranking_boosts_matching_content_type_category_and_excludes_product_or_promo(): void
    {
        $user = $this->createTestUser();

        BrandReferenceExample::query()->delete();

        BrandReferenceExample::create([
            'title' => 'General Voice Sample',
            'category' => 'brand_voice',
            'platform' => 'facebook',
            'content' => 'Warm friendly style example.',
            'approved' => true,
            'created_by' => $user->id,
        ]);

        BrandReferenceExample::create([
            'title' => 'Heritage Story Sample',
            'category' => 'brand_story',
            'platform' => 'facebook',
            'content' => 'Crafted across generations.',
            'approved' => true,
            'created_by' => $user->id,
        ]);

        BrandReferenceExample::create([
            'title' => 'Core Values Message',
            'category' => 'brand_message',
            'platform' => 'facebook',
            'content' => 'Honesty and precision in every piece.',
            'approved' => true,
            'created_by' => $user->id,
        ]);

        BrandReferenceExample::create([
            'title' => 'Promo Discount Offer',
            'category' => 'promotion_offer',
            'platform' => 'facebook',
            'content' => '50 percent off gold rings today.',
            'approved' => true,
            'created_by' => $user->id,
        ]);

        $orchestrator = app(ContentCreatorOrchestrator::class);

        $storyRefs = $orchestrator->retrieveReferences('xyz unrelated brief', 'brand_storytelling', 'facebook');
        $this->assertNotEmpty($storyRefs);
        $this->assertSame('Heritage Story Sample', $storyRefs[0]['title']);
        $this->assertNotContains('Promo Discount Offer', array_column($storyRefs, 'title'));

        $valuesRefs = $orchestrator->retrieveReferences('xyz unrelated brief', 'brand_values', 'facebook');
        $this->assertNotEmpty($valuesRefs);
        $this->assertSame('Core Values Message', $valuesRefs[0]['title']);
    }

    public function test_refine_prompt_omits_three_variation_instructions_and_includes_brand_knowledge(): void
    {
        $user = $this->createTestUser();
        $this->publishBrandAndPrompts($user, [
            'brand_name' => 'STT Signature Brand',
            'restricted_terms' => ['forbidden_word'],
        ]);

        /** @var AIRequest|null $capturedRefineRequest */
        $capturedRefineRequest = null;
        $callCount = 0;

        $this->bindMockProvider(function (AIRequest $request) use (&$capturedRefineRequest, &$callCount) {
            $callCount++;
            if ($callCount === 1) {
                return new AIResponse(
                    content: $this->sampleThreeVariationsJson(),
                    provider: 'openai',
                    model: 'gpt-4.1-mini',
                    inputTokens: 100,
                    outputTokens: 120,
                );
            }

            $capturedRefineRequest = $request;

            return new AIResponse(
                content: json_encode(['headline' => 'Refined Headline', 'body' => 'Refined body text.']),
                provider: 'openai',
                model: 'gpt-4.1-mini',
                inputTokens: 80,
                outputTokens: 60,
            );
        });

        Sanctum::actingAs($user);

        $created = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Tell our brand story.',
        ])->assertCreated();

        $variationId = $created->json('variations.0.id');

        $this->postJson("/api/v1/ai/content-creator/variations/{$variationId}/refine", [
            'instruction' => 'Make it warmer and shorter.',
        ])->assertOk()
            ->assertJsonPath('headline', 'Refined Headline')
            ->assertJsonPath('body', 'Refined body text.');

        $this->assertNotNull($capturedRefineRequest);
        $this->assertStringNotContainsString('three', strtolower($capturedRefineRequest->systemPrompt));
        $this->assertStringNotContainsString('Variation diversity is mandatory', $capturedRefineRequest->systemPrompt);
        $this->assertStringContainsString('Refinement rule:', $capturedRefineRequest->systemPrompt);
        $this->assertStringContainsString('STT Signature Brand', $capturedRefineRequest->messages[0]['content']);
    }

    public function test_generate_returns_422_when_brand_or_prompts_are_unpublished(): void
    {
        $user = $this->createTestUser();
        \App\Models\AI\BrandKnowledge::query()->update(['published_version_id' => null]);

        Sanctum::actingAs($user);

        $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Test unpublished brand.',
        ])->assertStatus(422);
    }

    public function test_happy_path_creates_three_variations_links_usage_log_and_omits_prompt_in_history(): void
    {
        $user = $this->createTestUser();
        $this->publishBrandAndPrompts($user, [
            'brand_name' => 'STT Gold',
            'restricted_terms' => ['guaranteed'],
            'sensitive_topics' => ['politics'],
        ]);

        $this->bindMockProvider(fn () => new AIResponse(
            content: json_encode([
                'variations' => [
                    ['headline' => 'STT Gold Story', 'body' => 'Clean craftsmanship story.'],
                    ['headline' => 'Guaranteed Offer', 'body' => 'Touches politics without brand.'],
                    ['headline' => 'STT Gold Values', 'body' => 'Honesty and care.'],
                ],
            ]),
            provider: 'openai',
            model: 'gpt-4.1-mini',
            inputTokens: 120,
            outputTokens: 200,
        ));

        Sanctum::actingAs($user);

        $res = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Share our brand story.',
        ])->assertCreated();

        $res->assertJsonPath('status', 'completed');
        $this->assertCount(3, $res->json('variations'));

        $v2Flags = array_column($res->json('variations.1.validation_flags'), 'type');
        $this->assertContains('restricted_term', $v2Flags);
        $this->assertContains('sensitive_topic', $v2Flags);
        $this->assertContains('brand_name_missing', $v2Flags);

        $genId = $res->json('id');
        $this->assertDatabaseHas('ai_usage_logs', [
            'content_creator_generation_id' => $genId,
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
        ]);

        $historyRes = $this->getJson('/api/v1/ai/content-creator/generations')->assertOk();
        $this->assertArrayNotHasKey('assembled_prompt', $historyRes->json('data.0'));

        // Verify saved into normal ai_conversations & ai_messages and synced on variation edit
        $convUuid = $res->json('conversation.uuid');
        $this->assertNotEmpty($convUuid);
        $this->assertSame('content_creator', $res->json('assistant_message.metadata.mode'));
        $this->assertCount(3, $res->json('assistant_message.metadata.variations'));

        $firstVarId = $res->json('variations.0.id');
        $this->putJson("/api/v1/ai/content-creator/variations/{$firstVarId}", [
            'headline' => 'Updated Headline',
            'body' => 'Updated STT Gold body.',
        ])->assertOk();

        $convRes = $this->getJson("/api/v1/ai/conversations/{$convUuid}")->assertOk();
        $messages = $convRes->json('data.messages');
        $this->assertCount(2, $messages);
        $this->assertSame('Updated Headline', $messages[1]['metadata']['variations'][0]['headline']);
    }

    public function test_invalid_ai_output_with_two_variations_returns_422_and_marks_generation_failed(): void
    {
        $user = $this->createTestUser();
        $this->publishBrandAndPrompts($user);

        $this->bindMockProvider(fn () => new AIResponse(
            content: json_encode([
                'variations' => [
                    ['headline' => 'One', 'body' => 'Body one'],
                    ['headline' => 'Two', 'body' => 'Body two'],
                ],
            ]),
            provider: 'openai',
            model: 'gpt-4.1-mini',
            inputTokens: 90,
            outputTokens: 80,
        ));

        Sanctum::actingAs($user);

        $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_awareness',
            'platform' => 'facebook',
            'brief' => 'Invalid output test',
        ])->assertStatus(422);

        $generation = ContentCreatorGeneration::where('user_id', $user->id)->latest('id')->first();
        $this->assertSame('failed', $generation->status);
    }

    public function test_admin_validation_rejects_array_for_prompt_string_and_empty_brand_publish(): void
    {
        $manager = $this->createTestUser(true);
        Sanctum::actingAs($manager);

        $this->putJson('/api/v1/ai/content-creator/admin/prompts/draft', [
            'components' => ['core' => ['x']],
        ])->assertStatus(422);

        $this->putJson('/api/v1/ai/content-creator/admin/brand/draft', [
            'data' => ['brand_name' => ''],
        ])->assertOk();

        $this->postJson('/api/v1/ai/content-creator/admin/brand/publish')
            ->assertStatus(422);

        $this->postJson('/api/v1/ai/content-creator/admin/brand/versions/not-a-number/restore')
            ->assertNotFound();
    }

    public function test_backward_compatibility_with_legacy_brand_version_without_new_fields(): void
    {
        $user = $this->createTestUser();
        $brandService = app(BrandKnowledgeService::class);
        $brandService->saveDraft([
            'brand_name' => 'Legacy Brand',
            'identity' => 'Original identity only.',
        ], $user->id);
        $brandService->publish($user->id);
        app(PromptConfigurationService::class)->publish($user->id);

        $this->bindMockProvider(fn () => new AIResponse(
            content: $this->sampleThreeVariationsJson(),
            provider: 'openai',
            model: 'gpt-4.1-mini',
            inputTokens: 100,
            outputTokens: 120,
        ));

        Sanctum::actingAs($user);

        $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_introduction',
            'platform' => 'instagram',
            'brief' => 'Introduce our legacy brand.',
        ])->assertCreated()
            ->assertJsonPath('status', 'completed');
    }

    public function test_manager_can_promote_variation_to_draft_reference_and_stale_command_marks_old_processing_failed(): void
    {
        $manager = $this->createTestUser(true);
        $regular = $this->createTestUser(false);
        $this->publishBrandAndPrompts($manager);

        $this->bindMockProvider(fn () => new AIResponse(
            content: $this->sampleThreeVariationsJson(),
            provider: 'openai',
            model: 'gpt-4.1-mini',
            inputTokens: 100,
            outputTokens: 120,
        ));

        Sanctum::actingAs($manager);
        $created = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Promote test.',
        ])->assertCreated();

        $variationId = $created->json('variations.0.id');

        Sanctum::actingAs($regular);
        $this->postJson("/api/v1/ai/content-creator/admin/variations/{$variationId}/promote")
            ->assertForbidden();

        Sanctum::actingAs($manager);
        $promoteRes = $this->postJson("/api/v1/ai/content-creator/admin/variations/{$variationId}/promote", [
            'category' => 'brand_story',
        ])->assertCreated();

        $promoteRes->assertJsonPath('approved', false)
            ->assertJsonPath('category', 'brand_story')
            ->assertJsonPath('platform', 'facebook');

        // Create a stale processing generation older than 10 minutes
        $stale = ContentCreatorGeneration::create([
            'uuid' => (string) \Illuminate\Support\Str::uuid(),
            'user_id' => $manager->id,
            'content_type' => 'brand_awareness',
            'platform' => 'facebook',
            'brief' => 'Stuck job',
            'status' => 'processing',
            'assembled_prompt' => ['system' => 's', 'user' => 'u'],
        ]);
        ContentCreatorGeneration::where('id', $stale->id)->update(['created_at' => now()->subMinutes(15)]);

        $this->artisan('content-creator:fail-stale')->assertSuccessful();

        $stale->refresh();
        $this->assertSame('failed', $stale->status);
        $this->assertSame('timeout_stale', $stale->error_code);
    }

    public function test_generate_and_refine_send_dedicated_model_temperature_tokens_and_json_schema(): void
    {
        $user = $this->createTestUser();
        $this->publishBrandAndPrompts($user);

        /** @var array<int, AIRequest> $captured */
        $captured = [];
        $this->bindMockProvider(function (AIRequest $request) use (&$captured) {
            $captured[] = $request;
            if (count($captured) === 1) {
                return new AIResponse(
                    content: $this->sampleThreeVariationsJson(),
                    provider: 'openai',
                    model: $request->model,
                    inputTokens: 100,
                    outputTokens: 150,
                );
            }

            return new AIResponse(
                content: json_encode(['headline' => 'Refined', 'body' => 'Refined body']),
                provider: 'openai',
                model: $request->model,
                inputTokens: 60,
                outputTokens: 80,
            );
        });

        Sanctum::actingAs($user);

        $created = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_storytelling',
            'platform' => 'facebook',
            'brief' => 'Test dedicated model parameters.',
        ])->assertCreated();

        $variationId = $created->json('variations.0.id');

        $this->postJson("/api/v1/ai/content-creator/variations/{$variationId}/refine", [
            'instruction' => 'Shorter please.',
        ])->assertOk();

        $this->assertCount(2, $captured);

        // Generate assertions
        $this->assertSame('gpt-4.1', $captured[0]->model);
        $this->assertSame(0.85, $captured[0]->temperature);
        $this->assertSame(6500, $captured[0]->maxOutputTokens);
        $this->assertSame('json_schema', $captured[0]->responseFormat);
        $this->assertSame(ContentCreatorOrchestrator::VARIATIONS_SCHEMA, $captured[0]->responseSchema);

        // Refine assertions
        $this->assertSame('gpt-4.1', $captured[1]->model);
        $this->assertSame(0.5, $captured[1]->temperature);
        $this->assertSame(3000, $captured[1]->maxOutputTokens);
        $this->assertSame('json_schema', $captured[1]->responseFormat);
        $this->assertSame(ContentCreatorOrchestrator::SINGLE_VARIATION_SCHEMA, $captured[1]->responseSchema);
    }

    public function test_prompt_test_accepts_allowed_model_override_and_rejects_disallowed_model(): void
    {
        $manager = $this->createTestUser(true);
        $this->publishBrandAndPrompts($manager);

        /** @var AIRequest|null $capturedRequest */
        $capturedRequest = null;
        $this->bindMockProvider(function (AIRequest $request) use (&$capturedRequest) {
            $capturedRequest = $request;

            return new AIResponse(
                content: $this->sampleThreeVariationsJson(),
                provider: 'openai',
                model: $request->model,
                inputTokens: 100,
                outputTokens: 120,
            );
        });

        Sanctum::actingAs($manager);

        $this->postJson('/api/v1/ai/content-creator/admin/prompts/test', [
            'content_type' => 'brand_awareness',
            'platform' => 'facebook',
            'brief' => 'Test disallowed model',
            'model' => 'nonexistent-model-xyz',
        ])->assertStatus(422);

        $this->postJson('/api/v1/ai/content-creator/admin/prompts/test', [
            'content_type' => 'brand_awareness',
            'platform' => 'facebook',
            'brief' => 'Test allowed model override',
            'model' => 'gpt-4.1-mini',
        ])->assertOk()
            ->assertJsonPath('model', 'gpt-4.1-mini')
            ->assertJsonStructure(['provider_payloads' => ['openai', 'gemini']]);

        $this->assertNotNull($capturedRequest);
        $this->assertSame('gpt-4.1-mini', $capturedRequest->model);
        $this->assertSame('json_schema', $capturedRequest->responseFormat);
        $this->assertSame(6500, $capturedRequest->maxOutputTokens);
    }

    public function test_generation_prompt_endpoint_is_manager_only_and_returns_openai_and_gemini_payloads(): void
    {
        $manager = $this->createTestUser(true);
        $regular = $this->createTestUser(false);
        $this->publishBrandAndPrompts($manager);

        $this->bindMockProvider(fn (AIRequest $request) => new AIResponse(
            content: $this->sampleThreeVariationsJson(),
            provider: 'openai',
            model: $request->model,
            inputTokens: 100,
            outputTokens: 120,
        ));

        Sanctum::actingAs($manager);
        $created = $this->postJson('/api/v1/ai/content-creator/generations', [
            'content_type' => 'brand_trust',
            'platform' => 'facebook',
            'brief' => 'Test API prompt inspector endpoint.',
        ])->assertCreated();

        $uuid = $created->json('uuid');

        Sanctum::actingAs($regular);
        $this->getJson("/api/v1/ai/content-creator/admin/generations/{$uuid}/prompt")
            ->assertForbidden();

        Sanctum::actingAs($manager);
        $res = $this->getJson("/api/v1/ai/content-creator/admin/generations/{$uuid}/prompt")
            ->assertOk()
            ->assertJsonStructure([
                'uuid',
                'provider',
                'model',
                'system',
                'user',
                'provider_payloads' => [
                    'openai' => ['endpoint', 'model', 'instructions', 'input', 'text'],
                    'gemini' => ['endpoint', 'model', 'systemInstruction', 'contents', 'generationConfig'],
                ],
            ]);

        $this->assertSame($res->json('system'), $res->json('provider_payloads.openai.instructions'));
        $this->assertSame($res->json('system'), $res->json('provider_payloads.gemini.systemInstruction.parts.0.text'));
        $this->assertSame('application/json', $res->json('provider_payloads.gemini.generationConfig.responseMimeType'));
    }
}
