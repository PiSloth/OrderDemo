<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\Services\AIUsageService;
use App\AI\Services\ConversationService;
use App\Http\Controllers\Controller;
use App\Http\Requests\AI\StoreConversationRequest;
use App\Http\Resources\AI\AIConversationResource;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class AIConversationController extends Controller
{
    public function __construct(
        protected ConversationService $conversationService,
        protected AIUsageService $usageService,
    ) {}

    public function index(Request $request): AnonymousResourceCollection
    {
        $perPage = (int) $request->integer('per_page', 20);
        $conversations = $this->conversationService->listForUser($request->user(), $perPage);

        return AIConversationResource::collection($conversations);
    }

    public function store(StoreConversationRequest $request): JsonResponse
    {
        $validated = $request->validated();

        $conversation = $this->conversationService->createForUser(
            user: $request->user(),
            title: $validated['title'] ?? null,
            model: $validated['model'] ?? null,
        );

        $usage = $this->usageService->summaryForConversation($conversation);

        return (new AIConversationResource($conversation))
            ->withUsage($usage)
            ->response()
            ->setStatusCode(201);
    }

    public function show(Request $request, string $uuid): AIConversationResource
    {
        $conversation = $this->conversationService->findForUserOrFail(
            user: $request->user(),
            uuid: $uuid,
            withMessages: true,
        );

        $this->authorize('view', $conversation);

        $usage = $this->usageService->summaryForConversation($conversation);

        return (new AIConversationResource($conversation))->withUsage($usage);
    }

    public function destroy(Request $request, string $uuid): JsonResponse
    {
        $conversation = $this->conversationService->findForUserOrFail(
            user: $request->user(),
            uuid: $uuid,
        );

        $this->authorize('delete', $conversation);

        $this->conversationService->deleteForUser($request->user(), $uuid);

        return response()->json([
            'message' => 'Conversation deleted.',
        ]);
    }
}
