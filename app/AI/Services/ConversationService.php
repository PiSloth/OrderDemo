<?php

namespace App\AI\Services;

use App\AI\Analysis\Registry\DatasetRegistry;
use App\AI\Analysis\Services\AIAnalysisOrchestrator;
use App\AI\Exceptions\AIProviderException;
use App\DocumentIntelligence\Assistant\CitationBuilder;
use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\Retrieval\ContextBuilder;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\AIUsageLog;
use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

class ConversationService
{
    public function __construct(
        protected AIService $aiService,
        protected AIUsageService $usageService,
        protected AISettingsService $settingsService,
        protected ConversationContextService $contextService,
        protected ModelRouterService $modelRouter,
        protected BusinessMetricsContextService $businessMetrics,
        protected AIAnalysisOrchestrator $analysisOrchestrator,
        protected DatasetRegistry $datasetRegistry,
        protected VectorSearchInterface $vectorSearch,
        protected ContextBuilder $documentContextBuilder,
        protected CitationBuilder $citationBuilder,
    ) {}

    public function listForUser(User $user, int $perPage = 20): LengthAwarePaginator
    {
        $perPage = max(1, min($perPage, 50));

        return AIConversation::query()
            ->where('user_id', $user->id)
            ->withCount('messages')
            ->orderByRaw('COALESCE(last_message_at, created_at) DESC')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function createForUser(User $user, ?string $title = null, ?string $model = null): AIConversation
    {
        $resolvedModel = $this->aiService->resolveModel($model);

        return AIConversation::create([
            'uuid' => (string) Str::uuid(),
            'user_id' => $user->id,
            'title' => $title !== null && trim($title) !== '' ? Str::limit(trim($title), 255, '') : null,
            'provider' => $this->aiService->providerName(),
            'model' => $resolvedModel,
            'status' => 'active',
            'last_message_at' => null,
        ]);
    }

    /**
     * Strictly scope conversation lookups to the owning user.
     * Prevents UUID guessing across users regardless of role (including super_admin).
     */
    public function findForUserOrFail(User $user, string $uuid, bool $withMessages = false): AIConversation
    {
        $query = AIConversation::query()
            ->where('uuid', $uuid)
            ->where('user_id', $user->id);

        if ($withMessages) {
            $query->with(['messages' => function ($q) {
                $q->where('role', '!=', AIMessage::ROLE_SYSTEM)->orderBy('id');
            }]);
        }

        $conversation = $query->first();

        if (! $conversation) {
            throw (new ModelNotFoundException())->setModel(AIConversation::class, [$uuid]);
        }

        return $conversation;
    }

    public function deleteForUser(User $user, string $uuid): void
    {
        $conversation = $this->findForUserOrFail($user, $uuid);
        $conversation->delete();
    }

    /**
     * Send a user message (or regenerate the last assistant response) synchronously.
     *
     * @return array{user_message: AIMessage, assistant_message: AIMessage, conversation: AIConversation, usage: array<string, mixed>}
     */
    public function sendMessage(
        User $user,
        AIConversation $conversation,
        ?string $content,
        ?string $model = null,
        bool $regenerate = false
    ): array {
        $this->usageService->assertWithinUserLimits($user, $this->settingsService);

        $userMessage = $this->persistTurnMessage($conversation, $content, $regenerate);
        $historyCount = AIMessage::where('conversation_id', $conversation->id)->count();

        $routing = $this->modelRouter->selectModel(
            requestedModel: $model,
            conversationModel: $conversation->model,
            promptText: (string) $userMessage->content,
            historyCount: $historyCount,
        );
        $resolvedModel = $routing['model'];

        $businessContext = $this->businessMetrics->buildCompactContextForUser($user, (string) $userMessage->content);
        $analysisOutcome = $this->analysisOrchestrator->resolveAndRun($user, (string) $userMessage->content, $conversation);
        $driveContext = $this->buildSttDriveContext($user, (string) $userMessage->content);
        $combinedContext = trim(implode("\n\n", array_filter([
            $businessContext,
            $analysisOutcome['context_block'] ?? null,
            $driveContext['context_block'] ?? null,
        ]))) ?: null;

        $optimized = $this->contextService->buildOptimizedContext($user, $conversation, $combinedContext);

        $requestId = (string) \Illuminate\Support\Str::uuid();
        $aiRequest = new \App\AI\DTOs\AIRequest(
            model: $resolvedModel,
            messages: $optimized['messages'],
            systemPrompt: $optimized['system_prompt'],
            maxOutputTokens: $optimized['max_output_tokens'],
            userIdentifier: 'user:' . $user->id,
            contextMetadata: [
                'summary_used' => $optimized['summary_used'],
                'complexity' => $routing['complexity'],
                'routed_automatically' => $routing['routed_automatically'],
            ],
            promptCacheKey: $optimized['prompt_cache_key'],
            requestId: $requestId,
        );

        $startedAt = microtime(true);
        try {
            $aiResponse = $this->aiService->generate($aiRequest);
        } catch (AIProviderException $e) {
            $failedMessage = $this->storeFailedAssistantMessage($conversation, $e->errorCode);
            $this->usageService->recordFailure(
                user: $user,
                conversation: $conversation,
                message: $failedMessage,
                provider: $this->aiService->providerName(),
                model: $resolvedModel,
                errorCode: $e->errorCode,
                status: $e->errorCode === AIProviderException::CODE_RATE_LIMITED
                    ? AIUsageLog::STATUS_RATE_LIMITED
                    : AIUsageLog::STATUS_FAILED,
                requestId: $requestId,
                latencyMs: (int) round((microtime(true) - $startedAt) * 1000),
            );

            throw $e;
        }

        $assistantMessage = DB::transaction(function () use ($conversation, $aiResponse, $resolvedModel, $routing, $optimized, $analysisOutcome, $driveContext) {
            $sources = [];
            if (! empty($driveContext['used_chunks'])) {
                $citations = $this->citationBuilder->buildValidatedCitations($aiResponse->content, $driveContext['used_chunks']);
                $sources = array_map(static fn ($c) => $c->toArray(), $citations);
            }

            $message = AIMessage::create([
                'conversation_id' => $conversation->id,
                'role' => AIMessage::ROLE_ASSISTANT,
                'content' => $aiResponse->content,
                'provider_response_id' => $aiResponse->providerResponseId,
                'input_tokens' => $aiResponse->inputTokens,
                'output_tokens' => $aiResponse->outputTokens,
                'cached_tokens' => $aiResponse->cachedTokens,
                'status' => AIMessage::STATUS_COMPLETED,
                'metadata' => array_merge($aiResponse->metadata, [
                    'finish_reason' => $aiResponse->finishReason,
                    'summary_used' => $optimized['summary_used'],
                    'complexity' => $routing['complexity'],
                    'routed_automatically' => $routing['routed_automatically'],
                    'analysis_report' => $analysisOutcome ? $analysisOutcome['result']->toArray() : null,
                    'sources' => $sources,
                ]),
            ]);

            $conversation->forceFill([
                'model' => $resolvedModel,
                'provider' => $aiResponse->provider,
                'last_message_at' => now(),
            ])->save();

            return $message;
        });

        $this->usageService->recordSuccess(
            user: $user,
            conversation: $conversation,
            message: $assistantMessage,
            response: $aiResponse
        );

        $conversation->refresh();

        return [
            'user_message' => $userMessage,
            'assistant_message' => $assistantMessage,
            'conversation' => $conversation,
            'usage' => $this->usageService->summaryForConversation($conversation),
        ];
    }

    /**
     * Stream a response via SSE callbacks and persist final state + token usage.
     *
     * @param  callable(string, array<string, mixed>): void  $emitEvent
     */
    public function streamMessage(
        User $user,
        AIConversation $conversation,
        ?string $content,
        callable $emitEvent,
        ?string $model = null,
        bool $regenerate = false
    ): void {
        $this->usageService->assertWithinUserLimits($user, $this->settingsService);

        $userMessage = $this->persistTurnMessage($conversation, $content, $regenerate);
        $historyCount = AIMessage::where('conversation_id', $conversation->id)->count();

        $routing = $this->modelRouter->selectModel(
            requestedModel: $model,
            conversationModel: $conversation->model,
            promptText: (string) $userMessage->content,
            historyCount: $historyCount,
        );
        $resolvedModel = $routing['model'];

        $businessContext = $this->businessMetrics->buildCompactContextForUser($user, (string) $userMessage->content);
        $analysisOutcome = $this->analysisOrchestrator->resolveAndRun($user, (string) $userMessage->content, $conversation);
        $driveContext = $this->buildSttDriveContext($user, (string) $userMessage->content);
        $combinedContext = trim(implode("\n\n", array_filter([
            $businessContext,
            $analysisOutcome['context_block'] ?? null,
            $driveContext['context_block'] ?? null,
        ]))) ?: null;

        $optimized = $this->contextService->buildOptimizedContext($user, $conversation, $combinedContext);

        $streamSources = [];
        if (! empty($driveContext['used_chunks'])) {
            $streamSources = array_map(
                static fn ($c) => $c->toArray(),
                $this->citationBuilder->buildValidatedCitations('', $driveContext['used_chunks'])
            );
        }

        $assistantMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => '',
            'status' => AIMessage::STATUS_STREAMING,
            'metadata' => [
                'sources' => $streamSources,
                'summary_used' => $optimized['summary_used'],
                'complexity' => $routing['complexity'],
                'analysis_report' => $analysisOutcome ? $analysisOutcome['result']->toArray() : null,
            ],
        ]);

        $emitEvent('meta', [
            'conversation_uuid' => $conversation->uuid,
            'conversation_title' => $conversation->title,
            'model' => $resolvedModel,
            'user_message_id' => $userMessage->id,
            'assistant_message_id' => $assistantMessage->id,
            'summary_used' => $optimized['summary_used'],
        ]);

        $aiRequest = new \App\AI\DTOs\AIRequest(
            model: $resolvedModel,
            messages: $optimized['messages'],
            systemPrompt: $optimized['system_prompt'],
            maxOutputTokens: $optimized['max_output_tokens'],
            userIdentifier: 'user:' . $user->id,
            contextMetadata: [
                'summary_used' => $optimized['summary_used'],
                'complexity' => $routing['complexity'],
            ],
            promptCacheKey: $optimized['prompt_cache_key'],
            requestId: $streamRequestId = (string) \Illuminate\Support\Str::uuid(),
        );

        $streamStartedAt = microtime(true);
        try {
            $aiResponse = $this->aiService->stream($aiRequest, function (string $delta) use ($emitEvent): void {
                $emitEvent('delta', ['text' => $delta]);
            });
        } catch (AIProviderException $e) {
            $assistantMessage->forceFill([
                'status' => AIMessage::STATUS_FAILED,
                'metadata' => array_merge($assistantMessage->metadata ?? [], [
                    'error_code' => $e->errorCode,
                    'request_id' => $streamRequestId,
                ]),
            ])->save();

            $this->usageService->recordFailure(
                user: $user,
                conversation: $conversation,
                message: $assistantMessage,
                provider: $this->aiService->providerName(),
                model: $resolvedModel,
                errorCode: $e->errorCode,
                status: $e->errorCode === AIProviderException::CODE_RATE_LIMITED
                    ? AIUsageLog::STATUS_RATE_LIMITED
                    : AIUsageLog::STATUS_FAILED,
                requestId: $streamRequestId,
                latencyMs: (int) round((microtime(true) - $streamStartedAt) * 1000),
            );

            $emitEvent('error', [
                'code' => $e->errorCode,
                'message' => $e->safeMessage,
                'assistant_message_id' => $assistantMessage->id,
            ]);

            return;
        }

        $finalStatus = $aiResponse->cancelled
            ? AIMessage::STATUS_CANCELLED
            : AIMessage::STATUS_COMPLETED;

        $assistantMessage->forceFill([
            'content' => $aiResponse->content,
            'provider_response_id' => $aiResponse->providerResponseId,
            'input_tokens' => $aiResponse->inputTokens,
            'output_tokens' => $aiResponse->outputTokens,
            'cached_tokens' => $aiResponse->cachedTokens,
            'status' => $finalStatus,
            'metadata' => array_merge($assistantMessage->metadata ?? [], $aiResponse->metadata, [
                'finish_reason' => $aiResponse->finishReason,
            ]),
        ])->save();

        $conversation->forceFill([
            'model' => $resolvedModel,
            'provider' => $aiResponse->provider,
            'last_message_at' => now(),
        ])->save();

        $this->usageService->recordSuccess(
            user: $user,
            conversation: $conversation,
            message: $assistantMessage,
            response: $aiResponse,
            status: $aiResponse->cancelled ? AIUsageLog::STATUS_CANCELLED : AIUsageLog::STATUS_SUCCEEDED
        );

        if (! $aiResponse->cancelled) {
            $emitEvent('done', [
                'conversation_uuid' => $conversation->uuid,
                'conversation_title' => $conversation->title,
                'message' => [
                    'id' => $assistantMessage->id,
                    'role' => $assistantMessage->role,
                    'content' => $assistantMessage->content,
                    'input_tokens' => $assistantMessage->input_tokens,
                    'output_tokens' => $assistantMessage->output_tokens,
                    'cached_tokens' => $assistantMessage->cached_tokens,
                    'status' => $assistantMessage->status,
                    'metadata' => $assistantMessage->metadata,
                    'created_at' => $assistantMessage->created_at?->toISOString(),
                ],
                'usage' => $this->usageService->summaryForConversation($conversation),
            ]);
        }
    }

    /**
     * Persist the incoming user message (or locate the latest user message on regenerate).
     */
    protected function persistTurnMessage(
        AIConversation $conversation,
        ?string $content,
        bool $regenerate
    ): AIMessage {
        if ($regenerate) {
            $latestMessage = $conversation->messages()->reorder()->orderByDesc('id')->first();
            if ($latestMessage && $latestMessage->role === AIMessage::ROLE_ASSISTANT) {
                $latestMessage->delete();
            }

            $userMessage = $conversation->messages()
                ->where('role', AIMessage::ROLE_USER)
                ->reorder()
                ->orderByDesc('id')
                ->first();

            if (! $userMessage) {
                throw AIProviderException::invalidRequest();
            }

            return $userMessage;
        }

        $trimmed = trim((string) $content);
        if ($trimmed === '') {
            throw AIProviderException::invalidRequest();
        }

        $userMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_USER,
            'content' => $trimmed,
            'status' => AIMessage::STATUS_COMPLETED,
        ]);

        if ($conversation->title === null || trim($conversation->title) === '') {
            $conversation->forceFill([
                'title' => $this->generateTitleFromPrompt($trimmed),
                'last_message_at' => now(),
            ])->save();
        } else {
            $conversation->forceFill([
                'last_message_at' => now(),
            ])->save();
        }

        return $userMessage;
    }

    protected function resolveConversationModel(AIConversation $conversation, ?string $requestedModel): string
    {
        if ($requestedModel !== null && trim($requestedModel) !== '') {
            return $this->aiService->resolveModel($requestedModel);
        }

        if ($this->aiService->isAllowedModel($conversation->model)) {
            return $conversation->model;
        }

        return $this->aiService->defaultModel();
    }

    protected function storeFailedAssistantMessage(AIConversation $conversation, string $errorCode): AIMessage
    {
        return AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => '',
            'status' => AIMessage::STATUS_FAILED,
            'metadata' => [
                'error_code' => $errorCode,
            ],
        ]);
    }

    protected function generateTitleFromPrompt(string $prompt): string
    {
        $singleLine = preg_replace('/\s+/u', ' ', trim($prompt)) ?? trim($prompt);

        return Str::limit($singleLine, 72, '...');
    }

    /**
     * Retrieve relevant AI-enabled STT Drive documents (uploaded files & Live Word SOPs)
     * for AI Chat context when the stt_drive_documents dataset is enabled in Allowed Database Registry.
     *
     * @return array{context_block: ?string, used_chunks: array<int, \App\DocumentIntelligence\DTOs\RetrievedChunkDTO>}
     */
    protected function buildSttDriveContext(User $user, string $prompt): array
    {
        if (! $this->datasetRegistry->isEnabled('stt_drive_documents')) {
            return ['context_block' => null, 'used_chunks' => []];
        }

        $trimmed = trim($prompt);
        if (mb_strlen($trimmed, 'UTF-8') < 3) {
            return ['context_block' => null, 'used_chunks' => []];
        }

        try {
            $retrieved = $this->vectorSearch->search($user, $trimmed, [], 4);
            if ($retrieved === []) {
                return ['context_block' => null, 'used_chunks' => []];
            }

            $built = $this->documentContextBuilder->build($retrieved);
            if (trim($built['context']) === '') {
                return ['context_block' => null, 'used_chunks' => []];
            }

            return [
                'context_block' => "AUTHORIZED STT DRIVE DOCUMENTS (AI-enabled company SOPs & files — use these to answer policy/procedure/document questions and cite [SOURCE N] when referenced):\n\n" . $built['context'],
                'used_chunks' => $built['used_chunks'],
            ];
        } catch (Throwable $e) {
            Log::warning('STT Drive AI context retrieval failed; continuing without document context', [
                'exception' => $e::class,
                'message' => $e->getMessage(),
            ]);

            return ['context_block' => null, 'used_chunks' => []];
        }
    }
}
