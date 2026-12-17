<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\Services\AIUsageService;
use App\Http\Controllers\Controller;
use App\Http\Resources\AI\AIUsageSummaryResource;
use Illuminate\Http\Request;

class AIUsageController extends Controller
{
    public function __construct(
        protected AIUsageService $usageService,
    ) {}

    public function index(Request $request): AIUsageSummaryResource
    {
        $days = (int) $request->integer('days', 30);
        $summary = $this->usageService->summaryForUser($request->user(), $days);

        return new AIUsageSummaryResource($summary);
    }
}
