<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\AI\Exceptions\AIProviderException;
use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Summarization\DocumentSummarizer;
use App\Http\Controllers\Controller;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

class DocumentAssistantController extends Controller
{
    public function __construct(
        protected DocumentService $documentService,
        protected DocumentSummarizer $summarizer,
        protected DocumentAssistant $assistant,
    ) {}

    public function summarize(Request $request, string $uuid): JsonResponse
    {
        $validated = $request->validate([
            'mode' => ['nullable', 'string', 'in:short,detailed,key_points,procedures,dates_responsibilities'],
            'revision_id' => ['nullable', 'integer'],
        ]);

        $doc = $this->documentService->findByUuidOrFail($uuid);

        try {
            $result = $this->summarizer->summarize(
                user: $request->user(),
                document: $doc,
                mode: (string) ($validated['mode'] ?? DocumentSummarizer::MODE_SHORT),
                revisionId: isset($validated['revision_id']) ? (int) $validated['revision_id'] : null,
            );
        } catch (AuthorizationException $e) {
            return response()->json(['message' => $e->getMessage()], 403);
        } catch (AIProviderException $e) {
            return response()->json(['message' => $e->safeMessage, 'error_code' => $e->errorCode], $e->httpStatus);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['data' => $result->toArray()]);
    }

    public function ask(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'question' => ['required', 'string', 'min:2', 'max:2000'],
            'conversation_uuid' => ['nullable', 'uuid'],
            'document_uuid' => ['nullable', 'uuid'],
            'department_id' => ['nullable', 'integer'],
            'category_id' => ['nullable', 'integer'],
        ]);

        try {
            $result = $this->assistant->ask(
                user: $request->user(),
                question: (string) $validated['question'],
                conversationUuid: $validated['conversation_uuid'] ?? null,
                filters: array_filter([
                    'document_uuid' => $validated['document_uuid'] ?? null,
                    'department_id' => $validated['department_id'] ?? null,
                    'category_id' => $validated['category_id'] ?? null,
                ], static fn ($v) => $v !== null && $v !== ''),
            );
        } catch (AIProviderException $e) {
            return response()->json(['message' => $e->safeMessage, 'error_code' => $e->errorCode], $e->httpStatus);
        }

        return response()->json(['data' => $result]);
    }
}
