<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Learning\RagFeedbackService;
use App\Http\Controllers\Controller;
use App\Models\AI\AIRagFeedback;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class RagFeedbackController extends Controller
{
    public function __construct(
        protected RagFeedbackService $feedbackService,
    ) {}

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'diagnostic_id' => ['required', 'integer', 'exists:ai_rag_diagnostics,id'],
            'message_id' => ['nullable', 'integer'],
            'rating' => ['required', 'string', Rule::in([AIRagFeedback::RATING_HELPFUL, AIRagFeedback::RATING_NOT_HELPFUL])],
            'reason' => ['nullable', 'string', Rule::in(AIRagFeedback::VALID_REASONS)],
            'comment' => ['nullable', 'string', 'max:1500'],
            'correction_text' => ['nullable', 'string', 'max:2000'],
            'corrected_document_uuid' => ['nullable', 'uuid'],
        ]);

        try {
            $feedback = $this->feedbackService->submit($request->user(), $validated);
        } catch (AuthorizationException $e) {
            return response()->json(['message' => $e->getMessage()], 403);
        }

        return response()->json([
            'data' => [
                'id' => $feedback->id,
                'diagnostic_id' => $feedback->diagnostic_id,
                'rating' => $feedback->rating,
                'reason' => $feedback->reason,
                'review_status' => $feedback->review_status,
                'updated_at' => $feedback->updated_at?->toISOString(),
            ],
            'message' => 'Thank you. Your feedback has been recorded for administrator review.',
        ], 201);
    }

    public function mine(Request $request): JsonResponse
    {
        $items = $this->feedbackService->listMine($request->user());

        return response()->json(['data' => $items]);
    }
}
