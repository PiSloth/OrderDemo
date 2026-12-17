<?php

namespace App\AI\Services;

use App\Models\User;

/**
 * Laravel Business Service seam for pre-calculating database metrics in SQL/PHP
 * so compact, verified aggregates are provided to AI instead of raw database records.
 * Future RAG and domain modules (Orders, KPI, Inventory, Documents) plug in here
 * while strictly enforcing per-user permissions.
 */
class BusinessMetricsContextService
{
    public function __construct(
        protected AIUsageService $usageService,
    ) {}

    /**
     * Return a compact JSON summary of pre-calculated workspace context authorized for $user.
     * Returns null when no extra DB aggregation is needed for the current turn.
     */
    public function buildCompactContextForUser(User $user, string $prompt): ?string
    {
        $lower = mb_strtolower($prompt);

        // Example built-in aggregate: if the employee asks about their own AI token usage,
        // compute exact numbers in MySQL via AIUsageService instead of sending raw log rows.
        if (str_contains($lower, 'my ai usage') || str_contains($lower, 'my token usage')) {
            $summary = $this->usageService->summaryForUser($user, 30);

            return json_encode([
                'user_ai_usage_last_30_days' => [
                    'requests' => $summary['succeeded_requests'],
                    'input_tokens' => $summary['input_tokens'],
                    'output_tokens' => $summary['output_tokens'],
                    'cached_tokens' => $summary['cached_tokens'] ?? 0,
                    'estimated_cost' => $summary['estimated_cost'],
                    'currency' => $summary['currency'],
                ],
            ], JSON_UNESCAPED_UNICODE);
        }

        return null;
    }
}
