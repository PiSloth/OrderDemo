<?php

namespace App\AI\SqlIntelligence\Tools;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
use App\AI\SqlIntelligence\MetricRegistry;
use App\AI\SqlIntelligence\QueryExecutionService;
use App\AI\SqlIntelligence\QueryRegistry;
use App\Models\AI\AIConversation;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Throwable;

class SqlIntelligenceToolHandler
{
    public function __construct(
        protected MetricRegistry $metricRegistry,
        protected QueryRegistry $queryRegistry,
        protected QueryExecutionService $executionService,
        protected SqlIntelligenceToolRegistry $toolRegistry,
        protected AIService $aiService,
        protected AISettingsService $settingsService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * Execute a single tool call strictly under the authenticated $user's permissions and scope.
     *
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    public function executeToolCall(
        User $user,
        string $toolName,
        array $arguments = [],
        ?AIConversation $conversation = null
    ): array {
        try {
            return match ($toolName) {
                'get_available_metrics' => $this->handleGetAvailableMetrics($user, $arguments),
                'get_metric_definition' => $this->handleGetMetricDefinition($user, $arguments),
                'find_approved_query' => $this->handleFindApprovedQuery($user, $arguments),
                'execute_approved_analysis' => $this->handleExecuteApprovedAnalysis($user, $arguments, $conversation),
                'compare_periods' => $this->handleComparePeriods($user, $arguments, $conversation),
                default => [
                    'ok' => false,
                    'error_code' => 'unknown_tool',
                    'message' => "Tool [{$toolName}] is not supported.",
                ],
            };
        } catch (AnalysisException $e) {
            return [
                'ok' => false,
                'error_code' => $e->errorCode,
                'message' => $e->getMessage(),
            ];
        } catch (Throwable $e) {
            Log::warning('SQL Intelligence tool execution failed', [
                'tool' => $toolName,
                'user_id' => $user->id,
                'exception' => $e::class,
            ]);

            return [
                'ok' => false,
                'error_code' => 'execution_failed',
                'message' => 'Failed to execute tool safely.',
            ];
        }
    }

    /**
     * Run a bounded OpenAI tool-calling loop for a business analytics question.
     * Returns verified tool outputs and final model text (if produced), or null if no tool was called.
     *
     * @return array{answer: string, tool_results: array<int, array<string, mixed>>}|null
     */
    public function runToolLoop(
        User $user,
        string $prompt,
        ?AIConversation $conversation = null
    ): ?array {
        if (! config('ai.sql_intelligence.enabled', true)) {
            return null;
        }

        $maxRounds = max(1, min(6, (int) config('ai.sql_intelligence.max_tool_rounds', 4)));
        $model = $this->resolveToolModel();
        $today = now()->toDateString();

        $systemPrompt = "You are STT Excellent Workspace's Business SQL Intelligence Assistant. Today is {$today}. "
            . 'Use the provided tools to look up official metric definitions, find approved queries, execute verified analyses, or compare periods. '
            . 'Never fabricate numbers. Only report figures returned by tool outputs.';

        $inputItems = [];
        $toolResults = [];
        $finalAnswer = '';

        for ($round = 0; $round < $maxRounds; $round++) {
            $response = $this->aiService->generate(new AIRequest(
                model: $model,
                messages: [['role' => 'user', 'content' => $prompt]],
                systemPrompt: $systemPrompt,
                maxOutputTokens: 1000,
                userIdentifier: 'user:' . $user->id,
                tools: $this->toolRegistry->definitions(),
                inputItems: $inputItems,
            ));

            $this->usageService->recordSuccess($user, $conversation, null, $response);

            if ($response->toolCalls === []) {
                $finalAnswer = $response->content;
                break;
            }

            foreach ($response->toolCalls as $call) {
                $toolOutput = $this->executeToolCall($user, $call['name'], $call['arguments'], $conversation);
                $toolResults[] = [
                    'tool' => $call['name'],
                    'arguments' => $call['arguments'],
                    'result' => $toolOutput,
                ];

                $inputItems[] = [
                    'type' => 'function_call',
                    'call_id' => $call['call_id'],
                    'name' => $call['name'],
                    'arguments' => $call['raw_arguments'],
                ];
                $inputItems[] = [
                    'type' => 'function_call_output',
                    'call_id' => $call['call_id'],
                    'output' => (string) json_encode($toolOutput, JSON_UNESCAPED_UNICODE),
                ];
            }
        }

        if ($toolResults === []) {
            return null;
        }

        return [
            'answer' => $finalAnswer,
            'tool_results' => $toolResults,
        ];
    }

    /**
     * Continue a bounded tool-calling loop starting from tool calls already returned by OpenAI.
     *
     * @param  array<int, array{call_id: string, name: string, arguments: array<string, mixed>, raw_arguments: string}>  $initialToolCalls
     * @return array{answer: string, tool_results: array<int, array<string, mixed>>}
     */
    public function continueFromInitialToolCalls(
        User $user,
        string $prompt,
        array $initialToolCalls,
        ?AIConversation $conversation = null
    ): array {
        $maxRounds = max(1, min(6, (int) config('ai.sql_intelligence.max_tool_rounds', 4)));
        $model = $this->resolveToolModel();
        $today = now()->toDateString();

        $systemPrompt = "You are STT Excellent Workspace's Business SQL Intelligence Assistant. Today is {$today}. "
            . 'Use the provided tools to look up official metric definitions, find approved queries, execute verified analyses, or compare periods. '
            . 'Once you have executed the necessary query/comparison, stop calling tools and summarize concisely.';

        $inputItems = [];
        $toolResults = [];
        $finalAnswer = '';

        $pendingCalls = $initialToolCalls;

        for ($round = 0; $round < $maxRounds; $round++) {
            foreach ($pendingCalls as $call) {
                $toolOutput = $this->executeToolCall($user, $call['name'], $call['arguments'], $conversation);
                $toolResults[] = [
                    'tool' => $call['name'],
                    'arguments' => $call['arguments'],
                    'result' => $toolOutput,
                ];

                $inputItems[] = [
                    'type' => 'function_call',
                    'call_id' => $call['call_id'],
                    'name' => $call['name'],
                    'arguments' => $call['raw_arguments'],
                ];
                $inputItems[] = [
                    'type' => 'function_call_output',
                    'call_id' => $call['call_id'],
                    'output' => (string) json_encode($toolOutput, JSON_UNESCAPED_UNICODE),
                ];
            }

            // If we already executed an analysis or period comparison and this is the final allowed round, stop
            if ($round + 1 >= $maxRounds) {
                break;
            }

            $response = $this->aiService->generate(new AIRequest(
                model: $model,
                messages: [['role' => 'user', 'content' => $prompt]],
                systemPrompt: $systemPrompt,
                maxOutputTokens: 600,
                userIdentifier: 'user:' . $user->id,
                tools: $this->toolRegistry->definitions(),
                inputItems: $inputItems,
            ));

            $this->usageService->recordSuccess($user, $conversation, null, $response);

            if ($response->toolCalls === []) {
                $finalAnswer = $response->content;
                break;
            }

            $pendingCalls = $response->toolCalls;
        }

        return [
            'answer' => $finalAnswer,
            'tool_results' => $toolResults,
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    protected function handleGetAvailableMetrics(User $user, array $arguments): array
    {
        $domain = isset($arguments['domain']) ? (string) $arguments['domain'] : null;
        $metrics = $this->metricRegistry->forUser($user, $domain);

        return [
            'ok' => true,
            'count' => $metrics->count(),
            'metrics' => $metrics->map(static fn ($m): array => $m->toToolArray())->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    protected function handleGetMetricDefinition(User $user, array $arguments): array
    {
        $key = trim((string) ($arguments['metric_key'] ?? ''));
        $metric = $key !== '' ? $this->metricRegistry->findByKey($key, $user) : null;

        if (! $metric) {
            return [
                'ok' => false,
                'error_code' => 'not_found',
                'message' => "Metric [{$key}] not found or not authorized.",
            ];
        }

        return [
            'ok' => true,
            'metric' => $metric->toToolArray(),
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    protected function handleFindApprovedQuery(User $user, array $arguments): array
    {
        $search = isset($arguments['search']) ? (string) $arguments['search'] : null;
        $domain = isset($arguments['domain']) ? (string) $arguments['domain'] : null;
        $queries = $this->queryRegistry->searchApprovedForUser($user, $search, $domain);

        return [
            'ok' => true,
            'count' => $queries->count(),
            'queries' => $queries->map(static fn ($q): array => $q->toToolArray())->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    protected function handleExecuteApprovedAnalysis(User $user, array $arguments, ?AIConversation $conversation): array
    {
        $queryKey = trim((string) ($arguments['query_key'] ?? ''));
        $params = is_array($arguments['parameters'] ?? null) ? $arguments['parameters'] : [];

        $result = $this->executionService->execute($user, $queryKey, $params, $conversation);

        return [
            'ok' => true,
            'analysis' => $result,
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    protected function handleComparePeriods(User $user, array $arguments, ?AIConversation $conversation): array
    {
        $queryKey = trim((string) ($arguments['query_key'] ?? ''));
        $currentFrom = trim((string) ($arguments['current_from'] ?? ''));
        $currentTo = trim((string) ($arguments['current_to'] ?? ''));
        $previousFrom = trim((string) ($arguments['previous_from'] ?? ''));
        $previousTo = trim((string) ($arguments['previous_to'] ?? ''));
        $extraParams = is_array($arguments['parameters'] ?? null) ? $arguments['parameters'] : [];

        $result = $this->executionService->comparePeriods(
            $user,
            $queryKey,
            $currentFrom,
            $currentTo,
            $previousFrom,
            $previousTo,
            $extraParams,
            $conversation
        );

        return [
            'ok' => true,
            'comparison' => $result,
        ];
    }

    protected function resolveToolModel(): string
    {
        $configured = (string) $this->settingsService->get('complex_task_model', '');
        if ($configured !== '' && $this->aiService->isAllowedModel($configured)) {
            return $configured;
        }

        return $this->aiService->defaultModel();
    }
}
