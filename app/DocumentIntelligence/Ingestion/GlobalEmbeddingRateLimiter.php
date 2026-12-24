<?php

namespace App\DocumentIntelligence\Ingestion;

use App\Models\DocumentIntelligence\AIEmbeddingRateLimit;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Shared, atomic, MySQL-backed embedding rate limiter & concurrency lock (no Redis required).
 * Coordinates ALL queue workers across processes and survives worker & VPS restarts.
 * Counts ACTUAL embedding inputs (chunks per batch), NOT just HTTP request counts.
 */
class GlobalEmbeddingRateLimiter
{
    public function scopeKey(string $provider, string $model): string
    {
        return strtolower(trim($provider) . ':' . trim($model));
    }

    /**
     * Atomically attempt to acquire quota capacity + exclusive in-flight slot for `$inputCount` chunks.
     *
     * @return array{acquired: bool, reason: ?string, delay_seconds: int, token: ?string}
     */
    public function acquire(string $provider, string $model, int $inputCount): array
    {
        $inputCount = max(1, $inputCount);
        $scope = $this->scopeKey($provider, $model);

        return DB::transaction(function () use ($scope, $provider, $model, $inputCount): array {
            $row = $this->lockOrCreateRow($scope, $provider, $model);
            $now = now();

            // 1. Manual or permanent admin pause (e.g., billing disabled / invalid API key)
            if ($row->is_paused) {
                return [
                    'acquired' => false,
                    'reason' => 'paused',
                    'delay_seconds' => 60,
                    'token' => null,
                ];
            }

            // 2. Temporary daily-quota pause
            if ($row->paused_until && $row->paused_until->isFuture()) {
                return [
                    'acquired' => false,
                    'reason' => 'daily_quota_paused',
                    'delay_seconds' => max(30, (int) $now->diffInSeconds($row->paused_until)),
                    'token' => null,
                ];
            }

            // Clear expired daily pause automatically
            if ($row->paused_until && $row->paused_until->lte($now)) {
                $row->paused_until = null;
                if ($row->pause_reason === 'daily_quota_exhausted') {
                    $row->pause_reason = null;
                }
            }

            // 3. Global 429/retryDelay cooldown window
            if ($row->cooldown_until && $row->cooldown_until->isFuture()) {
                return [
                    'acquired' => false,
                    'reason' => 'cooldown',
                    'delay_seconds' => max(3, (int) $now->diffInSeconds($row->cooldown_until) + 1),
                    'token' => null,
                ];
            }

            // 4. Max-1 concurrent API request lock (auto-expires after VPS crash/kill)
            if ($row->in_flight_token !== null && $row->in_flight_expires_at && $row->in_flight_expires_at->isFuture()) {
                return [
                    'acquired' => false,
                    'reason' => 'concurrent_busy',
                    'delay_seconds' => 5,
                    'token' => null,
                ];
            }

            // 5. Rolling 60-second input-quota window
            if ($row->window_started_at === null || $row->window_started_at->lte($now->copy()->subSeconds(60))) {
                $row->window_started_at = $now;
                $row->window_consumed = 0;
            }

            $targetRpm = max(1, (int) ($row->target_rpm ?: config('document_intelligence.embeddings.target_rpm', 90)));

            // If this batch would push the rolling minute over target RPM (when window already has consumption), delay to next window
            if ($row->window_consumed > 0 && ($row->window_consumed + $inputCount) > $targetRpm) {
                $elapsed = max(0, (int) $row->window_started_at->diffInSeconds($now));
                $waitSeconds = max(5, (60 - $elapsed) + random_int(1, 3));
                $row->save();

                return [
                    'acquired' => false,
                    'reason' => 'rate_limited',
                    'delay_seconds' => $waitSeconds,
                    'token' => null,
                ];
            }

            // 6. Grant slot & reserve quota atomically
            $token = (string) Str::uuid();
            $ttl = max(30, (int) config('document_intelligence.embeddings.in_flight_ttl_seconds', 120));

            $row->window_consumed = (int) $row->window_consumed + $inputCount;
            $row->in_flight_token = $token;
            $row->in_flight_expires_at = $now->copy()->addSeconds($ttl);
            $row->cooldown_until = null;
            $row->save();

            return [
                'acquired' => true,
                'reason' => null,
                'delay_seconds' => 0,
                'token' => $token,
            ];
        });
    }

    public function releaseSlot(string $provider, string $model, ?string $token): void
    {
        $scope = $this->scopeKey($provider, $model);

        DB::transaction(function () use ($scope, $token): void {
            $row = AIEmbeddingRateLimit::query()->where('scope_key', $scope)->lockForUpdate()->first();
            if (! $row) {
                return;
            }

            if ($token === null || $row->in_flight_token === $token) {
                $row->in_flight_token = null;
                $row->in_flight_expires_at = null;
                $row->save();
            }
        });
    }

    /**
     * Record a retryable 429/5xx rate-limit cooldown shared across ALL workers.
     *
     * @param  array<string, mixed>  $diagnostics
     */
    public function recordRateLimit(
        string $provider,
        string $model,
        ?string $token,
        int $retryAfterSeconds,
        array $diagnostics = []
    ): void {
        $scope = $this->scopeKey($provider, $model);
        $cooldown = max(5, $retryAfterSeconds);

        DB::transaction(function () use ($scope, $provider, $model, $token, $cooldown, $diagnostics): void {
            $row = $this->lockOrCreateRow($scope, $provider, $model);
            if ($token === null || $row->in_flight_token === $token) {
                $row->in_flight_token = null;
                $row->in_flight_expires_at = null;
            }
            $nextCooldown = now()->addSeconds($cooldown);
            if (! $row->cooldown_until || $nextCooldown->gt($row->cooldown_until)) {
                $row->cooldown_until = $nextCooldown;
            }
            if ($diagnostics !== []) {
                $row->last_error = $diagnostics;
            }
            $row->save();
        });
    }

    /**
     * Pause embeddings temporarily when daily quota is exhausted.
     *
     * @param  array<string, mixed>  $diagnostics
     */
    public function recordDailyQuotaPause(
        string $provider,
        string $model,
        ?string $token,
        array $diagnostics = []
    ): Carbon {
        $scope = $this->scopeKey($provider, $model);
        $minutes = max(15, (int) config('document_intelligence.embeddings.daily_quota_pause_minutes', 60));
        $pausedUntil = now()->addMinutes($minutes);

        DB::transaction(function () use ($scope, $provider, $model, $token, $pausedUntil, $diagnostics): void {
            $row = $this->lockOrCreateRow($scope, $provider, $model);
            if ($token === null || $row->in_flight_token === $token) {
                $row->in_flight_token = null;
                $row->in_flight_expires_at = null;
            }
            $row->paused_until = $pausedUntil;
            $row->pause_reason = 'daily_quota_exhausted';
            if ($diagnostics !== []) {
                $row->last_error = $diagnostics;
            }
            $row->save();
        });

        return $pausedUntil;
    }

    /**
     * Permanently pause embeddings on auth/billing errors until an administrator fixes configuration and resumes.
     *
     * @param  array<string, mixed>  $diagnostics
     */
    public function recordPermanentPause(
        string $provider,
        string $model,
        ?string $token,
        string $reason,
        array $diagnostics = []
    ): void {
        $scope = $this->scopeKey($provider, $model);

        DB::transaction(function () use ($scope, $provider, $model, $token, $reason, $diagnostics): void {
            $row = $this->lockOrCreateRow($scope, $provider, $model);
            if ($token === null || $row->in_flight_token === $token) {
                $row->in_flight_token = null;
                $row->in_flight_expires_at = null;
            }
            $row->is_paused = true;
            $row->pause_reason = $reason;
            if ($diagnostics !== []) {
                $row->last_error = $diagnostics;
            }
            $row->save();
        });
    }

    public function pause(string $provider, string $model, string $reason = 'manual_pause'): AIEmbeddingRateLimit
    {
        $scope = $this->scopeKey($provider, $model);

        return DB::transaction(function () use ($scope, $provider, $model, $reason): AIEmbeddingRateLimit {
            $row = $this->lockOrCreateRow($scope, $provider, $model);
            $row->is_paused = true;
            $row->pause_reason = $reason;
            $row->save();

            return $row;
        });
    }

    public function resume(string $provider, string $model): AIEmbeddingRateLimit
    {
        $scope = $this->scopeKey($provider, $model);

        return DB::transaction(function () use ($scope, $provider, $model): AIEmbeddingRateLimit {
            $row = $this->lockOrCreateRow($scope, $provider, $model);
            $row->is_paused = false;
            $row->pause_reason = null;
            $row->paused_until = null;
            $row->cooldown_until = null;
            $row->in_flight_token = null;
            $row->in_flight_expires_at = null;
            $row->save();

            return $row;
        });
    }

    /**
     * Return live sanitized rate-limiter status for the Bulk Indexing Admin Dashboard.
     *
     * @return array<string, mixed>
     */
    public function status(string $provider, string $model): array
    {
        $scope = $this->scopeKey($provider, $model);
        $row = AIEmbeddingRateLimit::query()->where('scope_key', $scope)->first();
        $defaultRpm = max(1, (int) config('document_intelligence.embeddings.target_rpm', 90));

        if (! $row) {
            return [
                'scope_key' => $scope,
                'provider' => $provider,
                'model' => $model,
                'target_rpm' => $defaultRpm,
                'window_consumed' => 0,
                'window_remaining' => $defaultRpm,
                'is_paused' => false,
                'pause_reason' => null,
                'paused_until' => null,
                'cooldown_until' => null,
                'in_flight' => false,
                'last_error' => null,
            ];
        }

        $now = now();
        $windowActive = $row->window_started_at && $row->window_started_at->gt($now->copy()->subSeconds(60));
        $consumed = $windowActive ? (int) $row->window_consumed : 0;
        $targetRpm = max(1, (int) ($row->target_rpm ?: $defaultRpm));
        $dailyPaused = $row->paused_until && $row->paused_until->isFuture();
        $inCooldown = $row->cooldown_until && $row->cooldown_until->isFuture();
        $inFlight = $row->in_flight_token !== null && $row->in_flight_expires_at && $row->in_flight_expires_at->isFuture();

        return [
            'scope_key' => $row->scope_key,
            'provider' => $row->provider,
            'model' => $row->model,
            'target_rpm' => $targetRpm,
            'window_consumed' => $consumed,
            'window_remaining' => max(0, $targetRpm - $consumed),
            'is_paused' => (bool) $row->is_paused || $dailyPaused,
            'pause_reason' => $row->pause_reason,
            'paused_until' => $dailyPaused ? $row->paused_until?->toISOString() : null,
            'cooldown_until' => $inCooldown ? $row->cooldown_until?->toISOString() : null,
            'in_flight' => $inFlight,
            'last_error' => $row->last_error,
        ];
    }

    /**
     * Compute optimal pacing delay in seconds between consecutive batches based on target RPM.
     */
    public function recommendedBatchPacingSeconds(int $nextBatchChunkCount): int
    {
        $targetRpm = max(1, (int) config('document_intelligence.embeddings.target_rpm', 90));

        return max(2, (int) ceil(($nextBatchChunkCount / $targetRpm) * 60));
    }

    protected function lockOrCreateRow(string $scope, string $provider, string $model): AIEmbeddingRateLimit
    {
        $row = AIEmbeddingRateLimit::query()->where('scope_key', $scope)->lockForUpdate()->first();
        if ($row) {
            return $row;
        }

        AIEmbeddingRateLimit::query()->insertOrIgnore([
            'scope_key' => $scope,
            'provider' => $provider,
            'model' => $model,
            'target_rpm' => max(1, (int) config('document_intelligence.embeddings.target_rpm', 90)),
            'window_consumed' => 0,
            'is_paused' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return AIEmbeddingRateLimit::query()->where('scope_key', $scope)->lockForUpdate()->firstOrFail();
    }
}
