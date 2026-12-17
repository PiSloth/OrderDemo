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

class GeminiProviderTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'gemini');
        config()->set('ai.providers.gemini.api_key', 'AIza-test-secret-gemini-key');
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
        config()->set('ai.providers.gemini.default_model', 'gemini-3.5-flash-lite');
        config()->set('ai.providers.gemini.retry_times', 0);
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

    public function test_gemini_non_streaming_message_persists_response_and_tokens(): void
    {
        $user = $this->createTestUser();
        Sanctum::actingAs($user);

        $convRes = $this->postJson('/api/v1/ai/conversations', [
            'model' => 'gemini-3.5-flash-lite',
        ])->assertCreated();

        $uuid = $convRes->json('data.uuid');
        $this->assertSame('gemini', $convRes->json('data.provider'));

        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent' => Http::response([
                'responseId' => 'gem_resp_1',
                'modelVersion' => 'gemini-3.5-flash-lite',
                'candidates' => [
                    [
                        'content' => [
                            'role' => 'model',
                            'parts' => [
                                ['text' => 'Hello from Google Gemini!'],
                            ],
                        ],
                        'finishReason' => 'STOP',
                    ],
                ],
                'usageMetadata' => [
                    'promptTokenCount' => 30,
                    'candidatesTokenCount' => 12,
                ],
            ], 200),
        ]);

        $msgRes = $this->postJson("/api/v1/ai/conversations/{$uuid}/messages", [
            'content' => 'Say hello',
        ]);

        $msgRes->assertCreated()
            ->assertJsonPath('data.assistant_message.content', 'Hello from Google Gemini!')
            ->assertJsonPath('data.assistant_message.input_tokens', 30)
            ->assertJsonPath('data.assistant_message.output_tokens', 12);

        Http::assertSent(function (HttpClientRequest $request) {
            return $request->hasHeader('x-goog-api-key', 'AIza-test-secret-gemini-key')
                && ($request['contents'][0]['role'] ?? null) === 'user'
                && ($request['contents'][0]['parts'][0]['text'] ?? null) === 'Say hello';
        });

        $conversation = AIConversation::where('uuid', $uuid)->firstOrFail();

        $this->assertDatabaseHas('ai_usage_logs', [
            'conversation_id' => $conversation->id,
            'provider' => 'gemini',
            'model' => 'gemini-3.5-flash-lite',
            'input_tokens' => 30,
            'output_tokens' => 12,
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
        ]);
    }

    public function test_gemini_streaming_emits_sse_and_saves_final_content(): void
    {
        $user = $this->createTestUser();
        Sanctum::actingAs($user);

        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'provider' => 'gemini',
            'model' => 'gemini-3.5-flash-lite',
            'status' => 'active',
        ]);

        $sseBody = implode("\n\n", [
            'data: ' . json_encode([
                'responseId' => 'gem_stream_1',
                'modelVersion' => 'gemini-3.5-flash-lite',
                'candidates' => [
                    ['content' => ['role' => 'model', 'parts' => [['text' => 'Streaming ']]]],
                ],
            ]),
            'data: ' . json_encode([
                'responseId' => 'gem_stream_1',
                'modelVersion' => 'gemini-3.5-flash-lite',
                'candidates' => [
                    [
                        'content' => ['role' => 'model', 'parts' => [['text' => 'via Gemini!']]],
                        'finishReason' => 'STOP',
                    ],
                ],
                'usageMetadata' => [
                    'promptTokenCount' => 18,
                    'candidatesTokenCount' => 7,
                ],
            ]),
        ]) . "\n\n";

        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse' => Http::response(
                $sseBody,
                200,
                ['Content-Type' => 'text/event-stream']
            ),
        ]);

        $response = $this->post("/api/v1/ai/conversations/{$conversation->uuid}/messages/stream", [
            'content' => 'Stream test',
        ], ['Accept' => 'text/event-stream']);

        $response->assertOk();
        $streamed = $response->streamedContent();

        $this->assertStringContainsString('event: delta', $streamed);
        $this->assertStringContainsString('Streaming ', $streamed);
        $this->assertStringContainsString('via Gemini!', $streamed);
        $this->assertStringContainsString('event: done', $streamed);

        $this->assertDatabaseHas('ai_messages', [
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => 'Streaming via Gemini!',
            'input_tokens' => 18,
            'output_tokens' => 7,
            'status' => AIMessage::STATUS_COMPLETED,
        ]);
    }

    public function test_gemini_error_never_leaks_api_key(): void
    {
        $user = $this->createTestUser();
        Sanctum::actingAs($user);

        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'provider' => 'gemini',
            'model' => 'gemini-3.5-flash-lite',
            'status' => 'active',
        ]);

        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent' => Http::response([
                'error' => [
                    'code' => 429,
                    'message' => 'Quota exceeded for AIza-test-secret-gemini-key',
                    'status' => 'RESOURCE_EXHAUSTED',
                ],
            ], 429),
        ]);

        $res = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Hello',
        ]);

        $res->assertStatus(429)
            ->assertJsonPath('error_code', 'rate_limited');

        $this->assertStringNotContainsString('AIza-test-secret-gemini-key', $res->getContent());
    }
}
