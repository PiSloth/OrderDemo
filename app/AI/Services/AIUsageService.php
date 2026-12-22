<?php

namespace App\AI\Services;

use App\AI\DTOs\AIResponse;
use App\AI\Exceptions\AIProviderException;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\AIUsageLog;
use App\Models\AI\ContentCreatorGeneration;
use App\Models\AI\MeetingRecording;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class AIUsageService
{
    /**
     * Enforce admin-configured daily and monthly per-user token limits.
     */
    public function assertWithinUserLimits(User $user, AISettingsService $settingsService): void
    {
        $dailyLimit = (int) $settingsService->get('daily_token_limit_per_user', 0);
        if ($dailyLimit > 0) {
            $usedToday = (int) AIUsageLog::query()
                ->where('user_id', $user->id)
                ->where('created_at', '>=', now()->startOfDay())
                ->whereIn('request_status', [AIUsageLog::STATUS_SUCCEEDED, AIUsageLog::STATUS_CANCELLED])
                ->selectRaw('COALESCE(SUM(input_tokens + output_tokens), 0) as total')
                ->value('total');

            if ($usedToday >= $dailyLimit) {
                throw AIProviderException::usageLimitExceeded('daily');
            }
        }

        $monthlyLimit = (int) $settingsService->get('monthly_token_limit_per_user', 0);
        if ($monthlyLimit > 0) {
            $usedThisMonth = (int) AIUsageLog::query()
                ->where('user_id', $user->id)
                ->where('created_at', '>=', now()->startOfMonth())
                ->whereIn('request_status', [AIUsageLog::STATUS_SUCCEEDED, AIUsageLog::STATUS_CANCELLED])
                ->selectRaw('COALESCE(SUM(input_tokens + output_tokens), 0) as total')
                ->value('total');

            if ($usedThisMonth >= $monthlyLimit) {
                throw AIProviderException::usageLimitExceeded('monthly');
            }
        }
    }

    /**
     * Calculate estimated cost in the model's configured currency, accounting for cached tokens
     * when cached_input_per_million is configured. Returns null when pricing is unknown.
     *
     * @return array{estimated_cost: float|null, currency: string}
     */
    public function estimateCost(
        string $model,
        ?int $inputTokens,
        ?int $outputTokens,
        ?int $cachedTokens = null
    ): array {
        $modelConfig = $this->resolveModelPricing($model);
        $currency = (string) ($modelConfig['currency'] ?? 'USD');

        if (
            $modelConfig === null
            || ! is_numeric($modelConfig['input_per_million'] ?? null)
            || ! is_numeric($modelConfig['output_per_million'] ?? null)
            || ($inputTokens === null && $outputTokens === null)
        ) {
            return [
                'estimated_cost' => null,
                'currency' => $currency,
            ];
        }

        $in = max(0, (int) ($inputTokens ?? 0));
        $cached = min($in, max(0, (int) ($cachedTokens ?? 0)));
        $uncachedIn = $in - $cached;

        $inputRate = (float) $modelConfig['input_per_million'];
        $cachedRate = is_numeric($modelConfig['cached_input_per_million'] ?? null)
            ? (float) $modelConfig['cached_input_per_million']
            : ($inputRate * 0.5);

        $inputCost = ($uncachedIn / 1_000_000) * $inputRate
            + ($cached / 1_000_000) * $cachedRate;
        $outputCost = (($outputTokens ?? 0) / 1_000_000) * (float) $modelConfig['output_per_million'];

        return [
            'estimated_cost' => round($inputCost + $outputCost, 6),
            'currency' => $currency,
        ];
    }

    public function recordSuccess(
        User $user,
        ?AIConversation $conversation,
        ?AIMessage $message,
        AIResponse $response,
        string $status = AIUsageLog::STATUS_SUCCEEDED,
        ?ContentCreatorGeneration $contentCreatorGeneration = null,
        ?MeetingRecording $meetingRecording = null
    ): AIUsageLog {
        $cost = $this->estimateCost(
            $response->model,
            $response->inputTokens,
            $response->outputTokens,
            $response->cachedTokens
        );

        return AIUsageLog::create([
            'user_id' => $user->id,
            'conversation_id' => $conversation?->id,
            'message_id' => $message?->id,
            'content_creator_generation_id' => $contentCreatorGeneration?->id,
            'meeting_recording_id' => $meetingRecording?->id,
            'request_id' => $response->requestId,
            'provider' => $response->provider,
            'model' => $response->model,
            'input_tokens' => $response->inputTokens ?? 0,
            'output_tokens' => $response->outputTokens ?? 0,
            'cached_tokens' => $response->cachedTokens ?? 0,
            'estimated_cost' => $cost['estimated_cost'],
            'currency' => $cost['currency'],
            'request_status' => $status,
            'error_code' => null,
            'latency_ms' => $response->latencyMs,
            'created_at' => now(),
        ]);
    }

    public function recordFailure(
        User $user,
        ?AIConversation $conversation,
        ?AIMessage $message,
        string $provider,
        string $model,
        string $errorCode,
        string $status = AIUsageLog::STATUS_FAILED,
        ?string $requestId = null,
        ?int $latencyMs = null,
        ?ContentCreatorGeneration $contentCreatorGeneration = null,
        ?MeetingRecording $meetingRecording = null
    ): AIUsageLog {
        $modelConfig = $this->resolveModelPricing($model);

        return AIUsageLog::create([
            'user_id' => $user->id,
            'conversation_id' => $conversation?->id,
            'message_id' => $message?->id,
            'content_creator_generation_id' => $contentCreatorGeneration?->id,
            'meeting_recording_id' => $meetingRecording?->id,
            'request_id' => $requestId,
            'provider' => $provider,
            'model' => $model,
            'input_tokens' => 0,
            'output_tokens' => 0,
            'cached_tokens' => 0,
            'estimated_cost' => null,
            'currency' => (string) ($modelConfig['currency'] ?? 'USD'),
            'request_status' => $status,
            'error_code' => $errorCode,
            'latency_ms' => $latencyMs,
            'created_at' => now(),
        ]);
    }

    /**
     * Aggregated usage summary for a single conversation.
     *
     * @return array{input_tokens: int, output_tokens: int, cached_tokens: int, total_tokens: int, estimated_cost: float|null, currency: string, pricing_available: bool}
     */
    public function summaryForConversation(AIConversation $conversation): array
    {
        $logs = AIUsageLog::query()
            ->where('conversation_id', $conversation->id)
            ->whereIn('request_status', [AIUsageLog::STATUS_SUCCEEDED, AIUsageLog::STATUS_CANCELLED])
            ->get(['input_tokens', 'output_tokens', 'cached_tokens', 'estimated_cost', 'currency']);

        return $this->aggregateLogs($logs, $conversation->model);
    }

    /**
     * Aggregated usage summary for an authenticated user.
     *
     * @return array<string, mixed>
     */
    public function summaryForUser(User $user, int $days = 30): array
    {
        $since = now()->subDays(max(1, min($days, 365)));

        $allLogs = AIUsageLog::query()
            ->where('user_id', $user->id)
            ->where('created_at', '>=', $since)
            ->get(['model', 'provider', 'input_tokens', 'output_tokens', 'cached_tokens', 'estimated_cost', 'currency', 'request_status']);

        $successfulLogs = $allLogs->whereIn('request_status', [
            AIUsageLog::STATUS_SUCCEEDED,
            AIUsageLog::STATUS_CANCELLED,
        ]);

        $failedCount = $allLogs->whereIn('request_status', [
            AIUsageLog::STATUS_FAILED,
            AIUsageLog::STATUS_RATE_LIMITED,
        ])->count();

        $totals = $this->aggregateLogs($successfulLogs);

        $byModel = $successfulLogs
            ->groupBy('model')
            ->map(function ($group, $model) {
                $summary = $this->aggregateLogs($group, (string) $model);

                return array_merge($summary, [
                    'model' => (string) $model,
                    'requests' => $group->count(),
                ]);
            })
            ->values()
            ->all();

        return [
            'period_days' => max(1, min($days, 365)),
            'total_requests' => $allLogs->count(),
            'succeeded_requests' => $successfulLogs->count(),
            'failed_requests' => $failedCount,
            'input_tokens' => $totals['input_tokens'],
            'output_tokens' => $totals['output_tokens'],
            'cached_tokens' => $totals['cached_tokens'],
            'total_tokens' => $totals['total_tokens'],
            'estimated_cost' => $totals['estimated_cost'],
            'currency' => $totals['currency'],
            'pricing_available' => $totals['pricing_available'],
            'by_model' => $byModel,
        ];
    }

    /**
     * Company-wide AI usage & optimization analytics computed directly via SQL aggregations.
     *
     * @return array<string, mixed>
     */
    public function adminDashboardSummary(int $months = 6): array
    {
        $months = max(1, min($months, 24));
        $since = now()->subMonths($months - 1)->startOfMonth();
        $successStatuses = [AIUsageLog::STATUS_SUCCEEDED, AIUsageLog::STATUS_CANCELLED];

        $totalsRow = DB::table('ai_usage_logs')
            ->where('created_at', '>=', $since)
            ->whereIn('request_status', $successStatuses)
            ->selectRaw('
                COUNT(*) as succeeded_requests,
                COUNT(DISTINCT conversation_id) as conversations_count,
                COALESCE(SUM(input_tokens), 0) as input_tokens,
                COALESCE(SUM(output_tokens), 0) as output_tokens,
                COALESCE(SUM(cached_tokens), 0) as cached_tokens,
                SUM(estimated_cost) as estimated_cost,
                SUM(CASE WHEN estimated_cost IS NOT NULL THEN 1 ELSE 0 END) as priced_rows
            ')
            ->first();

        $failedRequests = (int) DB::table('ai_usage_logs')
            ->where('created_at', '>=', $since)
            ->whereIn('request_status', [AIUsageLog::STATUS_FAILED, AIUsageLog::STATUS_RATE_LIMITED])
            ->count();

        $totalInput = (int) ($totalsRow->input_tokens ?? 0);
        $totalOutput = (int) ($totalsRow->output_tokens ?? 0);
        $totalCached = (int) ($totalsRow->cached_tokens ?? 0);
        $conversationsCount = (int) ($totalsRow->conversations_count ?? 0);
        $hasPricedRows = ((int) ($totalsRow->priced_rows ?? 0)) > 0;
        $totalCost = $hasPricedRows && $totalsRow->estimated_cost !== null
            ? round((float) $totalsRow->estimated_cost, 6)
            : null;
        $avgCostPerConv = ($totalCost !== null && $conversationsCount > 0)
            ? round($totalCost / $conversationsCount, 6)
            : null;

        $byEmployee = DB::table('ai_usage_logs as l')
            ->join('users as u', 'u.id', '=', 'l.user_id')
            ->leftJoin('departments as d', 'd.id', '=', 'u.department_id')
            ->where('l.created_at', '>=', $since)
            ->whereIn('l.request_status', $successStatuses)
            ->groupBy('u.id', 'u.name', 'u.email', 'd.name')
            ->selectRaw('
                u.id as user_id,
                u.name as employee_name,
                u.email as employee_email,
                COALESCE(d.name, "Unassigned") as department_name,
                COUNT(*) as requests,
                COUNT(DISTINCT l.conversation_id) as conversations,
                COALESCE(SUM(l.input_tokens), 0) as input_tokens,
                COALESCE(SUM(l.output_tokens), 0) as output_tokens,
                COALESCE(SUM(l.cached_tokens), 0) as cached_tokens,
                SUM(l.estimated_cost) as estimated_cost
            ')
            ->orderByRaw('SUM(l.input_tokens + l.output_tokens) DESC')
            ->limit(50)
            ->get()
            ->map(static fn ($row): array => [
                'user_id' => (int) $row->user_id,
                'employee_name' => (string) $row->employee_name,
                'employee_email' => (string) $row->employee_email,
                'department_name' => (string) $row->department_name,
                'requests' => (int) $row->requests,
                'conversations' => (int) $row->conversations,
                'input_tokens' => (int) $row->input_tokens,
                'output_tokens' => (int) $row->output_tokens,
                'cached_tokens' => (int) $row->cached_tokens,
                'total_tokens' => (int) $row->input_tokens + (int) $row->output_tokens,
                'estimated_cost' => $row->estimated_cost !== null ? round((float) $row->estimated_cost, 6) : null,
            ])
            ->all();

        $byDepartment = DB::table('ai_usage_logs as l')
            ->join('users as u', 'u.id', '=', 'l.user_id')
            ->leftJoin('departments as d', 'd.id', '=', 'u.department_id')
            ->where('l.created_at', '>=', $since)
            ->whereIn('l.request_status', $successStatuses)
            ->groupBy('d.id', 'd.name')
            ->selectRaw('
                COALESCE(d.name, "Unassigned") as department_name,
                COUNT(DISTINCT u.id) as active_users,
                COUNT(*) as requests,
                COALESCE(SUM(l.input_tokens), 0) as input_tokens,
                COALESCE(SUM(l.output_tokens), 0) as output_tokens,
                COALESCE(SUM(l.cached_tokens), 0) as cached_tokens,
                SUM(l.estimated_cost) as estimated_cost
            ')
            ->orderByRaw('SUM(l.input_tokens + l.output_tokens) DESC')
            ->get()
            ->map(static fn ($row): array => [
                'department_name' => (string) $row->department_name,
                'active_users' => (int) $row->active_users,
                'requests' => (int) $row->requests,
                'input_tokens' => (int) $row->input_tokens,
                'output_tokens' => (int) $row->output_tokens,
                'cached_tokens' => (int) $row->cached_tokens,
                'total_tokens' => (int) $row->input_tokens + (int) $row->output_tokens,
                'estimated_cost' => $row->estimated_cost !== null ? round((float) $row->estimated_cost, 6) : null,
            ])
            ->all();

        $byModel = DB::table('ai_usage_logs')
            ->where('created_at', '>=', $since)
            ->whereIn('request_status', $successStatuses)
            ->groupBy('provider', 'model')
            ->selectRaw('
                provider,
                model,
                COUNT(*) as requests,
                COALESCE(SUM(input_tokens), 0) as input_tokens,
                COALESCE(SUM(output_tokens), 0) as output_tokens,
                COALESCE(SUM(cached_tokens), 0) as cached_tokens,
                SUM(estimated_cost) as estimated_cost
            ')
            ->orderByRaw('SUM(input_tokens + output_tokens) DESC')
            ->get()
            ->map(static fn ($row): array => [
                'provider' => (string) $row->provider,
                'model' => (string) $row->model,
                'requests' => (int) $row->requests,
                'input_tokens' => (int) $row->input_tokens,
                'output_tokens' => (int) $row->output_tokens,
                'cached_tokens' => (int) $row->cached_tokens,
                'total_tokens' => (int) $row->input_tokens + (int) $row->output_tokens,
                'estimated_cost' => $row->estimated_cost !== null ? round((float) $row->estimated_cost, 6) : null,
            ])
            ->all();

        $rawTrend = DB::table('ai_usage_logs')
            ->where('created_at', '>=', $since)
            ->whereIn('request_status', $successStatuses)
            ->selectRaw("
                DATE_FORMAT(created_at, '%Y-%m') as month_key,
                COUNT(*) as requests,
                COALESCE(SUM(input_tokens), 0) as input_tokens,
                COALESCE(SUM(output_tokens), 0) as output_tokens,
                COALESCE(SUM(cached_tokens), 0) as cached_tokens,
                SUM(estimated_cost) as estimated_cost
            ")
            ->groupBy('month_key')
            ->orderBy('month_key')
            ->get()
            ->keyBy('month_key');

        $monthlyTrend = [];
        for ($i = $months - 1; $i >= 0; $i--) {
            $cursor = now()->subMonths($i)->startOfMonth();
            $key = $cursor->format('Y-m');
            $row = $rawTrend->get($key);

            $monthlyTrend[] = [
                'month' => $key,
                'label' => $cursor->format('M Y'),
                'requests' => (int) ($row->requests ?? 0),
                'input_tokens' => (int) ($row->input_tokens ?? 0),
                'output_tokens' => (int) ($row->output_tokens ?? 0),
                'cached_tokens' => (int) ($row->cached_tokens ?? 0),
                'total_tokens' => (int) ($row->input_tokens ?? 0) + (int) ($row->output_tokens ?? 0),
                'estimated_cost' => ($row && $row->estimated_cost !== null) ? round((float) $row->estimated_cost, 6) : null,
            ];
        }

        return [
            'months' => $months,
            'totals' => [
                'succeeded_requests' => (int) ($totalsRow->succeeded_requests ?? 0),
                'failed_requests' => $failedRequests,
                'conversations_count' => $conversationsCount,
                'input_tokens' => $totalInput,
                'output_tokens' => $totalOutput,
                'cached_tokens' => $totalCached,
                'total_tokens' => $totalInput + $totalOutput,
                'cache_hit_rate' => $totalInput > 0 ? round(($totalCached / $totalInput) * 100, 1) : 0.0,
                'estimated_cost' => $totalCost,
                'avg_cost_per_conversation' => $avgCostPerConv,
                'currency' => 'USD',
                'pricing_available' => $hasPricedRows,
            ],
            'by_employee' => $byEmployee,
            'by_department' => $byDepartment,
            'by_model' => $byModel,
            'monthly_trend' => $monthlyTrend,
        ];
    }

    /**
     * @param  \Illuminate\Support\Collection<int, AIUsageLog>  $logs
     * @return array{input_tokens: int, output_tokens: int, cached_tokens: int, total_tokens: int, estimated_cost: float|null, currency: string, pricing_available: bool}
     */
    protected function aggregateLogs($logs, ?string $fallbackModel = null): array
    {
        $inputTokens = (int) $logs->sum('input_tokens');
        $outputTokens = (int) $logs->sum('output_tokens');
        $cachedTokens = (int) $logs->sum('cached_tokens');
        $currency = (string) ($logs->first()?->currency ?? ($fallbackModel ? ($this->resolveModelPricing($fallbackModel)['currency'] ?? 'USD') : 'USD'));

        $hasAnyCost = $logs->contains(static fn ($log) => $log->estimated_cost !== null);
        $hasUnknownCost = $logs->contains(static fn ($log) => $log->estimated_cost === null && ($log->input_tokens > 0 || $log->output_tokens > 0));

        $pricingAvailable = $hasAnyCost && ! $hasUnknownCost;
        if ($logs->isEmpty() && $fallbackModel !== null) {
            $pricing = $this->resolveModelPricing($fallbackModel);
            $pricingAvailable = $pricing !== null
                && is_numeric($pricing['input_per_million'] ?? null)
                && is_numeric($pricing['output_per_million'] ?? null);
        }

        return [
            'input_tokens' => $inputTokens,
            'output_tokens' => $outputTokens,
            'cached_tokens' => $cachedTokens,
            'total_tokens' => $inputTokens + $outputTokens,
            'estimated_cost' => $pricingAvailable ? round((float) $logs->sum('estimated_cost'), 6) : null,
            'currency' => $currency,
            'pricing_available' => $pricingAvailable,
        ];
    }

    /**
     * Match exact model key or versioned snapshot (e.g. "gpt-4.1-mini-2025-04-14" -> "gpt-4.1-mini").
     *
     * @return array<string, mixed>|null
     */
    protected function resolveModelPricing(string $model): ?array
    {
        $models = (array) config('ai.models', []);
        if (isset($models[$model]) && is_array($models[$model])) {
            return $models[$model];
        }

        foreach ($models as $key => $meta) {
            if (is_string($key) && str_starts_with($model, $key . '-') && is_array($meta)) {
                return $meta;
            }
        }

        $transcriptionPricing = (array) config('ai.transcription.pricing', []);
        if (isset($transcriptionPricing[$model]) && is_array($transcriptionPricing[$model])) {
            return $transcriptionPricing[$model];
        }

        foreach ($transcriptionPricing as $key => $meta) {
            if (is_string($key) && str_starts_with($model, $key . '-') && is_array($meta)) {
                return $meta;
            }
        }

        return null;
    }
}
