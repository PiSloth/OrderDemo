<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\Exceptions\AIProviderException;
use App\AI\Services\ConversationService;
use App\Http\Controllers\Controller;
use App\Http\Requests\AI\StoreMessageRequest;
use App\Http\Resources\AI\AIConversationResource;
use App\Http\Resources\AI\AIMessageResource;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AIMessageController extends Controller
{
    public function __construct(
        protected ConversationService $conversationService,
    ) {}

    public function store(StoreMessageRequest $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $conversation = $this->conversationService->findForUserOrFail($user, $uuid);
        $this->authorize('update', $conversation);

        $validated = $request->validated();

        try {
            $result = $this->conversationService->sendMessage(
                user: $user,
                conversation: $conversation,
                content: $validated['content'] ?? null,
                model: $validated['model'] ?? null,
                regenerate: (bool) ($validated['regenerate'] ?? false),
            );
        } catch (AIProviderException $e) {
            return response()->json([
                'message' => $e->safeMessage,
                'error_code' => $e->errorCode,
            ], $e->httpStatus);
        }

        return response()->json([
            'data' => [
                'conversation' => (new AIConversationResource($result['conversation']))->withUsage($result['usage'])->resolve($request),
                'user_message' => (new AIMessageResource($result['user_message']))->resolve($request),
                'assistant_message' => (new AIMessageResource($result['assistant_message']))->resolve($request),
                'usage' => $result['usage'],
            ],
        ], 201);
    }

    public function stream(StoreMessageRequest $request, string $uuid): StreamedResponse
    {
        $user = $request->user();
        $conversation = $this->conversationService->findForUserOrFail($user, $uuid);
        $this->authorize('update', $conversation);

        $validated = $request->validated();
        $content = $validated['content'] ?? null;
        $model = $validated['model'] ?? null;
        $regenerate = (bool) ($validated['regenerate'] ?? false);

        return response()->stream(function () use ($user, $conversation, $content, $model, $regenerate): void {
            if (function_exists('set_time_limit')) {
                @set_time_limit(0);
            }

            $emit = static function (string $event, array $payload): void {
                echo "event: {$event}\n";
                echo 'data: ' . json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";

                if (ob_get_level() > 0) {
                    @ob_flush();
                }
                flush();
            };

            try {
                $this->conversationService->streamMessage(
                    user: $user,
                    conversation: $conversation,
                    content: $content,
                    emitEvent: $emit,
                    model: $model,
                    regenerate: $regenerate,
                );
            } catch (AIProviderException $e) {
                $emit('error', [
                    'code' => $e->errorCode,
                    'message' => $e->safeMessage,
                ]);
            } catch (\Throwable $e) {
                \Illuminate\Support\Facades\Log::error('AI stream failed unexpectedly', [
                    'conversation_uuid' => $conversation->uuid,
                    'exception' => $e::class,
                    'message' => $e->getMessage(),
                ]);

                $emit('error', [
                    'code' => 'stream_error',
                    'message' => 'Unable to complete the AI response. Please try again.',
                ]);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream; charset=UTF-8',
            'Cache-Control' => 'no-cache, no-transform',
            'Connection' => 'keep-alive',
            'X-Accel-Buffering' => 'no',
        ]);
    }
}
