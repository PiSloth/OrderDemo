<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Ingestion\BulkIndexingManagerService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class BulkIndexingController extends Controller
{
    public function __construct(
        protected BulkIndexingManagerService $manager,
    ) {}

    public function dashboard(Request $request): JsonResponse
    {
        return response()->json([
            'data' => $this->manager->dashboard($request->user()),
        ]);
    }

    public function estimate(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'document_uuids' => ['nullable', 'array'],
            'document_uuids.*' => ['uuid'],
        ]);

        return response()->json([
            'data' => $this->manager->estimateWorkload(
                $request->user(),
                $validated['document_uuids'] ?? []
            ),
        ]);
    }

    public function startSession(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'document_uuids' => ['nullable', 'array'],
            'document_uuids.*' => ['uuid'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $session = $this->manager->startSession(
            $request->user(),
            $validated['document_uuids'] ?? [],
            $validated['notes'] ?? null
        );

        return response()->json([
            'message' => "Started bulk indexing session for {$session->total_documents} document(s).",
            'data' => [
                'uuid' => $session->uuid,
                'status' => $session->status,
                'provider' => $session->provider,
                'model' => $session->model,
                'total_documents' => $session->total_documents,
                'estimated_chunks' => $session->estimated_chunks,
                'started_at' => $session->started_at?->toISOString(),
            ],
        ], 201);
    }

    public function pause(): JsonResponse
    {
        $status = $this->manager->pause();

        return response()->json([
            'message' => 'Bulk embedding paused.',
            'data' => $status,
        ]);
    }

    public function resume(): JsonResponse
    {
        $status = $this->manager->resume();

        return response()->json([
            'message' => 'Bulk embedding resumed.',
            'data' => $status,
        ]);
    }

    public function retryFailedBatches(Request $request): JsonResponse
    {
        $result = $this->manager->retryFailedBatches($request->user());

        return response()->json([
            'message' => "Queued {$result['retried_batches']} failed batch(es) for retry (completed batches preserved).",
            'data' => $result,
        ]);
    }

    public function retryFailedDocuments(Request $request): JsonResponse
    {
        $result = $this->manager->retryFailedDocuments($request->user());

        return response()->json([
            'message' => "Queued {$result['retried_documents']} failed document(s) for retry.",
            'data' => $result,
        ]);
    }
}
