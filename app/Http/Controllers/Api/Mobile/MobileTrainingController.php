<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Controller;
use App\Models\Training\TrainingSession;
use App\Services\Training\EmployeeSkillDashboardService;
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
}
