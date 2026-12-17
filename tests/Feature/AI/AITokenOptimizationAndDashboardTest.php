<?php

namespace Tests\Feature\AI;

use App\AI\Services\AISettingsService;
use App\AI\Services\ModelRouterService;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\AIUsageLog;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AITokenOptimizationAndDashboardTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-opt-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);

        app(AISettingsService::class)->flushCache();
    }

    private function createTestUser(array $overrides = []): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $department = Department::firstOrCreate(['name' => 'Operations']);

        $user = User::factory()->create(array_merge([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $department->id,
            'suspended' => false,
        ], $overrides));

        Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);
        $user->givePermissionTo('ai.access');

        return $user;
    }

    public function test_rolling_summarization_triggers_and_sends_summary_plus_recent_window(): void
    {
        $user = $this->createTestUser();
        Sanctum::actingAs($user);

        app(AISettingsService::class)->update([
            'recent_message_window' => 2,
            'summary_trigger_messages' => 4,
            'auto_model_routing_enabled' => false,
            'prompt_caching_enabled' => true,
            'enabled_datasets' => [],
        ], $user);

        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'title' => 'Long Thread',
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        // Seed 4 prior completed messages so adding 1 more exceeds trigger (4)
        for ($i = 1; $i <= 4; $i++) {
            AIMessage::create([
                'conversation_id' => $conversation->id,
                'role' => $i % 2 === 1 ? AIMessage::ROLE_USER : AIMessage::ROLE_ASSISTANT,
                'content' => "Historical message #{$i} with order ID ORD-100{$i}",
                'status' => AIMessage::STATUS_COMPLETED,
            ]);
        }

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::sequence()
                // 1st call: rolling summarizer
                ->push([
                    'id' => 'resp_sum_1',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => '- Discussed orders ORD-1001 through ORD-1003.',
                    'usage' => ['input_tokens' => 120, 'output_tokens' => 20],
                ], 200)
                // 2nd call: actual assistant reply with cached tokens
                ->push([
                    'id' => 'resp_main_1',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => 'Based on the summary, ORD-1001 is tracked.',
                    'usage' => [
                        'input_tokens' => 100,
                        'output_tokens' => 15,
                        'input_tokens_details' => ['cached_tokens' => 60],
                    ],
                ], 200),
        ]);

        $res = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'What was the first order?',
        ]);

        $res->assertCreated()
            ->assertJsonPath('data.assistant_message.cached_tokens', 60);

        $conversation->refresh();
        $this->assertNotNull($conversation->context_summary);
        $this->assertStringContainsString('ORD-1001', $conversation->context_summary);
        $this->assertNotNull($conversation->summarized_until_message_id);

        // Verify the main turn sent only the recent window (2 messages), summary in instructions, and prompt_cache_key
        Http::assertSent(function (HttpClientRequest $request) {
            return ($request['model'] ?? '') === 'gpt-4.1-mini'
                && count($request['input'] ?? []) === 2
                && str_contains((string) ($request['instructions'] ?? ''), 'ORD-1001')
                && ! empty($request['prompt_cache_key']);
        });

        $this->assertDatabaseHas('ai_usage_logs', [
            'conversation_id' => $conversation->id,
            'cached_tokens' => 60,
        ]);
    }

    public function test_input_token_limit_is_enforced_without_silent_truncation(): void
    {
        $user = $this->createTestUser();
        Sanctum::actingAs($user);

        app(AISettingsService::class)->update([
            'max_input_tokens' => 500,
        ], $user);

        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        Http::fake();

        // ~3000 chars => ~857 tokens > 500 max_input_tokens
        $res = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => str_repeat('important business data ', 120),
        ]);

        $res->assertStatus(422)
            ->assertJsonPath('error_code', 'input_token_limit_exceeded');

        Http::assertNothingSent();
    }

    public function test_model_router_selects_model_by_complexity(): void
    {
        $user = $this->createTestUser();
        app(AISettingsService::class)->update([
            'auto_model_routing_enabled' => true,
            'simple_task_model' => 'gpt-4.1-nano',
            'complex_task_model' => 'gpt-4.1',
        ], $user);

        $router = app(ModelRouterService::class);

        $simple = $router->selectModel('auto', 'gpt-4.1-mini', 'Hi, what time is it?', 1);
        $this->assertSame('gpt-4.1-nano', $simple['model']);
        $this->assertSame('simple', $simple['complexity']);

        $complex = $router->selectModel(
            'auto',
            'gpt-4.1-mini',
            'Please perform a step-by-step financial budget analysis and SQL query comparison for Q4.',
            4
        );
        $this->assertSame('gpt-4.1', $complex['model']);
        $this->assertSame('complex', $complex['complexity']);

        // Explicit manual model always honored
        $manual = $router->selectModel('gpt-4o-mini', 'gpt-4.1-mini', 'Hi', 1);
        $this->assertSame('gpt-4o-mini', $manual['model']);
        $this->assertFalse($manual['routed_automatically']);
    }

    public function test_daily_user_token_limit_blocks_excess_usage(): void
    {
        $user = $this->createTestUser();
        Sanctum::actingAs($user);

        app(AISettingsService::class)->update([
            'daily_token_limit_per_user' => 1000,
        ], $user);

        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        AIUsageLog::create([
            'user_id' => $user->id,
            'conversation_id' => $conversation->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'input_tokens' => 700,
            'output_tokens' => 400,
            'cached_tokens' => 0,
            'currency' => 'USD',
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
            'created_at' => now(),
        ]);

        Http::fake();

        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Another prompt',
        ])->assertStatus(429)
            ->assertJsonPath('error_code', 'usage_limit_exceeded');

        Http::assertNothingSent();
    }

    public function test_admin_dashboard_and_settings_require_admin_and_return_full_breakdowns(): void
    {
        $regularUser = $this->createTestUser();
        Sanctum::actingAs($regularUser);

        $this->getJson('/api/v1/ai/admin/dashboard')->assertForbidden();
        $this->putJson('/api/v1/ai/admin/settings', ['max_input_tokens' => 4000])->assertForbidden();

        $admin = $this->createTestUser();
        $superAdminRole = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $admin->assignRole($superAdminRole);

        $conversation = AIConversation::create([
            'user_id' => $regularUser->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        AIUsageLog::create([
            'user_id' => $regularUser->id,
            'conversation_id' => $conversation->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'input_tokens' => 1000,
            'output_tokens' => 500,
            'cached_tokens' => 250,
            'estimated_cost' => 0.001150,
            'currency' => 'USD',
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
            'created_at' => now(),
        ]);

        Sanctum::actingAs($admin);

        $dash = $this->getJson('/api/v1/ai/admin/dashboard?months=6')->assertOk();
        $dash->assertJsonStructure([
            'data' => [
                'months',
                'totals' => [
                    'input_tokens',
                    'output_tokens',
                    'cached_tokens',
                    'estimated_cost',
                    'avg_cost_per_conversation',
                ],
                'by_employee',
                'by_department',
                'by_model',
                'monthly_trend',
            ],
        ]);

        $this->assertGreaterThanOrEqual(1000, $dash->json('data.totals.input_tokens'));
        $this->assertCount(6, $dash->json('data.monthly_trend'));

        $this->putJson('/api/v1/ai/admin/settings', [
            'max_input_tokens' => 4500,
            'max_output_tokens' => 1024,
            'concise_response_enabled' => true,
        ])->assertOk()
            ->assertJsonPath('data.settings.max_input_tokens', 4500)
            ->assertJsonPath('data.settings.max_output_tokens', 1024);

        // User with explicit ai.dashboard.view permission (non-super_admin) can view dashboard
        $viewer = $this->createTestUser();
        Permission::firstOrCreate(['name' => 'ai.dashboard.view', 'guard_name' => 'web']);
        $viewer->givePermissionTo('ai.dashboard.view');
        Sanctum::actingAs($viewer);

        $this->getJson('/api/v1/ai/admin/dashboard?months=6')->assertOk();
    }
}
