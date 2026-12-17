<?php

namespace Tests\Unit\AI;

use App\AI\DTOs\AIResponse;
use App\AI\Services\AIUsageService;
use App\Models\AI\AIConversation;
use App\Models\AI\AIUsageLog;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class AIUsageServiceTest extends TestCase
{
    use DatabaseTransactions;

    private function createTestUser(): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

        return User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
        ]);
    }

    public function test_estimate_cost_calculates_accurately_for_configured_model(): void
    {
        config()->set('ai.models.gpt-4.1-mini', [
            'provider' => 'openai',
            'label' => 'GPT-4.1 Mini',
            'input_per_million' => 0.40,
            'output_per_million' => 1.60,
            'currency' => 'USD',
        ]);

        $service = app(AIUsageService::class);

        // 500,000 input ($0.20) + 250,000 output ($0.40) = $0.60
        $result = $service->estimateCost('gpt-4.1-mini', 500_000, 250_000);

        $this->assertSame(0.6, $result['estimated_cost']);
        $this->assertSame('USD', $result['currency']);
    }

    public function test_estimate_cost_matches_versioned_model_snapshot(): void
    {
        config()->set('ai.models.gpt-4.1-mini', [
            'provider' => 'openai',
            'label' => 'GPT-4.1 Mini',
            'input_per_million' => 0.40,
            'output_per_million' => 1.60,
            'currency' => 'USD',
        ]);

        $service = app(AIUsageService::class);
        $result = $service->estimateCost('gpt-4.1-mini-2025-04-14', 1_000_000, 0);

        $this->assertSame(0.4, $result['estimated_cost']);
    }

    public function test_estimate_cost_returns_null_when_model_pricing_is_unknown(): void
    {
        $service = app(AIUsageService::class);
        $result = $service->estimateCost('unknown-custom-model', 1000, 500);

        $this->assertNull($result['estimated_cost']);
        $this->assertSame('USD', $result['currency']);
    }

    public function test_summary_for_user_aggregates_tokens_and_separates_failures(): void
    {
        $user = $this->createTestUser();
        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'title' => 'Usage Test',
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        $service = app(AIUsageService::class);

        $service->recordSuccess(
            $user,
            $conversation,
            null,
            new AIResponse(
                content: 'Hello',
                provider: 'openai',
                model: 'gpt-4.1-mini',
                providerResponseId: 'resp_1',
                inputTokens: 1000,
                outputTokens: 500,
            )
        );

        $service->recordFailure(
            $user,
            $conversation,
            null,
            'openai',
            'gpt-4.1-mini',
            'rate_limited',
            AIUsageLog::STATUS_RATE_LIMITED
        );

        $summary = $service->summaryForUser($user, 30);

        $this->assertSame(2, $summary['total_requests']);
        $this->assertSame(1, $summary['succeeded_requests']);
        $this->assertSame(1, $summary['failed_requests']);
        $this->assertSame(1000, $summary['input_tokens']);
        $this->assertSame(500, $summary['output_tokens']);
        $this->assertSame(1500, $summary['total_tokens']);
        $this->assertTrue($summary['pricing_available']);
        $this->assertNotNull($summary['estimated_cost']);
    }
}
