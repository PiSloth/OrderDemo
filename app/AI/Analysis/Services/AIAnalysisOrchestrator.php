<?php

namespace App\AI\Analysis\Services;

use App\AI\Analysis\DTOs\AnalysisResult;
use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\Analysis\Security\AnalysisAuthorizationService;
use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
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
        'issue', 'issues', 'erp', 'sla', 'ticket', 'incident', 'resolution',
    ];

    public function __construct(
        protected AIService $aiService,
        protected AISettingsService $settingsService,
        protected AIUsageService $usageService,
        protected AnalysisAuthorizationService $authService,
        protected AnalysisRunnerService $runnerService,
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
        if ($selection === null || empty($selection['analysis_id'])) {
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

        try {
            $response = $this->aiService->generate(new AIRequest(
                model: $selectorModel,
                messages: [['role' => 'user', 'content' => $selectorPrompt]],
                systemPrompt: 'You are a strict JSON router for a Laravel analytics registry. Respond ONLY with a single JSON object and no markdown fences.',
                maxOutputTokens: 220,
                userIdentifier: 'user:' . $user->id,
            ));

            $this->usageService->recordSuccess($user, $conversation, null, $response);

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
}
