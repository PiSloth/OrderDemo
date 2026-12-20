<?php

namespace App\Http\Controllers\AI;

use App\AI\Services\AIService;
use App\AI\Services\AIUsageService;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class AIChatController extends Controller
{
    public function __construct(
        protected AIService $aiService,
        protected AIUsageService $usageService,
    ) {}

    public function index(Request $request): Response
    {
        return Inertia::render('AI/Index', [
            'models' => $this->aiService->availableModels(),
            'defaultModel' => $this->aiService->defaultModel(),
            'maxMessageLength' => (int) config('ai.max_message_length', 12000),
            'initialUsage' => $this->usageService->summaryForUser($request->user(), 30),
            'canManageContentCreator' => $request->user()->hasRole('super_admin')
                || $request->user()->hasRole('studio_manager')
                || $request->user()->can('ai.content_creator.manage'),
        ]);
    }
}
