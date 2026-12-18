<?php

namespace Tests\Feature\AI;

use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\AIUsageLog;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class AIMessageAndProviderTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-secret-key-never-expose');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
    }

    private function createTestUser(): User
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

        return $user;
    }

    private function createConversation(User $user): AIConversation
    {
        return AIConversation::create([
            'user_id' => $user->id,
            'title' => null,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);
    }

    public function test_sending_message_calls_openai_responses_api_and_records_tokens_and_history(): void
    {
        $user = $this->createTestUser();
        $conversation = $this->createConversation($user);
        Sanctum::actingAs($user);

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::sequence()
                ->push([
                    'id' => 'resp_turn_1',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'message',
                            'role' => 'assistant',
                            'content' => [
                                ['type' => 'output_text', 'text' => 'Hello! How can I help with STT Workspace?'],
                            ],
                        ],
                    ],
                    'usage' => [
                        'input_tokens' => 42,
                        'output_tokens' => 15,
                    ],
                ], 200)
                ->push([
                    'id' => 'resp_turn_2',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'message',
                            'role' => 'assistant',
                            'content' => [
                                ['type' => 'output_text', 'text' => 'Sure, here is the follow-up answer.'],
                            ],
                        ],
                    ],
                    'usage' => [
                        'input_tokens' => 88,
                        'output_tokens' => 12,
                    ],
                ], 200),
        ]);

        $res1 = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Hello AI assistant',
        ]);

        $res1->assertCreated()
            ->assertJsonPath('data.assistant_message.content', 'Hello! How can I help with STT Workspace?')
            ->assertJsonPath('data.assistant_message.input_tokens', 42)
            ->assertJsonPath('data.assistant_message.output_tokens', 15)
            ->assertJsonPath('data.conversation.title', 'Hello AI assistant');

        $res2 = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Follow up question',
        ]);

        $res2->assertCreated()
            ->assertJsonPath('data.usage.input_tokens', 130)
            ->assertJsonPath('data.usage.output_tokens', 27);

        // Verify second request sent full application-managed multi-turn history
        Http::assertSentCount(2);
        Http::assertSent(function (HttpClientRequest $request) {
            $input = $request['input'] ?? [];

            return count($input) === 3
                && $input[0]['role'] === 'user'
                && $input[1]['role'] === 'assistant'
                && $input[2]['role'] === 'user'
                && $input[2]['content'] === 'Follow up question'
                && $request['store'] === false;
        });

        $this->assertDatabaseHas('ai_messages', [
            'conversation_id' => $conversation->id,
            'provider_response_id' => 'resp_turn_1',
            'input_tokens' => 42,
            'output_tokens' => 15,
        ]);

        $usageLogs = AIUsageLog::where('conversation_id', $conversation->id)
            ->where('request_status', AIUsageLog::STATUS_SUCCEEDED)
            ->get();

        $this->assertCount(2, $usageLogs);
        foreach ($usageLogs as $log) {
            $this->assertNotEmpty($log->request_id);
            $this->assertIsInt($log->latency_ms);
            $this->assertGreaterThanOrEqual(0, $log->latency_ms);
        }
    }

    public function test_provider_failure_is_handled_safely_and_logged_without_exposing_secrets(): void
    {
        $user = $this->createTestUser();
        $conversation = $this->createConversation($user);
        Sanctum::actingAs($user);

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::response([
                'error' => [
                    'message' => 'You exceeded your current quota for key sk-test-secret-key-never-expose',
                    'type' => 'insufficient_quota',
                    'code' => 'insufficient_quota',
                ],
            ], 429),
        ]);

        $response = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Summarize this report',
        ]);

        $response->assertStatus(503)
            ->assertJsonPath('error_code', 'insufficient_quota');

        $this->assertStringNotContainsString('sk-test-secret-key-never-expose', $response->getContent());

        $failedLog = AIUsageLog::where('conversation_id', $conversation->id)
            ->where('request_status', AIUsageLog::STATUS_FAILED)
            ->first();

        $this->assertNotNull($failedLog);
        $this->assertNotEmpty($failedLog->request_id);
        $this->assertIsInt($failedLog->latency_ms);
        $this->assertGreaterThanOrEqual(0, $failedLog->latency_ms);

        $this->assertDatabaseHas('ai_usage_logs', [
            'user_id' => $user->id,
            'conversation_id' => $conversation->id,
            'request_status' => AIUsageLog::STATUS_FAILED,
            'error_code' => 'insufficient_quota',
        ]);

        $this->assertDatabaseHas('ai_messages', [
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'status' => AIMessage::STATUS_FAILED,
        ]);
    }

    public function test_streaming_endpoint_emits_sse_events_and_persists_message_and_usage(): void
    {
        $user = $this->createTestUser();
        $conversation = $this->createConversation($user);
        Sanctum::actingAs($user);

        $sseBody = implode("\n\n", [
            'event: response.created' . "\n" . 'data: ' . json_encode([
                'type' => 'response.created',
                'response' => ['id' => 'resp_stream_1', 'model' => 'gpt-4.1-mini'],
            ]),
            'event: response.output_text.delta' . "\n" . 'data: ' . json_encode([
                'type' => 'response.output_text.delta',
                'delta' => 'Hello ',
            ]),
            'event: response.output_text.delta' . "\n" . 'data: ' . json_encode([
                'type' => 'response.output_text.delta',
                'delta' => 'Streaming World!',
            ]),
            'event: response.completed' . "\n" . 'data: ' . json_encode([
                'type' => 'response.completed',
                'response' => [
                    'id' => 'resp_stream_1',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'usage' => [
                        'input_tokens' => 25,
                        'output_tokens' => 9,
                    ],
                ],
            ]),
        ]) . "\n\n";

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::response(
                $sseBody,
                200,
                ['Content-Type' => 'text/event-stream']
            ),
        ]);

        $response = $this->post("/api/v1/ai/conversations/{$conversation->uuid}/messages/stream", [
            'content' => 'Test streaming',
        ], ['Accept' => 'text/event-stream']);

        $response->assertOk();
        $streamedContent = $response->streamedContent();

        $this->assertStringContainsString('event: meta', $streamedContent);
        $this->assertStringContainsString('event: delta', $streamedContent);
        $this->assertStringContainsString('Hello ', $streamedContent);
        $this->assertStringContainsString('Streaming World!', $streamedContent);
        $this->assertStringContainsString('event: done', $streamedContent);

        $this->assertDatabaseHas('ai_messages', [
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => 'Hello Streaming World!',
            'provider_response_id' => 'resp_stream_1',
            'input_tokens' => 25,
            'output_tokens' => 9,
            'status' => AIMessage::STATUS_COMPLETED,
        ]);

        $this->assertDatabaseHas('ai_usage_logs', [
            'conversation_id' => $conversation->id,
            'input_tokens' => 25,
            'output_tokens' => 9,
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
        ]);
    }

    public function test_validation_rejects_oversized_messages_and_unknown_models(): void
    {
        $user = $this->createTestUser();
        $conversation = $this->createConversation($user);
        Sanctum::actingAs($user);

        config()->set('ai.max_message_length', 100);

        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => str_repeat('a', 150),
        ])->assertUnprocessable();

        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Valid text',
            'model' => 'non-existent-model',
        ])->assertUnprocessable();
    }

    public function test_message_endpoint_enforces_rate_limiting(): void
    {
        config()->set('ai.rate_limits.messages_per_minute', 2);

        $user = $this->createTestUser();
        $conversation = $this->createConversation($user);
        Sanctum::actingAs($user);

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_rl',
                'model' => 'gpt-4.1-mini',
                'status' => 'completed',
                'output_text' => 'OK',
                'usage' => ['input_tokens' => 5, 'output_tokens' => 2],
            ], 200),
        ]);

        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", ['content' => 'One'])->assertCreated();
        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", ['content' => 'Two'])->assertCreated();
        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", ['content' => 'Three'])->assertTooManyRequests();
    }
}
