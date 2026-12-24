<?php

namespace Tests\Unit\DocumentIntelligence;

use App\DocumentIntelligence\Exceptions\EmbeddingRateLimitException;
use App\DocumentIntelligence\Ingestion\GlobalEmbeddingRateLimiter;
use App\DocumentIntelligence\Ingestion\Providers\GeminiEmbeddingProvider;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class GeminiRateLimiterAndErrorClassificationUnitTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.providers.gemini.api_key', 'AIza-test-unit-key-never-leak');
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
        config()->set('document_intelligence.embeddings.gemini_model', 'gemini-embedding-001');
        config()->set('document_intelligence.embeddings.target_rpm', 90);
        config()->set('document_intelligence.embeddings.daily_quota_pause_minutes', 60);
    }

    /**
     * Case 1 & 3: Confirmed 100 RPM quota behavior + shared limiter across concurrent workers.
     * At target_rpm = 90: Batch 1 (50 chunks) acquires; concurrent worker sees in_flight lock;
     * after release, Batch 2 (50 chunks) is delayed because 50 + 50 = 100 > 90!
     */
    public function test_global_rate_limiter_enforces_90_rpm_and_max_1_concurrent_request(): void
    {
        $limiter = new GlobalEmbeddingRateLimiter;

        $slot1 = $limiter->acquire('gemini', 'gemini-embedding-001', 50);
        $this->assertTrue($slot1['acquired']);
        $this->assertNotEmpty($slot1['token']);

        // Case 3: Second concurrent worker MUST be blocked while slot 1 is in flight
        $concurrent = $limiter->acquire('gemini', 'gemini-embedding-001', 20);
        $this->assertFalse($concurrent['acquired']);
        $this->assertSame('concurrent_busy', $concurrent['reason']);

        // Release slot 1 after HTTP call completes
        $limiter->releaseSlot('gemini', 'gemini-embedding-001', $slot1['token']);

        // Case 1: Second 50-chunk batch would consume 100 > 90 target RPM -> MUST delay!
        $slot2 = $limiter->acquire('gemini', 'gemini-embedding-001', 50);
        $this->assertFalse($slot2['acquired']);
        $this->assertSame('rate_limited', $slot2['reason']);
        $this->assertGreaterThanOrEqual(5, $slot2['delay_seconds']);

        // A smaller 40-chunk batch (50 + 40 = 90 <= 90) IS allowed
        $slotSmall = $limiter->acquire('gemini', 'gemini-embedding-001', 40);
        $this->assertTrue($slotSmall['acquired']);
        $limiter->releaseSlot('gemini', 'gemini-embedding-001', $slotSmall['token']);
    }

    /**
     * Case 2: Confirmed real-world 429 with retryDelay=41s and generic "billing details" prose
     * MUST be classified as retryable `per_minute` (NOT hard quota!) and NEVER cap 41s down to 30s.
     */
    public function test_confirmed_429_per_minute_with_retry_delay_41s_is_retryable_and_uncapped(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:batchEmbedContents' => Http::response([
                'error' => [
                    'code' => 429,
                    'status' => 'RESOURCE_EXHAUSTED',
                    'message' => 'You exceeded your current quota, please check your plan and billing details. Please retry in 41.93s.',
                    'details' => [
                        [
                            '@type' => 'type.googleapis.com/google.rpc.QuotaFailure',
                            'violations' => [
                                [
                                    'quotaMetric' => 'generativelanguage.googleapis.com/embed_content_free_tier_requests',
                                    'quotaId' => 'EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier',
                                    'quotaValue' => '100',
                                    'quotaDimensions' => [
                                        'model' => 'gemini-embedding-1.0',
                                        'location' => 'global',
                                    ],
                                ],
                            ],
                        ],
                        [
                            '@type' => 'type.googleapis.com/google.rpc.RetryInfo',
                            'retryDelay' => '41s',
                        ],
                    ],
                ],
            ], 429),
        ]);

        $provider = new GeminiEmbeddingProvider;
        $caught = null;

        try {
            $provider->embedBatchSingleAttempt([1 => 'chunk A', 2 => 'chunk B']);
        } catch (EmbeddingRateLimitException $e) {
            $caught = $e;
        }

        $this->assertNotNull($caught);
        $this->assertSame(EmbeddingRateLimitException::CLASS_PER_MINUTE, $caught->classification);
        $this->assertTrue($caught->isRetryable());
        $this->assertFalse($caught->isDailyQuota());
        $this->assertFalse($caught->isPermanentAuthOrBilling());
        // Full 41s + jitter (2..5s) => MUST be >= 43s (never capped at 30s!)
        $this->assertGreaterThanOrEqual(43, $caught->retryAfterSeconds);
        $this->assertLessThanOrEqual(46, $caught->retryAfterSeconds);
        Http::assertSentCount(1);
    }

    /**
     * Case 4 & 5: Daily quota exhaustion vs billing disabled / invalid API key classification.
     */
    public function test_daily_quota_and_permanent_auth_billing_errors_are_classified_distinctly(): void
    {
        $provider = new GeminiEmbeddingProvider;

        $dailyClass = $provider->classifyError([
            'http_status' => 429,
            'error_status' => 'RESOURCE_EXHAUSTED',
            'message' => 'Daily quota exceeded',
            'violations' => [
                [
                    'quotaId' => 'EmbedContentRequestsPerDayPerProjectPerModel-FreeTier',
                    'quotaMetric' => 'generativelanguage.googleapis.com/embed_content_free_tier_requests',
                    'quotaValue' => '1000',
                ],
            ],
        ]);
        $this->assertSame(EmbeddingRateLimitException::CLASS_DAILY_QUOTA, $dailyClass);

        $billingClass = $provider->classifyError([
            'http_status' => 403,
            'error_status' => 'PERMISSION_DENIED',
            'message' => 'Billing is not enabled for this project.',
            'violations' => [],
        ]);
        $this->assertSame(EmbeddingRateLimitException::CLASS_BILLING_DISABLED, $billingClass);

        $invalidKeyClass = $provider->classifyError([
            'http_status' => 400,
            'error_status' => 'INVALID_ARGUMENT',
            'message' => 'API key not valid.',
            'error_info' => [['reason' => 'API_KEY_INVALID']],
            'violations' => [],
        ]);
        $this->assertSame(EmbeddingRateLimitException::CLASS_INVALID_API_KEY, $invalidKeyClass);

        // Verify limiter pauses appropriately
        $limiter = new GlobalEmbeddingRateLimiter;
        $limiter->recordDailyQuotaPause('gemini', 'gemini-embedding-001', null, ['classification' => 'daily_quota']);
        $status = $limiter->status('gemini', 'gemini-embedding-001');
        $this->assertTrue($status['is_paused']);
        $this->assertSame('daily_quota_exhausted', $status['pause_reason']);
        $this->assertNotNull($status['paused_until']);

        $limiter->resume('gemini', 'gemini-embedding-001');
        $this->assertFalse($limiter->status('gemini', 'gemini-embedding-001')['is_paused']);
    }
}
