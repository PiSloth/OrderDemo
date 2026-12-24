<?php

namespace App\DocumentIntelligence\Assistant;

use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AIUsageService;
use App\DocumentIntelligence\RAG\RagDiagnosticsService;
use App\DocumentIntelligence\RAG\RagPipelineService;
use App\DocumentIntelligence\RAG\ResponseValidatorService;
use App\DocumentIntelligence\Retrieval\ContextBuilder;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\User;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Str;

class DocumentAssistant
{
    public const INSUFFICIENT_EVIDENCE_MESSAGE = 'The authorized company documents do not provide enough information to answer this question accurately. Please check with the relevant department or verify that the document is approved and indexed.';

    public function __construct(
        protected RagPipelineService $ragPipeline,
        protected ContextBuilder $contextBuilder,
        protected ResponseValidatorService $responseValidator,
        protected RagDiagnosticsService $diagnostics,
        protected AIService $aiService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * Execute the 6-stage permission-aware RAG pipeline and return a grounded answer
     * with strictly validated citations, language consistency, and structured diagnostics.
     *
     * @param  array<string, mixed>  $filters  Optional document_uuid, department_id, category_id
     * @return array<string, mixed>
     */
    public function ask(
        User $user,
        string $question,
        ?string $conversationUuid = null,
        array $filters = []
    ): array {
        $startedAt = microtime(true);
        $requestId = (string) Str::uuid();
        $trimmedQuestion = trim($question);

        // Enforce strict per-user conversation ownership when continuing an existing thread
        if ($conversationUuid !== null && trim($conversationUuid) !== '') {
            $conversation = AIConversation::query()
                ->where('uuid', $conversationUuid)
                ->where('user_id', $user->id)
                ->first();

            if (! $conversation) {
                throw (new ModelNotFoundException())->setModel(AIConversation::class, [$conversationUuid]);
            }
        } else {
            $conversation = AIConversation::create([
                'uuid' => (string) Str::uuid(),
                'user_id' => $user->id,
                'title' => Str::limit($trimmedQuestion, 72, '...'),
                'provider' => $this->aiService->providerName(),
                'model' => $this->aiService->defaultModel(),
                'status' => 'active',
                'last_message_at' => now(),
            ]);
        }

        AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_USER,
            'content' => $trimmedQuestion,
            'status' => AIMessage::STATUS_COMPLETED,
            'metadata' => ['module' => 'document_intelligence'],
        ]);

        // Stages 1–4: Query Understanding -> Permission-Scoped Hybrid Retrieval -> Reranking -> Evidence Gate
        $pipeline = $this->ragPipeline->retrieveAndAssess($user, $trimmedQuestion, $filters);
        $analysis = $pipeline['analysis'];
        $retrieved = $pipeline['retrieved'];
        $evidence = $pipeline['evidence'];

        // Stage 4 Short-Circuit: Insufficient evidence — never generate unrelated procedures or attach citations
        if ($evidence->isInsufficient()) {
            $abstentionText = $this->ragPipeline->languagePolicy()->insufficientEvidenceMessage(
                $analysis->responseLanguage,
                $analysis->mainEntity
            );

            $validation = $this->responseValidator->validate(
                rawAnswer: $abstentionText,
                analysis: $analysis,
                evidence: $evidence,
                usedChunks: [],
            );

            $assistantMessage = AIMessage::create([
                'conversation_id' => $conversation->id,
                'role' => AIMessage::ROLE_ASSISTANT,
                'content' => $validation->answer,
                'status' => AIMessage::STATUS_COMPLETED,
                'metadata' => [
                    'module' => 'document_intelligence',
                    'insufficient_evidence' => true,
                    'evidence_status' => $evidence->status,
                    'response_language' => $analysis->responseLanguage,
                    'sources' => [],
                    'rag' => [
                        'request_id' => $requestId,
                        'detected_language' => $analysis->detectedLanguage,
                        'intent' => $analysis->intent,
                        'main_entity' => $analysis->mainEntity,
                        'evidence_status' => $evidence->status,
                    ],
                ],
            ]);

            $conversation->forceFill(['last_message_at' => now()])->save();

            $diagnostic = $this->diagnostics->record(
                requestId: $requestId,
                entryPoint: 'document_assistant',
                user: $user,
                conversation: $conversation,
                message: $assistantMessage,
                analysis: $analysis,
                retrievedCandidates: $retrieved,
                evidence: $evidence,
                validation: $validation,
                finalCitations: [],
                durationMs: (int) round((microtime(true) - $startedAt) * 1000),
            );

            if ($diagnostic) {
                $meta = $assistantMessage->metadata ?? [];
                $meta['rag']['diagnostic_id'] = $diagnostic->id;
                $assistantMessage->forceFill(['metadata' => $meta])->save();
            }

            return [
                'conversation_uuid' => $conversation->uuid,
                'message_id' => $assistantMessage->id,
                'diagnostic_id' => $diagnostic?->id,
                'answer' => $assistantMessage->content,
                'insufficient_evidence' => true,
                'evidence_status' => $evidence->status,
                'judge_status' => $evidence->judgeStatus,
                'citations' => [],
            ];
        }

        // Stage 5: Build bounded context from accepted, reranked chunks & generate grounded answer
        $built = $this->contextBuilder->build($evidence->acceptedChunks);
        $usedChunks = $built['used_chunks'];

        $systemPrompt = $this->ragPipeline->buildGroundedSystemPrompt($analysis, $evidence);
        $prompt = "Authorized Document Excerpts:\n\n{$built['context']}\n\n"
            . "Employee Question: {$trimmedQuestion}";

        $request = new AIRequest(
            model: $this->aiService->defaultModel(),
            messages: [['role' => 'user', 'content' => $prompt]],
            systemPrompt: $systemPrompt,
            maxOutputTokens: 1200,
            userIdentifier: 'user:' . $user->id,
            requestId: $requestId,
        );

        $response = $this->aiService->generate($request);

        // Stage 6: Validate language consistency, abstention detection, and strict source citations
        $validation = $this->responseValidator->validate(
            rawAnswer: $response->content,
            analysis: $analysis,
            evidence: $evidence,
            usedChunks: $usedChunks,
        );

        $citationArrays = array_map(static fn ($c): array => $c->toArray(), $validation->citations);

        $assistantMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => $validation->answer,
            'provider_response_id' => $response->providerResponseId,
            'input_tokens' => $response->inputTokens,
            'output_tokens' => $response->outputTokens,
            'cached_tokens' => $response->cachedTokens,
            'status' => AIMessage::STATUS_COMPLETED,
            'metadata' => [
                'module' => 'document_intelligence',
                'insufficient_evidence' => $validation->insufficientEvidence,
                'evidence_status' => $validation->insufficientEvidence ? 'insufficient' : $evidence->status,
                'response_language' => $analysis->responseLanguage,
                'sources' => $citationArrays,
                'rag' => [
                    'request_id' => $requestId,
                    'detected_language' => $analysis->detectedLanguage,
                    'intent' => $analysis->intent,
                    'main_entity' => $analysis->mainEntity,
                    'evidence_status' => $validation->insufficientEvidence ? 'insufficient' : $evidence->status,
                    'language_compliant' => $validation->languageCompliant,
                ],
            ],
        ]);

        $conversation->forceFill(['last_message_at' => now()])->save();
        $this->usageService->recordSuccess($user, $conversation, $assistantMessage, $response);

        $diagnostic = $this->diagnostics->record(
            requestId: $requestId,
            entryPoint: 'document_assistant',
            user: $user,
            conversation: $conversation,
            message: $assistantMessage,
            analysis: $analysis,
            retrievedCandidates: $retrieved,
            evidence: $evidence,
            validation: $validation,
            finalCitations: $validation->citations,
            durationMs: (int) round((microtime(true) - $startedAt) * 1000),
            generationInputTokens: (int) ($response->inputTokens ?? 0),
            generationOutputTokens: (int) ($response->outputTokens ?? 0),
        );

        if ($diagnostic) {
            $meta = $assistantMessage->metadata ?? [];
            $meta['rag']['diagnostic_id'] = $diagnostic->id;
            $assistantMessage->forceFill(['metadata' => $meta])->save();
        }

        return [
            'conversation_uuid' => $conversation->uuid,
            'message_id' => $assistantMessage->id,
            'diagnostic_id' => $diagnostic?->id,
            'answer' => $assistantMessage->content,
            'insufficient_evidence' => $validation->insufficientEvidence,
            'evidence_status' => $validation->insufficientEvidence ? 'insufficient' : $evidence->status,
            'judge_status' => $evidence->judgeStatus,
            'citations' => $citationArrays,
            'usage' => [
                'input_tokens' => $response->inputTokens,
                'output_tokens' => $response->outputTokens,
            ],
        ];
    }
}
