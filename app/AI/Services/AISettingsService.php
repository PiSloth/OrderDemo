<?php

namespace App\AI\Services;

use App\Models\AI\AISetting;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schema;

class AISettingsService
{
    public const CACHE_KEY = 'stt_ai_settings_v1';

    /**
     * Return merged AI optimization & limit settings (DB overrides config defaults).
     *
     * @return array<string, mixed>
     */
    public function all(): array
    {
        $defaults = $this->defaults();

        if (! $this->tableExists()) {
            return $defaults;
        }

        $stored = Cache::remember(self::CACHE_KEY, 300, static function (): array {
            return AISetting::query()
                ->pluck('value', 'key')
                ->all();
        });

        $merged = $defaults;
        foreach ($stored as $key => $wrapped) {
            if (array_key_exists($key, $defaults) && is_array($wrapped) && array_key_exists('val', $wrapped)) {
                $merged[$key] = $wrapped['val'];
            }
        }

        return $merged;
    }

    public function get(string $key, mixed $fallback = null): mixed
    {
        $all = $this->all();

        return $all[$key] ?? $fallback;
    }

    /**
     * Persist admin-updated settings and clear cache.
     *
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    public function update(array $values, ?User $actor = null): array
    {
        $allowedKeys = array_keys($this->defaults());

        foreach ($values as $key => $value) {
            if (! in_array($key, $allowedKeys, true)) {
                continue;
            }

            AISetting::updateOrCreate(
                ['key' => $key],
                [
                    'value' => ['val' => $value],
                    'updated_by' => $actor?->id,
                ]
            );
        }

        Cache::forget(self::CACHE_KEY);

        return $this->all();
    }

    public function flushCache(): void
    {
        Cache::forget(self::CACHE_KEY);
    }

    /**
     * @return array<string, mixed>
     */
    public function defaults(): array
    {
        $opt = (array) config('ai.optimization', []);
        $provider = strtolower((string) config('ai.default_provider', 'openai'));
        $providerDefaultModel = (string) config("ai.providers.{$provider}.default_model", 'gpt-4.1-mini');

        return [
            'max_input_tokens' => (int) ($opt['max_input_tokens'] ?? 6000),
            'max_output_tokens' => (int) ($opt['max_output_tokens'] ?? config("ai.providers.{$provider}.max_output_tokens", 1500)),
            'recent_message_window' => (int) ($opt['recent_message_window'] ?? 8),
            'summary_trigger_messages' => (int) ($opt['summary_trigger_messages'] ?? 10),
            'concise_response_enabled' => (bool) ($opt['concise_response_enabled'] ?? true),
            'concise_response_instruction' => (string) ($opt['concise_response_instruction'] ?? 'Be concise, direct, and structured. Avoid filler or repeating the question unless needed for clarity.'),
            'prompt_caching_enabled' => (bool) ($opt['prompt_caching_enabled'] ?? true),
            'auto_model_routing_enabled' => (bool) ($opt['auto_model_routing_enabled'] ?? true),
            'simple_task_model' => (string) ($opt['routing'][$provider]['simple'] ?? $providerDefaultModel),
            'complex_task_model' => (string) ($opt['routing'][$provider]['complex'] ?? $providerDefaultModel),
            'daily_token_limit_per_user' => (int) ($opt['daily_token_limit_per_user'] ?? 0),
            'monthly_token_limit_per_user' => (int) ($opt['monthly_token_limit_per_user'] ?? 0),
            'enabled_datasets' => [
                'sales_analysis',
                'purchase_analysis',
                'inventory_analysis',
                'kpi_analysis',
                'sale_kpi_analysis',
                'todo_task_analysis',
                'erp_issue_analysis',
                'performance_analysis',
            ],
            'enabled_analyses' => [
                'sales_by_branch',
                'sales_by_staff',
                'sales_trend',
                'sales_growth',
                'sales_by_weekday',
                'purchase_by_supplier',
                'order_queue_summary',
                'inventory_stock_status',
                'kpi_employee_summary',
                'kpi_task_status_summary',
                'sale_kpi_target_vs_actual',
                'sale_kpi_daily_trend',
                'sale_kpi_by_weekday',
                'todo_task_status_summary',
                'todo_task_workload_by_user',
                'erp_issue_status_summary',
                'erp_issue_sla_by_department',
                'erp_issue_by_category',
                'erp_issue_by_assignee',
                'erp_issue_recent_list',
                'branch_performance_score',
            ],
        ];
    }

    protected function tableExists(): bool
    {
        try {
            return Schema::hasTable('ai_settings');
        } catch (\Throwable) {
            return false;
        }
    }
}
