<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Controller;
use App\Models\Training\Test;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingSession;
use App\Services\Training\EmployeeSkillDashboardService;
use App\Services\Training\EmployeeTestTakingService;
use App\Services\Training\TestEvaluationService;
use App\Services\Training\TestEvidenceImageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MobileTrainingController extends Controller
{
    public function myTrainings(
        Request $request,
        EmployeeSkillDashboardService $dashboardService
    ): JsonResponse {
        $data = $dashboardService->buildForUser($request->user());

        return response()->json([
            'employee_profile' => $data['employeeProfile'],
            'skill_dashboard' => $data['skillDashboard'],
            'upcoming_sessions' => $data['upcomingSessions'],
            'need_to_take' => $data['needToTakeTasks'],
            'action_queue' => $data['actionQueue'],
        ]);
    }

    public function showInvitation(
        Request $request,
        string $token,
        EmployeeSkillDashboardService $dashboardService
    ): JsonResponse {
        $session = TrainingSession::query()
            ->where('invite_token', $token)
            ->firstOrFail();

        return response()->json([
            'invitation' => $dashboardService->buildInvitationPayload($session),
        ]);
    }

    public function showTest(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        EmployeeTestTakingService $testService
    ): JsonResponse {
        $payload = $testService->buildTakeTestPayload($request->user(), $assignment, $test);

        return response()->json([
            'assignment' => $payload['assignment'],
            'test' => $payload['test'],
            'previous_attempts' => $payload['previousAttempts'],
            'can_view_attempts' => $payload['canViewAttempts'],
            'self_result_expires_at' => $payload['selfResultExpiresAt'],
        ]);
    }

    public function submitTest(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        EmployeeTestTakingService $testService,
        TestEvaluationService $evaluationService
    ): JsonResponse {
        $testService->assertCanSubmitAssignment($request->user(), $assignment);

        $isAutoSubmitted = $request->boolean('auto_submitted');

        $validated = $request->validate([
            'answers' => [$isAutoSubmitted ? 'present' : 'required', 'array'],
            'training_session_id' => ['nullable', 'integer', 'exists:training_sessions,id'],
            'auto_submitted' => ['nullable', 'boolean'],
        ]);

        $answers = is_array($validated['answers'] ?? null) ? $validated['answers'] : [];

        if (!$isAutoSubmitted) {
            $ruleError = $testService->validateSubmittedAnswerRules(
                $test,
                $answers,
                $assignment,
                $request->user()->id
            );
            if ($ruleError !== null) {
                return response()->json([
                    'message' => $ruleError,
                    'errors' => ['answers' => [$ruleError]],
                ], 422);
            }
        }

        $attempt = $evaluationService->startAttempt(
            test: $test,
            user: $request->user(),
            assignment: $assignment,
            sessionId: $validated['training_session_id'] ?? null
        );

        $result = $evaluationService->submitAttempt($attempt, $answers);
        $message = $testService->buildSubmitMessage($result);

        $assignment->refresh()->load(['training.category', 'sessionParticipants.session', 'user.department', 'user.officePosition']);
        $previousAttempts = $testService->loadSanitizedAttempts($assignment, $test);
        $passedAttempt = $previousAttempts->firstWhere('result', 'PASSED');

        return response()->json([
            'message' => $message,
            'result' => $result,
            'assignment' => $assignment,
            'previous_attempts' => $previousAttempts,
            'self_result_expires_at' => $passedAttempt
                ? $passedAttempt->selfResultExpiresAt()?->toIso8601String()
                : null,
        ]);
    }

    public function uploadEvidence(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        EmployeeTestTakingService $testService,
        TestEvidenceImageService $imageService
    ): JsonResponse {
        $testService->assertCanSubmitAssignment($request->user(), $assignment);

        $request->validate([
            'photo' => ['required', 'file', 'image', 'mimes:jpeg,jpg,png,webp,gif', 'max:20480'],
            'question_id' => ['nullable', 'integer'],
        ]);

        $meta = $imageService->store(
            $request->file('photo'),
            $assignment->id,
            $request->user()->id,
            1600
        );

        return response()->json($meta, 201);
    }

    public function deleteEvidence(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        EmployeeTestTakingService $testService,
        TestEvidenceImageService $imageService
    ): JsonResponse {
        $testService->assertCanSubmitAssignment($request->user(), $assignment);

        $validated = $request->validate([
            'path' => ['required', 'string', 'max:500'],
        ]);

        abort_unless(
            TestEvidenceImageService::isValidPathForUser($validated['path'], $assignment->id, $request->user()->id),
            403,
            'Unauthorized photo path.'
        );

        $imageService->delete($validated['path'], $assignment->id, $request->user()->id);

        return response()->json(['deleted' => true]);
    }
}
