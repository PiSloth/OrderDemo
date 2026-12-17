<?php

namespace App\DocumentIntelligence\Assistant;

use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AIUsageService;
use App\DocumentIntelligence\Contracts\VectorSearchInterface;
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
        protected VectorSearchInterface $searchService,
        protected ContextBuilder $contextBuilder,
        protected CitationBuilder $citationBuilder,
        protected AIService $aiService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * Execute permission-aware RAG question answering and return a grounded answer with validated citations.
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

        $userMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_USER,
            'content' => $trimmedQuestion,
            'status' => AIMessage::STATUS_COMPLETED,
            'metadata' => ['module' => 'document_intelligence'],
        ]);

        // 1. Permission-filtered hybrid retrieval (approved, current, indexed documents only)
        $topK = (int) config('document_intelligence.retrieval.top_k', 6);
        $retrieved = $this->searchService->search($user, $trimmedQuestion, $filters, $topK);

        // 2. Insufficient evidence short-circuit — never fabricate answers or citations
        if ($retrieved === []) {
            $assistantMessage = AIMessage::create([
                'conversation_id' => $conversation->id,
                'role' => AIMessage::ROLE_ASSISTANT,
                'content' => self::INSUFFICIENT_EVIDENCE_MESSAGE,
                'status' => AIMessage::STATUS_COMPLETED,
                'metadata' => [
                    'module' => 'document_intelligence',
                    'insufficient_evidence' => true,
                    'sources' => [],
                ],
            ]);

            $conversation->forceFill(['last_message_at' => now()])->save();

            return [
                'conversation_uuid' => $conversation->uuid,
                'message_id' => $assistantMessage->id,
                'answer' => $assistantMessage->content,
                'insufficient_evidence' => true,
                'citations' => [],
            ];
        }

        // 3. Build bounded context from retrieved chunks
        $built = $this->contextBuilder->build($retrieved);
        $usedChunks = $built['used_chunks'];

        $systemPrompt = 'You are the STT Company Document Intelligence Assistant. '
            . 'Answer the employee\'s question using ONLY the provided [SOURCE N] excerpts from authorized company documents. '
            . 'Cite sources inline using [SOURCE N] format (for example: [SOURCE 1]). '
            . 'If the provided sources do not contain enough information to answer the question, explicitly say so and do not invent policies, numbers, or citations.';

        $prompt = "Authorized Document Excerpts:\n\n{$built['context']}\n\n"
            . "Employee Question: {$trimmedQuestion}";

        $request = new AIRequest(
            model: $this->aiService->defaultModel(),
            messages: [['role' => 'user', 'content' => $prompt]],
            systemPrompt: $systemPrompt,
            maxOutputTokens: 1200,
            userIdentifier: 'user:' . $user->id,
        );

        $response = $this->aiService->generate($request);

        // 4. Validate citations strictly against retrieved chunks
        $citations = $this->citationBuilder->buildValidatedCitations($response->content, $usedChunks);
        $citationArrays = array_map(static fn ($c): array => $c->toArray(), $citations);

        $assistantMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => trim($response->content),
            'provider_response_id' => $response->providerResponseId,
            'input_tokens' => $response->inputTokens,
            'output_tokens' => $response->outputTokens,
            'cached_tokens' => $response->cachedTokens,
            'status' => AIMessage::STATUS_COMPLETED,
            'metadata' => [
                'module' => 'document_intelligence',
                'insufficient_evidence' => false,
                'sources' => $citationArrays,
            ],
        ]);

        $conversation->forceFill(['last_message_at' => now()])->save();
        $this->usageService->recordSuccess($user, $conversation, $assistantMessage, $response);

        return [
            'conversation_uuid' => $conversation->uuid,
            'message_id' => $assistantMessage->id,
            'answer' => $assistantMessage->content,
            'insufficient_evidence' => false,
            'citations' => $citationArrays,
            'usage' => [
                'input_tokens' => $response->inputTokens,
                'output_tokens' => $response->outputTokens,
            ],
        ];
    }
}
