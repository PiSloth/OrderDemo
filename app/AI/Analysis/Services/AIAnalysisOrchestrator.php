<?php

namespace App\AI\Analysis\Services;

use App\AI\Analysis\DTOs\AnalysisResult;
use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\Analysis\Security\AnalysisAuthorizationService;
use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
use App\AI\SqlIntelligence\Tools\SqlIntelligenceToolHandler;
use App\AI\SqlIntelligence\Tools\SqlIntelligenceToolRegistry;
use App\Models\AI\AIConversation;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Throwable;

class AIAnalysisOrchestrator
{
    /**
     * Lightweight pre-filter so casual/general prompts incur zero extra AI intent calls.
     *
     * @var array<int, string>
     */
    protected const BUSINESS_INTENT_KEYWORDS = [
        'sale', 'sales', 'revenue', 'invoice', 'branch', 'staff', 'growth', 'trend',
        'purchase', 'supplier', 'spo', 'order', 'queue', 'stuck', 'grams',
        'inventory', 'stock', 'reorder', 'sku', 'low stock',
        'kpi', 'score', 'completion', 'on-time', 'performance', 'target', 'leaderboard',
        'sale kpi', 'achievement', 'daily target', 'gram', 'pcs', 'promote',
        'todo', 'task', 'tasks', 'overdue', 'assigned', 'workload', 'blocked',
        'issue', 'issues', 'erp', 'sla', 'ticket', 'incident', 'resolution', 'error', 'bug', 'it', 'category', 'module', 'assignee', 'resolver',
        'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun', 'monday', 'sunday', 'weekday', 'day of week', 'compare',
        // Myanmar business & analytics keywords
        'ရောင်း', 'အရောင်း', 'ရောင်းအား', 'ဆိုင်ခွဲ', 'ဆိုင်', 'ဘောက်ချာ', 'ဝင်ငွေ', 'ဂရမ်', 'ရွှေ',
        'အော်ဒါ', 'မှာယူ', 'ကုန်လက်ကျန်', 'လက်ကျန်', 'ပစ္စည်း',
        'ဝန်ထမ်း', 'ဌာန', 'တာဝန်', 'အလုပ်', 'ပြဿနာ', 'အမှတ်', 'အမှား', 'ဖြေရှင်း', 'စနစ်', 'ပိတ်ပြီး', 'မရ',
        'တနင်္လာ', 'တနင်္ဂနွေ', 'ဘယ်ရက်', 'နေ့အလိုက်', 'နှိုင်းယှဉ်',
    ];

    public function __construct(
        protected AIService $aiService,
        protected AISettingsService $settingsService,
        protected AIUsageService $usageService,
        protected AnalysisAuthorizationService $authService,
        protected AnalysisRunnerService $runnerService,
        protected SqlIntelligenceToolRegistry $sqlToolRegistry,
        protected SqlIntelligenceToolHandler $sqlToolHandler,
    ) {}

    /**
     * Detect if the user's prompt asks for an authorized business analysis, execute it in Laravel,
     * and return the verified AnalysisResult + grounding instructions for the final AI explanation.
     *
     * @return array{result: AnalysisResult, context_block: string}|null
     */
    public function resolveAndRun(
        User $user,
        string $prompt,
        ?AIConversation $conversation = null
    ): ?array {
        if (! $this->looksLikeBusinessDataQuestion($prompt)) {
            return null;
        }

        $authorizedAnalyses = $this->authService->authorizedAnalysesFor($user);
        if ($authorizedAnalyses === []) {
            return null;
        }

        $selection = $this->selectAnalysisViaAI($user, $prompt, $authorizedAnalyses, $conversation);
        if ($selection === null) {
            return null;
        }

        // Native Brick 2 OpenAI Tool Calling path
        if (! empty($selection['tool_calls']) && is_array($selection['tool_calls'])) {
            $toolLoop = $this->sqlToolHandler->continueFromInitialToolCalls(
                $user,
                $prompt,
                $selection['tool_calls'],
                $conversation
            );

            return $this->buildToolLoopOutcome($toolLoop['tool_results']);
        }

        if (empty($selection['analysis_id'])) {
            return null;
        }

        $analysisId = (string) $selection['analysis_id'];
        if (! isset($authorizedAnalyses[$analysisId])) {
            return null;
        }

        $parameters = is_array($selection['parameters'] ?? null) ? $selection['parameters'] : [];

        try {
            $result = $this->runnerService->run($user, $analysisId, $parameters, $conversation);
        } catch (AnalysisException $e) {
            Log::info('AI analysis runner declined or failed validation', [
                'user_id' => $user->id,
                'analysis_id' => $analysisId,
                'error_code' => $e->errorCode,
            ]);

            return null;
        }

        return [
            'result' => $result,
            'context_block' => $this->formatGroundingContext($result),
        ];
    }

    public function looksLikeBusinessDataQuestion(string $prompt): bool
    {
        $lower = mb_strtolower($prompt);
        foreach (self::BUSINESS_INTENT_KEYWORDS as $keyword) {
            if (str_contains($lower, $keyword)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, \App\AI\Analysis\DTOs\AnalysisDefinition>  $authorizedAnalyses
     * @return array{analysis_id: string|null, parameters: array<string, mixed>}|null
     */
    protected function selectAnalysisViaAI(
        User $user,
        string $prompt,
        array $authorizedAnalyses,
        ?AIConversation $conversation
    ): ?array {
        $catalog = [];
        foreach ($authorizedAnalyses as $analysis) {
            $catalog[] = [
                'analysis_id' => $analysis->id,
                'dataset_id' => $analysis->datasetId,
                'description' => $analysis->description,
                'default_days' => $analysis->defaultDateRangeDays,
            ];
        }

        $today = now()->toDateString();
        $selectorPrompt = "Today is {$today}.\n"
            . "Authorized analyses catalog (JSON):\n" . json_encode($catalog, JSON_UNESCAPED_UNICODE) . "\n\n"
            . "Employee question: \"{$prompt}\"\n\n"
            . 'Return ONLY valid JSON with keys: {"analysis_id": string|null, "parameters": {"date_from": "YYYY-MM-DD"|null, "date_to": "YYYY-MM-DD"|null, "limit": int|null, "only_low_stock": bool|null}}. '
            . 'Set analysis_id to null if the question does not require querying any listed analysis. Never invent an analysis_id not in the catalog.';

        $simpleModel = (string) $this->settingsService->get('simple_task_model', '');
        $selectorModel = $this->aiService->isAllowedModel($simpleModel)
            ? $simpleModel
            : $this->aiService->defaultModel();

        $useSqlTools = config('ai.sql_intelligence.enabled', true)
            && $this->aiService->providerName() === 'openai';

        try {
            $response = $this->aiService->generate(new AIRequest(
                model: $selectorModel,
                messages: [['role' => 'user', 'content' => $selectorPrompt]],
                systemPrompt: $useSqlTools
                    ? 'You are an analytics router for STT Excellent Workspace. Either call the provided Business SQL Intelligence tools (preferred for approved queries, metric definitions, and period comparisons) OR respond with a single JSON object {"analysis_id": string|null, "parameters": {...}} with no markdown fences.'
                    : 'You are a strict JSON router for a Laravel analytics registry. Respond ONLY with a single JSON object and no markdown fences.',
                maxOutputTokens: 260,
                userIdentifier: 'user:' . $user->id,
                tools: $useSqlTools ? $this->sqlToolRegistry->definitions() : [],
            ));

            $this->usageService->recordSuccess($user, $conversation, null, $response);

            if ($response->toolCalls !== []) {
                return [
                    'analysis_id' => null,
                    'parameters' => [],
                    'tool_calls' => $response->toolCalls,
                ];
            }

            $decoded = $this->decodeJsonObject($response->content);
            if (! is_array($decoded) || empty($decoded['analysis_id']) || ! is_string($decoded['analysis_id'])) {
                return null;
            }

            $rawParams = is_array($decoded['parameters'] ?? null) ? $decoded['parameters'] : [];
            $cleanParams = array_filter($rawParams, static fn ($v) => $v !== null && $v !== '');

            return [
                'analysis_id' => trim($decoded['analysis_id']),
                'parameters' => $cleanParams,
            ];
        } catch (Throwable $e) {
            Log::warning('AI analysis intent selector failed; falling back to normal chat', [
                'user_id' => $user->id,
                'exception' => $e::class,
            ]);

            return null;
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    protected function decodeJsonObject(string $raw): ?array
    {
        $trimmed = trim($raw);
        if (str_starts_with($trimmed, '```')) {
            $trimmed = preg_replace('/^```(?:json)?\s*/i', '', $trimmed) ?? $trimmed;
            $trimmed = preg_replace('/\s*```$/', '', $trimmed) ?? $trimmed;
        }

        $decoded = json_decode(trim($trimmed), true);
        if (is_array($decoded)) {
            return $decoded;
        }

        if (preg_match('/\{.*\}/s', $trimmed, $match)) {
            $decoded = json_decode($match[0], true);
            if (is_array($decoded)) {
                return $decoded;
            }
        }

        return null;
    }

    protected function formatGroundingContext(AnalysisResult $result): string
    {
        $payload = json_encode($result->toArray(), JSON_UNESCAPED_UNICODE);

        return "AUTHORITATIVE LARAVEL ANALYSIS RESULT (DO NOT INVENT OR MODIFY ANY NUMBERS):\n"
            . "{$payload}\n\n"
            . "Structure your answer clearly with:\n"
            . "1. Executive Summary\n"
            . "2. Key Metrics (matching exact numbers above)\n"
            . "3. Important Observations & Comparisons\n"
            . "4. Actionable Recommendations (only if supported by the data)\n"
            . "5. Note if rows are empty or scoped to the user's branch/account.";
    }

    /**
     * Convert verified Brick 2 SQL Intelligence tool outputs into an AnalysisResult + grounding context.
     *
     * @param  array<int, array<string, mixed>>  $toolResults
     * @return array{result: AnalysisResult, context_block: string}|null
     */
    protected function buildToolLoopOutcome(array $toolResults): ?array
    {
        if ($toolResults === []) {
            return null;
        }

        // Prefer the last successful execute_approved_analysis or compare_periods payload for structured report card
        $primaryResult = null;
        foreach (array_reverse($toolResults) as $entry) {
            $res = $entry['result'] ?? [];
            if (! ($res['ok'] ?? false)) {
                continue;
            }

            if ($entry['tool'] === 'execute_approved_analysis' && is_array($res['analysis'] ?? null)) {
                $a = $res['analysis'];
                $primaryResult = new AnalysisResult(
                    datasetId: 'sql:' . ($a['domain'] ?? 'business'),
                    analysisId: (string) ($a['query_key'] ?? 'sql_analysis'),
                    title: (string) ($a['title'] ?? 'Business SQL Analysis'),
                    summaryMetrics: (array) ($a['summary_metrics'] ?? []),
                    rows: (array) ($a['rows'] ?? []),
                    period: is_array($a['period'] ?? null) ? $a['period'] : [],
                    scopeApplied: (array) ($a['scope_applied'] ?? []),
                    chart: is_array($a['chart'] ?? null) ? $a['chart'] : null,
                    metadata: [
                        'source' => 'sql_intelligence',
                        'cache_hit' => (bool) ($a['cache_hit'] ?? false),
                        'query_version' => (int) ($a['query_version'] ?? 1),
                    ],
                );
                break;
            }

            if ($entry['tool'] === 'compare_periods' && is_array($res['comparison'] ?? null)) {
                $c = $res['comparison'];
                $summaryMetrics = [];
                foreach (($c['comparison'] ?? []) as $metric => $stats) {
                    $summaryMetrics["{$metric}_current"] = $stats['current'] ?? 0;
                    $summaryMetrics["{$metric}_previous"] = $stats['previous'] ?? 0;
                    $summaryMetrics["{$metric}_pct_change"] = $stats['pct_change'] ?? 0;
                }

                $primaryResult = new AnalysisResult(
                    datasetId: 'sql:' . ($c['domain'] ?? 'business'),
                    analysisId: (string) ($c['query_key'] ?? 'period_comparison'),
                    title: ((string) ($c['title'] ?? 'Period Comparison')) . ' (Period Comparison)',
                    summaryMetrics: $summaryMetrics,
                    rows: (array) ($c['current_rows'] ?? []),
                    period: is_array($c['current_period'] ?? null) ? $c['current_period'] : [],
                    scopeApplied: (array) ($c['scope_applied'] ?? []),
                    metadata: [
                        'source' => 'sql_intelligence',
                        'previous_period' => $c['previous_period'] ?? null,
                        'comparison' => $c['comparison'] ?? [],
                    ],
                );
                break;
            }
        }

        // Fallback if only metadata tools (get_available_metrics / get_metric_definition / find_approved_query) ran
        if ($primaryResult === null) {
            $primaryResult = new AnalysisResult(
                datasetId: 'sql:metadata',
                analysisId: 'sql_intelligence_lookup',
                title: 'Business Metric & Query Registry Lookup',
                summaryMetrics: ['tool_calls_executed' => count($toolResults)],
                rows: [],
                period: [],
                scopeApplied: [],
                metadata: ['source' => 'sql_intelligence'],
            );
        }

        $payload = json_encode([
            'primary_report' => $primaryResult->toArray(),
            'tool_outputs' => $toolResults,
        ], JSON_UNESCAPED_UNICODE);

        $contextBlock = "AUTHORITATIVE LARAVEL SQL INTELLIGENCE TOOL RESULTS (DO NOT INVENT OR MODIFY ANY NUMBERS):\n"
            . "{$payload}\n\n"
            . "Structure your answer clearly with:\n"
            . "1. Executive Summary\n"
            . "2. Key Metrics & Period Comparisons (matching exact numbers above)\n"
            . "3. Important Observations\n"
            . "4. Actionable Recommendations (only if supported by the data)\n"
            . "5. Note if rows are empty or scoped to the user's branch/account.";

        return [
            'result' => $primaryResult,
            'context_block' => $contextBlock,
        ];
    }
}
