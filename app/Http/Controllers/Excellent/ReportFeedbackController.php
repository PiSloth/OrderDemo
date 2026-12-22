<?php

namespace App\Http\Controllers\Excellent;

use App\Http\Controllers\Controller;
use App\Services\Excellent\ReportFeedbackStore;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ReportFeedbackController extends Controller
{
    public function __construct(
        protected ReportFeedbackStore $store
    ) {}

    public function index(Request $request): JsonResponse
    {
        if (!ReportFeedbackStore::canViewInbox($request->user())) {
            return response()->json([
                'message' => 'Only super_admin and technician roles can view the feedback inbox.',
            ], 403);
        }

        $result = $this->store->list(
            module: $request->query('module') ?: null,
            reportKey: $request->query('report_key') ?: null,
            status: $request->query('status') ?: null,
            feedbackType: $request->query('feedback_type') ?: null,
        );

        return response()->json($result);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'report_key' => ['required', 'string', 'max:120', 'regex:/^[a-z0-9._-]+$/i'],
            'report_title' => ['required', 'string', 'max:200'],
            'module' => ['required', 'string', 'max:60'],
            'page_path' => ['nullable', 'string', 'max:255'],
            'feedback_type' => ['required', 'in:polish,new_report,data_issue,helpful'],
            'rating' => ['nullable', 'integer', 'in:-1,1'],
            'comment' => ['nullable', 'string', 'max:1500'],
            'filter_context' => ['nullable', 'array'],
        ]);

        $comment = trim((string) ($validated['comment'] ?? ''));
        $rating = $validated['rating'] ?? null;

        if ($rating === null && $comment === '') {
            return response()->json([
                'message' => 'Please provide a thumbs up/down rating or write a feedback comment.',
            ], 422);
        }

        $user = $request->user();

        $record = $this->store->append([
            'report_key' => $validated['report_key'],
            'report_title' => $validated['report_title'],
            'module' => $validated['module'],
            'page_path' => $validated['page_path'] ?? '/excellent/dashboard/information-technology',
            'user_id' => $user?->id,
            'user_name' => $user?->name ?? 'Unknown',
            'user_department' => $user?->department?->name,
            'feedback_type' => $validated['feedback_type'],
            'rating' => $rating,
            'comment' => $comment,
            'filter_context' => $validated['filter_context'] ?? [],
        ]);

        return response()->json([
            'feedback' => $record,
            'message' => 'Thank you! Your feedback has been recorded (auto-expires in 30 days).',
        ], 201);
    }

    public function updateStatus(Request $request, string $id): JsonResponse
    {
        if (!ReportFeedbackStore::canViewInbox($request->user())) {
            return response()->json([
                'message' => 'Only super_admin and technician roles can update feedback status.',
            ], 403);
        }

        $validated = $request->validate([
            'status' => ['required', 'in:open,planned,done,dismissed'],
        ]);

        $updated = $this->store->updateStatus($id, $validated['status']);
        if ($updated === null) {
            return response()->json([
                'message' => 'Feedback entry not found or already expired.',
            ], 404);
        }

        return response()->json([
            'feedback' => $updated,
        ]);
    }
}
