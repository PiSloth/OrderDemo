<?php

namespace App\Http\Controllers\Training;

use App\Http\Controllers\Controller;
use App\Models\Training\Test;
use App\Models\Training\TrainingAssignment;
use App\Services\Training\EmployeeSkillDashboardService;
use App\Services\Training\EmployeeTestTakingService;
use App\Services\Training\TestEvaluationService;
use App\Services\Training\TestEvidenceImageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class TrainingEmployeeController extends Controller
{
    public function myTrainings(
        Request $request,
        EmployeeSkillDashboardService $dashboardService
    ): Response {
        $data = $dashboardService->buildForUser($request->user());

        return Inertia::render('Training/Employee/MyTrainings', [
            'assignments' => $data['assignments'],
            'employeeProfile' => $data['employeeProfile'],
            'skillDashboard' => $data['skillDashboard'],
            'upcomingSessions' => $data['upcomingSessions'],
            'actionQueue' => $data['actionQueue'],
        ]);
    }

    public function takeTest(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        EmployeeTestTakingService $testService
    ): Response {
        $payload = $testService->buildTakeTestPayload($request->user(), $assignment, $test);

        return Inertia::render('Training/Employee/TakeTest', $payload);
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

    public function submitTest(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        EmployeeTestTakingService $testService,
        TestEvaluationService $evaluationService
    ): RedirectResponse {
        $testService->assertCanSubmitAssignment($request->user(), $assignment);

        $validated = $request->validate([
            'answers' => [$request->boolean('auto_submitted') ? 'present' : 'required', 'array'],
            'training_session_id' => ['nullable', 'integer', 'exists:training_sessions,id'],
            'auto_submitted' => ['nullable', 'boolean'],
        ]);

        if (!$request->boolean('auto_submitted')) {
            $ruleError = $testService->validateSubmittedAnswerRules(
                $test,
                $validated['answers'],
                $assignment,
                $request->user()->id
            );
            if ($ruleError !== null) {
                return back()->withErrors(['answers' => $ruleError]);
            }
        }

        $attempt = $evaluationService->startAttempt(
            test: $test,
            user: $request->user(),
            assignment: $assignment,
            sessionId: $validated['training_session_id'] ?? null
        );

        $result = $evaluationService->submitAttempt($attempt, $validated['answers']);
        $message = $testService->buildSubmitMessage($result);

        return redirect()
            ->route('training.employee.take-test', ['assignment' => $assignment->id, 'test' => $test->id])
            ->with('message', $message);
    }
}
