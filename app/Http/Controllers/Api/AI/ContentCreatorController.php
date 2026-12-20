<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\ContentCreator\Exceptions\ContentCreatorException;
use App\AI\ContentCreator\Services\ContentCreatorOrchestrator;
use App\AI\Exceptions\AIProviderException;
use App\Http\Controllers\Controller;
use App\Http\Resources\AI\AIConversationResource;
use App\Http\Resources\AI\AIMessageResource;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\ContentCreatorGeneration;
use App\Models\AI\ContentCreatorVariation;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class ContentCreatorController extends Controller
{
    public function __construct(private ContentCreatorOrchestrator $orchestrator) {}

    public function generate(Request $request)
    {
        $data = $request->validate([
            'content_type' => ['required', Rule::in(ContentCreatorOrchestrator::TYPES)],
            'platform' => ['required', Rule::in(ContentCreatorOrchestrator::PLATFORM_KEYS)],
            'brief' => ['required', 'string', 'max:3000'],
            'additional_context' => ['nullable', 'string', 'max:5000'],
            'conversation_uuid' => ['nullable', 'uuid'],
        ]);

        $conversation = null;
        if (! empty($data['conversation_uuid'])) {
            $conversation = AIConversation::query()
                ->where('user_id', $request->user()->id)
                ->where('uuid', $data['conversation_uuid'])
                ->firstOrFail();
        }

        try {
            $generation = $this->orchestrator->generate($request->user(), $data);
        } catch (AIProviderException $e) {
            return response()->json(['message' => $e->safeMessage, 'error_code' => $e->errorCode], $e->httpStatus);
        } catch (ContentCreatorException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        if (! $conversation) {
            $title = trim(preg_replace('/\s+/u', ' ', $generation->brief));
            $conversation = AIConversation::create([
                'uuid' => (string) Str::uuid(),
                'user_id' => $request->user()->id,
                'title' => mb_substr($title, 0, 80) ?: 'Brand Content',
                'provider' => $generation->provider,
                'model' => $generation->model,
                'status' => 'active',
                'last_message_at' => now(),
            ]);
        } else {
            $conversation->update([
                'provider' => $generation->provider ?? $conversation->provider,
                'model' => $generation->model ?? $conversation->model,
                'last_message_at' => now(),
            ]);
        }

        $userMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_USER,
            'content' => $generation->brief,
            'status' => AIMessage::STATUS_COMPLETED,
            'metadata' => [
                'mode' => 'content_creator',
                'content_type' => $generation->content_type,
                'platform' => $generation->platform,
                'additional_context' => $generation->additional_context,
            ],
        ]);

        $serializedVariations = $generation->variations->map(fn (ContentCreatorVariation $v) => $this->serializeVariation($v))->values()->all();

        $assistantMessage = AIMessage::create([
            'conversation_id' => $conversation->id,
            'role' => AIMessage::ROLE_ASSISTANT,
            'content' => $this->formatVariationsSummary($serializedVariations),
            'status' => AIMessage::STATUS_COMPLETED,
            'metadata' => [
                'mode' => 'content_creator',
                'generation_id' => $generation->id,
                'generation_uuid' => $generation->uuid,
                'content_type' => $generation->content_type,
                'platform' => $generation->platform,
                'variations' => $serializedVariations,
            ],
        ]);

        $payload = $generation->toArray();
        $payload['conversation'] = (new AIConversationResource($conversation))->resolve();
        $payload['user_message'] = (new AIMessageResource($userMessage))->resolve();
        $payload['assistant_message'] = (new AIMessageResource($assistantMessage))->resolve();

        return response()->json($payload, 201);
    }

    public function catalog()
    {
        return response()->json([
            'content_types' => ContentCreatorOrchestrator::CONTENT_TYPES,
            'platforms' => ContentCreatorOrchestrator::PLATFORM_KEYS,
            'platform_options' => ContentCreatorOrchestrator::PLATFORMS,
            'ready' => $this->orchestrator->readiness(),
        ]);
    }

    public function history(Request $request)
    {
        return ContentCreatorGeneration::query()
            ->select([
                'id',
                'uuid',
                'user_id',
                'content_type',
                'platform',
                'brief',
                'additional_context',
                'status',
                'brand_knowledge_version_id',
                'prompt_version_id',
                'provider',
                'model',
                'error_code',
                'created_at',
                'updated_at',
            ])
            ->where('user_id', $request->user()->id)
            ->with(['variations', 'brandKnowledgeVersion:id,version', 'promptVersion:id,version'])
            ->latest()
            ->paginate(20);
    }

    public function show(Request $request, string $uuid)
    {
        return ContentCreatorGeneration::query()
            ->where('user_id', $request->user()->id)
            ->with([
                'variations.revisions' => fn ($q) => $q->latest()->limit(10),
                'brandKnowledgeVersion:id,version',
                'promptVersion:id,version',
            ])
            ->where('uuid', $uuid)
            ->firstOrFail();
    }

    public function updateVariation(Request $request, ContentCreatorVariation $variation)
    {
        abort_unless((int) $variation->generation()->value('user_id') === (int) $request->user()->id, 404);

        $data = $request->validate([
            'headline' => ['nullable', 'string', 'max:255'],
            'body' => ['required', 'string', 'max:20000'],
        ]);

        $updated = $this->orchestrator->revise($request->user(), $variation, $data['body'], $data['headline'] ?? null, 'edit');
        $this->syncVariationToConversationMessage($request->user()->id, $updated);

        return response()->json($updated);
    }

    public function refine(Request $request, ContentCreatorVariation $variation)
    {
        abort_unless((int) $variation->generation()->value('user_id') === (int) $request->user()->id, 404);

        $data = $request->validate([
            'instruction' => ['required', 'string', 'max:1000'],
        ]);

        try {
            $updated = $this->orchestrator->refine($request->user(), $variation, $data['instruction']);
        } catch (AIProviderException $e) {
            return response()->json(['message' => $e->safeMessage, 'error_code' => $e->errorCode], $e->httpStatus);
        } catch (ContentCreatorException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->syncVariationToConversationMessage($request->user()->id, $updated);

        return response()->json($updated);
    }

    private function serializeVariation(ContentCreatorVariation $v): array
    {
        return [
            'id' => $v->id,
            'generation_id' => $v->generation_id,
            'ordinal' => $v->ordinal,
            'headline' => $v->headline,
            'body' => $v->body,
            'validation_flags' => $v->validation_flags ?? [],
            'saved' => (bool) $v->saved,
        ];
    }

    private function formatVariationsSummary(array $variations): string
    {
        return collect($variations)
            ->map(function (array $v) {
                $parts = ["**Variation {$v['ordinal']}**"];
                if (! empty($v['headline'])) {
                    $parts[] = $v['headline'];
                }
                $parts[] = $v['body'];

                return implode("\n", $parts);
            })
            ->implode("\n\n---\n\n");
    }

    private function syncVariationToConversationMessage(int $userId, ContentCreatorVariation $variation): void
    {
        $messages = AIMessage::query()
            ->where('role', AIMessage::ROLE_ASSISTANT)
            ->whereHas('conversation', fn ($q) => $q->where('user_id', $userId))
            ->where('metadata->generation_id', $variation->generation_id)
            ->get();

        $serialized = $this->serializeVariation($variation);

        foreach ($messages as $message) {
            $meta = is_array($message->metadata) ? $message->metadata : [];
            $variations = is_array($meta['variations'] ?? null) ? $meta['variations'] : [];
            $changed = false;

            foreach ($variations as $idx => $item) {
                if ((int) ($item['id'] ?? 0) === (int) $variation->id) {
                    $variations[$idx] = $serialized;
                    $changed = true;
                }
            }

            if ($changed) {
                $meta['variations'] = $variations;
                $message->update([
                    'metadata' => $meta,
                    'content' => $this->formatVariationsSummary($variations),
                ]);
            }
        }
    }
}
