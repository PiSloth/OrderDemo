<?php

namespace App\AI\Services;

use App\AI\Analysis\Registry\DatasetRegistry;
use App\AI\Analysis\Services\AIAnalysisOrchestrator;
use App\AI\Exceptions\AIProviderException;
use App\DocumentIntelligence\Assistant\CitationBuilder;
use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\RAG\RagDiagnosticsService;
use App\DocumentIntelligence\RAG\RagPipelineService;
use App\DocumentIntelligence\RAG\ResponseValidatorService;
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
        protected RagPipelineService $ragPipeline,
        protected ResponseValidatorService $ragResponseValidator,
        protected RagDiagnosticsService $ragDiagnostics,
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
        $driveContext = $this->buildSttDriveContext($user, (string) $userMessage->content, $analysisOutcome !== null);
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

        $ragValidation = null;
        $assistantMessage = DB::transaction(function () use ($conversation, $aiResponse, $resolvedModel, $routing, $optimized, $analysisOutcome, $driveContext, &$ragValidation) {
            $sources = [];
            $finalContent = $aiResponse->content;
            $ragMeta = null;

            if (! empty($driveContext['rag_context'])) {
                $ragCtx = $driveContext['rag_context'];
                if (! empty($driveContext['used_chunks'])) {
                    $ragValidation = $this->ragResponseValidator->validate(
                        rawAnswer: $aiResponse->content,
                        analysis: $ragCtx['analysis'],
                        evidence: $ragCtx['evidence'],
                        usedChunks: $driveContext['used_chunks'],
                    );
                    $finalContent = $ragValidation->answer;
                    $sources = array_map(static fn ($c) => $c->toArray(), $ragValidation->citations);
                    $ragMeta = [
                        'evidence_status' => $ragValidation->insufficientEvidence ? 'insufficient' : $ragCtx['evidence']->status,
                        'detected_language' => $ragCtx['analysis']->detectedLanguage,
                        'response_language' => $ragCtx['analysis']->responseLanguage,
                        'language_compliant' => $ragValidation->languageCompliant,
                    ];
                } else {
                    $ragMeta = [
                        'evidence_status' => $ragCtx['evidence']->status,
                        'detected_language' => $ragCtx['analysis']->detectedLanguage,
                        'response_language' => $ragCtx['analysis']->responseLanguage,
                    ];
                }
            }

            $message = AIMessage::create([
                'conversation_id' => $conversation->id,
                'role' => AIMessage::ROLE_ASSISTANT,
                'content' => $finalContent,
                'provider_response_id' => $aiResponse->providerResponseId,
                'input_tokens' => $aiResponse->inputTokens,
                'output_tokens' => $aiResponse->outputTokens,
                'cached_tokens' => $aiResponse->cachedTokens,
                'status' => AIMessage::STATUS_COMPLETED,
                'metadata' => array_merge($aiResponse->metadata, array_filter([
                    'finish_reason' => $aiResponse->finishReason,
                    'summary_used' => $optimized['summary_used'],
                    'complexity' => $routing['complexity'],
                    'routed_automatically' => $routing['routed_automatically'],
                    'analysis_report' => $analysisOutcome ? $analysisOutcome['result']->toArray() : null,
                    'sources' => $sources,
                    'rag' => $ragMeta,
                ], static fn ($v, $k) => $v !== null || in_array($k, ['analysis_report', 'sources', 'summary_used', 'routed_automatically'], true), ARRAY_FILTER_USE_BOTH)),
            ]);

            $conversation->forceFill([
                'model' => $resolvedModel,
                'provider' => $aiResponse->provider,
                'last_message_at' => now(),
            ])->save();

            return $message;
        });

        if (! empty($driveContext['rag_context'])) {
            $ragCtx = $driveContext['rag_context'];
            $diagnostic = $this->ragDiagnostics->record(
                requestId: $requestId,
                entryPoint: 'workspace_chat',
                user: $user,
                conversation: $conversation,
                message: $assistantMessage,
                analysis: $ragCtx['analysis'],
                retrievedCandidates: $ragCtx['retrieved'],
                evidence: $ragCtx['evidence'],
                validation: $ragValidation,
                finalCitations: $ragValidation?->citations ?? [],
                durationMs: (int) round((microtime(true) - $startedAt) * 1000),
                generationInputTokens: (int) ($aiResponse->inputTokens ?? 0),
                generationOutputTokens: (int) ($aiResponse->outputTokens ?? 0),
            );

            if ($diagnostic) {
                $meta = $assistantMessage->metadata ?? [];
                $meta['rag']['diagnostic_id'] = $diagnostic->id;
                $assistantMessage->forceFill(['metadata' => $meta])->save();
            }
        }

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
        $driveContext = $this->buildSttDriveContext($user, (string) $userMessage->content, $analysisOutcome !== null);
        $combinedContext = trim(implode("\n\n", array_filter([
            $businessContext,
            $analysisOutcome['context_block'] ?? null,
            $driveContext['context_block'] ?? null,
        ]))) ?: null;

        $optimized = $this->contextService->buildOptimizedContext($user, $conversation, $combinedContext);

        // Do not attach pre-generation sources; validate strictly against the final streamed content on completion.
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

        $validatedSources = [];
        $finalStreamContent = $aiResponse->content;
        $ragValidation = null;
        $ragMeta = null;

        if (! empty($driveContext['rag_context'])) {
            $ragCtx = $driveContext['rag_context'];
            if (! empty($driveContext['used_chunks']) && ! $aiResponse->cancelled) {
                $ragValidation = $this->ragResponseValidator->validate(
                    rawAnswer: $aiResponse->content,
                    analysis: $ragCtx['analysis'],
                    evidence: $ragCtx['evidence'],
                    usedChunks: $driveContext['used_chunks'],
                );
                $finalStreamContent = $ragValidation->answer;
                $validatedSources = array_map(static fn ($c) => $c->toArray(), $ragValidation->citations);
                $ragMeta = [
                    'evidence_status' => $ragValidation->insufficientEvidence ? 'insufficient' : $ragCtx['evidence']->status,
                    'detected_language' => $ragCtx['analysis']->detectedLanguage,
                    'response_language' => $ragCtx['analysis']->responseLanguage,
                    'language_compliant' => $ragValidation->languageCompliant,
                ];
            } else {
                $ragMeta = [
                    'evidence_status' => $ragCtx['evidence']->status,
                    'detected_language' => $ragCtx['analysis']->detectedLanguage,
                    'response_language' => $ragCtx['analysis']->responseLanguage,
                ];
            }
        }

        $assistantMessage->forceFill([
            'content' => $finalStreamContent,
            'provider_response_id' => $aiResponse->providerResponseId,
            'input_tokens' => $aiResponse->inputTokens,
            'output_tokens' => $aiResponse->outputTokens,
            'cached_tokens' => $aiResponse->cachedTokens,
            'status' => $finalStatus,
            'metadata' => array_merge($assistantMessage->metadata ?? [], $aiResponse->metadata, array_filter([
                'finish_reason' => $aiResponse->finishReason,
                'sources' => $validatedSources,
                'rag' => $ragMeta,
            ], static fn ($v, $k) => $v !== null || $k === 'sources', ARRAY_FILTER_USE_BOTH)),
        ])->save();

        if (! empty($driveContext['rag_context'])) {
            $ragCtx = $driveContext['rag_context'];
            $diagnostic = $this->ragDiagnostics->record(
                requestId: $streamRequestId,
                entryPoint: 'workspace_chat',
                user: $user,
                conversation: $conversation,
                message: $assistantMessage,
                analysis: $ragCtx['analysis'],
                retrievedCandidates: $ragCtx['retrieved'],
                evidence: $ragCtx['evidence'],
                validation: $ragValidation,
                finalCitations: $ragValidation?->citations ?? [],
                durationMs: (int) round((microtime(true) - $streamStartedAt) * 1000),
                generationInputTokens: (int) ($aiResponse->inputTokens ?? 0),
                generationOutputTokens: (int) ($aiResponse->outputTokens ?? 0),
            );

            if ($diagnostic) {
                $meta = $assistantMessage->metadata ?? [];
                $meta['rag']['diagnostic_id'] = $diagnostic->id;
                $assistantMessage->forceFill(['metadata' => $meta])->save();
            }
        }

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
     * through the controlled 6-stage RAG pipeline when `stt_drive_documents` is enabled.
     *
     * @return array{
     *   context_block: ?string,
     *   used_chunks: array<int, \App\DocumentIntelligence\DTOs\RetrievedChunkDTO>,
     *   rag_context: ?array<string, mixed>
     * }
     */
    protected function buildSttDriveContext(User $user, string $prompt, bool $hasBusinessAnalysis = false): array
    {
        if (! $this->datasetRegistry->isEnabled('stt_drive_documents')) {
            return ['context_block' => null, 'used_chunks' => [], 'rag_context' => null];
        }

        $trimmed = trim($prompt);
        if (mb_strlen($trimmed, 'UTF-8') < 3) {
            return ['context_block' => null, 'used_chunks' => [], 'rag_context' => null];
        }

        try {
            $pipeline = $this->ragPipeline->retrieveAndAssess($user, $trimmed, [], 10);
            $analysis = $pipeline['analysis'];
            $retrieved = $pipeline['retrieved'];
            $evidence = $pipeline['evidence'];

            $ragContext = [
                'analysis' => $analysis,
                'retrieved' => $retrieved,
                'evidence' => $evidence,
            ];

            if ($evidence->isInsufficient()) {
                // Never inject irrelevant chunks. If this is an internal company procedure inquiry
                // and no local DB analysis ran, instruct the assistant to abstain cleanly in the user's language.
                if (! $hasBusinessAnalysis && $analysis->isCompanyProcedureQuery) {
                    $langPolicy = $this->ragPipeline->languagePolicy()->systemPromptInstruction(
                        responseLanguage: $analysis->responseLanguage,
                        detectedLanguage: $analysis->detectedLanguage,
                        explicitOverride: $analysis->explicitLanguageOverride,
                    );

                    return [
                        'context_block' => "COMPANY KNOWLEDGE BASE STATUS: INSUFFICIENT EVIDENCE.\n"
                            . "No authorized company document directly establishes the procedure or policy requested by the employee.\n"
                            . "Do NOT invent internal company procedures, approval steps, email addresses, or policies, and do NOT substitute a different subject's procedure.\n"
                            . "Clearly inform the employee that the company knowledge base does not contain sufficient documentation for this request and advise confirming with the responsible department.\n\n"
                            . $langPolicy,
                        'used_chunks' => [],
                        'rag_context' => $ragContext,
                    ];
                }

                return ['context_block' => null, 'used_chunks' => [], 'rag_context' => $ragContext];
            }

            $built = $this->documentContextBuilder->build($evidence->acceptedChunks);
            if (trim($built['context']) === '') {
                return ['context_block' => null, 'used_chunks' => [], 'rag_context' => $ragContext];
            }

            $langPolicy = $this->ragPipeline->languagePolicy()->systemPromptInstruction(
                responseLanguage: $analysis->responseLanguage,
                detectedLanguage: $analysis->detectedLanguage,
                explicitOverride: $analysis->explicitLanguageOverride,
            );

            $partialNote = $evidence->isPartiallySufficient()
                ? "\nPARTIAL EVIDENCE: Only answer facts directly supported by the excerpts below and clearly state what is missing ({$evidence->missingInformation}).\n"
                : '';

            return [
                'context_block' => "AUTHORIZED STT DRIVE DOCUMENTS (use ONLY facts directly supporting the employee's requested subject and action; never substitute a different procedure; cite [SOURCE N] ONLY when directly supported):\n"
                    . $partialNote . "\n"
                    . $built['context'] . "\n\n"
                    . $langPolicy,
                'used_chunks' => $built['used_chunks'],
                'rag_context' => $ragContext,
            ];
        } catch (Throwable $e) {
            Log::warning('STT Drive AI context retrieval failed; continuing without document context', [
                'exception' => $e::class,
                'message' => $e->getMessage(),
            ]);

            return ['context_block' => null, 'used_chunks' => [], 'rag_context' => null];
        }
    }
}
