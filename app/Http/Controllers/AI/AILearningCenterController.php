<?php

namespace App\Http\Controllers\AI;

use App\DocumentIntelligence\Learning\RagEvaluationService;
use App\DocumentIntelligence\Learning\RagLearningService;
use App\Http\Controllers\Controller;
use App\Models\AI\AIRagFeedback;
use App\Models\AI\AIRagLearningExample;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use InvalidArgumentException;

class AILearningCenterController extends Controller
{
    public function __construct(
        protected RagLearningService $learningService,
        protected RagEvaluationService $evaluationService,
    ) {}

    public function index(): Response
    {
        $summary = $this->learningService->dashboardSummary();
        $feedback = AIRagFeedback::query()
            ->with(['user:id,name', 'diagnostic:id,query_preview,evidence_status,judge_status,created_at', 'correctedDocument:id,uuid,title'])
            ->orderByRaw("CASE WHEN review_status = 'pending' THEN 0 ELSE 1 END")
            ->orderByDesc('created_at')
            ->limit(50)
            ->get();

        $examples = AIRagLearningExample::query()
            ->with(['document:id,uuid,title,active_indexed_revision_id', 'approver:id,name'])
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(function (AIRagLearningExample $ex): array {
                $fresh = $this->learningService->validateExampleFreshness($ex);

                return array_merge($ex->toArray(), [
                    'freshness_valid' => $fresh['valid'],
                    'freshness_reason' => $fresh['reason'],
                ]);
            });

        return Inertia::render('AI/LearningCenter', [
            'summary' => $summary,
            'initialFeedback' => $feedback,
            'initialExamples' => $examples,
            'learningConfig' => [
                'retrieval_enabled' => (bool) config('document_intelligence.learning.retrieval_enabled', false),
                'semantic_match_enabled' => (bool) config('document_intelligence.learning.semantic_match_enabled', false),
            ],
        ]);
    }

    public function summary(): JsonResponse
    {
        return response()->json(['data' => $this->learningService->dashboardSummary()]);
    }

    public function feedbackIndex(Request $request): JsonResponse
    {
        $status = (string) $request->query('status', '');
        $query = AIRagFeedback::query()
            ->with(['user:id,name', 'diagnostic:id,query_preview,evidence_status,judge_status,created_at', 'correctedDocument:id,uuid,title'])
            ->orderByDesc('created_at');

        if (in_array($status, ['pending', 'approved', 'rejected'], true)) {
            $query->where('review_status', $status);
        }

        return response()->json(['data' => $query->paginate(25)]);
    }

    public function inspect(AIRagFeedback $feedback): JsonResponse
    {
        return response()->json(['data' => $this->learningService->inspectFeedback($feedback)]);
    }

    public function approve(Request $request, AIRagFeedback $feedback): JsonResponse
    {
        $validated = $request->validate([
            'question' => ['nullable', 'string', 'max:2000'],
            'expected_action' => ['required', 'string', 'in:answer,abstain'],
            'company_document_revision_id' => ['nullable', 'integer'],
            'relevant_chunk_ids' => ['nullable', 'array'],
            'relevant_chunk_ids.*' => ['integer'],
            'excluded_document_refs' => ['nullable', 'array'],
            'publish' => ['nullable', 'boolean'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        try {
            $example = $this->learningService->approveFeedback($request->user(), $feedback, $validated);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $fresh = $this->learningService->validateExampleFreshness($example);

        return response()->json([
            'data' => array_merge($example->toArray(), [
                'freshness_valid' => $fresh['valid'],
                'freshness_reason' => $fresh['reason'],
            ]),
            'message' => 'Feedback approved into revision-pinned learning example.',
        ]);
    }

    public function reject(Request $request, AIRagFeedback $feedback): JsonResponse
    {
        $validated = $request->validate([
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $updated = $this->learningService->rejectFeedback($request->user(), $feedback, $validated['notes'] ?? null);

        return response()->json([
            'data' => $updated,
            'message' => 'Feedback marked as rejected.',
        ]);
    }

    public function examplesIndex(): JsonResponse
    {
        $examples = AIRagLearningExample::query()
            ->with(['document:id,uuid,title,active_indexed_revision_id', 'approver:id,name'])
            ->orderByDesc('id')
            ->get()
            ->map(function (AIRagLearningExample $ex): array {
                $fresh = $this->learningService->validateExampleFreshness($ex);

                return array_merge($ex->toArray(), [
                    'freshness_valid' => $fresh['valid'],
                    'freshness_reason' => $fresh['reason'],
                ]);
            });

        return response()->json(['data' => $examples]);
    }

    public function publish(Request $request, AIRagLearningExample $example): JsonResponse
    {
        try {
            $updated = $this->learningService->setPublished($request->user(), $example, true);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json([
            'data' => $updated,
            'message' => 'Learning example published.',
        ]);
    }

    public function unpublish(Request $request, AIRagLearningExample $example): JsonResponse
    {
        $updated = $this->learningService->setPublished($request->user(), $example, false);

        return response()->json([
            'data' => $updated,
            'message' => 'Learning example unpublished.',
        ]);
    }

    public function evaluate(Request $request): JsonResponse
    {
        $cases = $this->evaluationService->casesFromPublishedExamples($request->user());
        $report = $this->evaluationService->evaluate($cases, false);

        return response()->json(['data' => $report]);
    }

    public function exportDataset(): JsonResponse
    {
        return response()->json([
            'data' => $this->learningService->exportEvaluationDataset(),
            'exported_at' => now()->toISOString(),
        ]);
    }
}
