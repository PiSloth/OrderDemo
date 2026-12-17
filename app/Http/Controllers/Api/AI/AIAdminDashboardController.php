<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
use App\Http\Controllers\Controller;
use App\Http\Requests\AI\UpdateAISettingsRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AIAdminDashboardController extends Controller
{
    public function __construct(
        protected AIUsageService $usageService,
        protected AISettingsService $settingsService,
        protected AIService $aiService,
    ) {}

    public function dashboard(Request $request): JsonResponse
    {
        $months = (int) $request->integer('months', 6);

        return response()->json([
            'data' => $this->usageService->adminDashboardSummary($months),
        ]);
    }

    public function settings(): JsonResponse
    {
        return response()->json([
            'data' => [
                'settings' => $this->settingsService->all(),
                'models' => $this->aiService->availableModels(),
                'provider' => $this->aiService->providerName(),
            ],
        ]);
    }

    public function updateSettings(UpdateAISettingsRequest $request): JsonResponse
    {
        $updated = $this->settingsService->update($request->validated(), $request->user());

        return response()->json([
            'message' => 'AI optimization settings saved.',
            'data' => [
                'settings' => $updated,
            ],
        ]);
    }
}
