<?php

namespace App\AI\Services;

use App\AI\Analysis\Services\AIAnalysisOrchestrator;
use App\AI\Exceptions\AIProviderException;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\AIUsageLog;
use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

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
        $combinedContext = trim(implode("\n\n", array_filter([
            $businessContext,
            $analysisOutcome['context_block'] ?? null,
        ]))) ?: null;

        $optimized = $this->contextService->buildOptimizedContext($user, $conversation, $combinedContext);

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
        );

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
                    : AIUsageLog::STATUS_FAILED
            );

            throw $e;
        }

        $assistantMessage = DB::transaction(function () use ($conversation, $aiResponse, $resolvedModel, $routing, $optimized, $analysisOutcome) {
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
                    'sources' => [], // Reserved for future RAG citations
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
        $combinedContext = trim(implode("\n\n", array_filter([
            $businessContext,
            $analysisOutcome['context_block'] ?? null,
        ]))) ?: null;

        $optimized = $this->contextService->buildOptimizedContext($user, $conversation, $combinedContext);

        $assistantMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => '',
            'status' => AIMessage::STATUS_STREAMING,
            'metadata' => [
                'sources' => [],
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
        );

        try {
            $aiResponse = $this->aiService->stream($aiRequest, function (string $delta) use ($emitEvent): void {
                $emitEvent('delta', ['text' => $delta]);
            });
        } catch (AIProviderException $e) {
            $assistantMessage->forceFill([
                'status' => AIMessage::STATUS_FAILED,
                'metadata' => array_merge($assistantMessage->metadata ?? [], [
                    'error_code' => $e->errorCode,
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
                    : AIUsageLog::STATUS_FAILED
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
}
