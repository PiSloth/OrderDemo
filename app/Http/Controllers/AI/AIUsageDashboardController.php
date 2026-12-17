<?php

namespace App\Http\Controllers\AI;

use App\AI\Analysis\Registry\AnalysisRegistry;
use App\AI\Analysis\Registry\DatasetRegistry;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
use App\Http\Controllers\Controller;
use App\Models\AI\AIAnalysisLog;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class AIUsageDashboardController extends Controller
{
    public function __construct(
        protected AIUsageService $usageService,
        protected AISettingsService $settingsService,
        protected AIService $aiService,
        protected DatasetRegistry $datasetRegistry,
        protected AnalysisRegistry $analysisRegistry,
    ) {}

    public function index(Request $request): Response
    {
        $months = (int) $request->integer('months', 6);

        $recentLogs = AIAnalysisLog::query()
            ->with('user:id,name')
            ->latest('id')
            ->limit(25)
            ->get()
            ->map(static fn (AIAnalysisLog $log): array => [
                'id' => $log->id,
                'user_name' => $log->user?->name ?? 'Unknown',
                'dataset_id' => $log->dataset_id,
                'analysis_id' => $log->analysis_id,
                'row_count' => $log->row_count,
                'status' => $log->status,
                'duration_ms' => $log->duration_ms,
                'created_at' => $log->created_at?->toISOString(),
            ])
            ->all();

        return Inertia::render('AI/UsageDashboard', [
            'dashboard' => $this->usageService->adminDashboardSummary($months),
            'settings' => $this->settingsService->all(),
            'models' => $this->aiService->availableModels(),
            'provider' => $this->aiService->providerName(),
            'datasets' => array_values(array_map(static fn ($d) => $d->toArray(), $this->datasetRegistry->all())),
            'analyses' => array_values(array_map(static fn ($a) => $a->toArray(), $this->analysisRegistry->all())),
            'recentAnalysisLogs' => $recentLogs,
        ]);
    }
}
