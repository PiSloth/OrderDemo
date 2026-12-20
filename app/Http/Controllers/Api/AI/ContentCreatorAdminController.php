<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\ContentCreator\Exceptions\ContentCreatorException;
use App\AI\ContentCreator\Services\BrandKnowledgeService;
use App\AI\ContentCreator\Services\ContentCreatorOrchestrator;
use App\AI\ContentCreator\Services\PromptAssembler;
use App\AI\ContentCreator\Services\PromptConfigurationService;
use App\AI\DTOs\AIRequest;
use App\AI\Exceptions\AIProviderException;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
use App\Http\Controllers\Controller;
use App\Models\AI\AIUsageLog;
use App\Models\AI\BrandReferenceExample;
use App\Models\AI\ContentCreatorGeneration;
use App\Models\AI\ContentCreatorVariation;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ContentCreatorAdminController extends Controller
{
    public function __construct(
        private BrandKnowledgeService $knowledge,
        private PromptConfigurationService $prompts,
        private PromptAssembler $assembler,
        private ContentCreatorOrchestrator $orchestrator,
    ) {}

    public function showBrand()
    {
        $record = $this->knowledge->current()->load('publishedVersion');

        return response()->json([
            'draft' => $record->draft_data ?? [],
            'published_data' => $record->publishedVersion?->data ?? [],
            'published_version' => $record->publishedVersion?->version,
            'published_version_id' => $record->published_version_id,
            'versions' => $record->versions()
                ->orderByDesc('version')
                ->get(['id', 'version', 'data', 'published_by', 'published_at']),
        ]);
    }

    public function saveBrand(Request $request)
    {
        $rules = ['data' => ['required', 'array']];

        foreach (BrandKnowledgeService::TEXT_FIELDS as $field) {
            $rules["data.{$field}"] = ['nullable', 'string', 'max:5000'];
        }

        foreach (BrandKnowledgeService::LIST_FIELDS as $field) {
            $rules["data.{$field}"] = ['nullable', 'array'];
            $rules["data.{$field}.*"] = ['string', 'max:500'];
        }

        $rules['data.platform_tone'] = ['nullable', 'array'];
        foreach (ContentCreatorOrchestrator::PLATFORM_KEYS as $platform) {
            $rules["data.platform_tone.{$platform}"] = ['nullable', 'string', 'max:2000'];
        }

        $validated = $request->validate($rules);

        return response()->json([
            'draft' => $this->knowledge->saveDraft($validated['data'], $request->user()->id)->draft_data,
        ]);
    }

    public function publishBrand(Request $request)
    {
        try {
            $published = $this->knowledge->publish($request->user()->id);
        } catch (ContentCreatorException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json([
            'version' => $published->version,
            'version_id' => $published->id,
        ]);
    }

    public function restoreBrandVersion(Request $request, int $version)
    {
        $updated = $this->knowledge->restoreVersionToDraft($version, $request->user()->id);

        return response()->json(['draft' => $updated->draft_data ?? []]);
    }

    public function showPrompts()
    {
        $record = $this->prompts->current()->load('publishedVersion');
        $ai = app(AIService::class);

        return response()->json([
            'draft' => $record->draft_components,
            'published_version' => $record->publishedVersion?->version,
            'published_version_id' => $record->published_version_id,
            'versions' => $record->versions()
                ->orderByDesc('version')
                ->get(['id', 'version', 'published_by', 'published_at']),
            'available_models' => $ai->availableModels(),
            'default_creator_model' => $this->orchestrator->resolveContentCreatorModel(),
            'active_provider' => $ai->providerName(),
        ]);
    }

    public function savePrompts(Request $request)
    {
        $rules = [
            'components' => ['required', 'array'],
            'components.core' => ['nullable', 'string', 'max:8000'],
            'components.burmese' => ['nullable', 'string', 'max:8000'],
            'components.platform' => ['nullable', 'string', 'max:8000'],
            'components.output' => ['nullable', 'string', 'max:8000'],
            'components.quality' => ['nullable', 'string', 'max:8000'],
            'components.content_types' => ['nullable', 'array'],
            'components.content_types.*' => ['nullable', 'string', 'max:4000'],
        ];

        $validated = $request->validate($rules);

        $contentTypes = $validated['components']['content_types'] ?? null;
        if (is_array($contentTypes)) {
            $unknownKeys = array_diff(array_keys($contentTypes), ContentCreatorOrchestrator::TYPES);
            if ($unknownKeys !== []) {
                return response()->json([
                    'message' => 'Unknown content_types key(s): '.implode(', ', $unknownKeys),
                    'errors' => ['components.content_types' => ['Contains unsupported content type key(s).']],
                ], 422);
            }
        }

        return response()->json([
            'draft' => $this->prompts->saveDraft($validated['components'], $request->user()->id)->draft_components,
        ]);
    }

    public function publishPrompts(Request $request)
    {
        $published = $this->prompts->publish($request->user()->id);

        return response()->json([
            'version' => $published->version,
            'version_id' => $published->id,
        ]);
    }

    public function restorePromptVersion(Request $request, int $version)
    {
        $updated = $this->prompts->restoreVersionToDraft($version, $request->user()->id);

        return response()->json(['draft' => $updated->draft_components ?? PromptAssembler::DEFAULTS]);
    }

    public function previewPrompt(Request $request)
    {
        $data = $request->validate([
            'content_type' => ['required', Rule::in(ContentCreatorOrchestrator::TYPES)],
            'platform' => ['required', Rule::in(ContentCreatorOrchestrator::PLATFORM_KEYS)],
            'brief' => ['required', 'string', 'max:3000'],
            'additional_context' => ['nullable', 'string', 'max:5000'],
            'include_references' => ['nullable', 'boolean'],
        ]);

        $brand = $this->knowledge->current()->draft_data ?? [];
        $components = $this->prompts->current()->draft_components ?? [];
        $references = ($data['include_references'] ?? true)
            ? $this->orchestrator->retrieveReferences($data['brief'], $data['content_type'], $data['platform'])
            : [];

        $assembled = $this->assembler->assemble(
            $components,
            $brand,
            $references,
            $data['content_type'],
            $data['platform'],
            $data['brief'],
            $data['additional_context'] ?? null,
        );

        $ai = app(AIService::class);
        $activeProvider = $ai->providerName();
        $defaultModel = $this->orchestrator->resolveContentCreatorModel();

        return response()->json([
            'prompt' => $assembled,
            'references_count' => count($references),
            'active_provider' => $activeProvider,
            'model' => $defaultModel,
            'provider_payloads' => $this->orchestrator->buildProviderPayloads(
                system: $assembled['system'],
                user: $assembled['user'],
                provider: $activeProvider,
                model: $defaultModel,
                maxOutputTokens: (int) config('ai.content_creator.max_output_tokens.generate', ContentCreatorOrchestrator::DEFAULT_MAX_OUTPUT_TOKENS),
                temperature: (float) config('ai.content_creator.temperature.generate', ContentCreatorOrchestrator::DEFAULT_GENERATE_TEMPERATURE),
                schema: ContentCreatorOrchestrator::VARIATIONS_SCHEMA,
                schemaName: 'content_creator_variations',
            ),
        ]);
    }

    public function testPrompt(Request $request)
    {
        $data = $request->validate([
            'content_type' => ['required', Rule::in(ContentCreatorOrchestrator::TYPES)],
            'platform' => ['required', Rule::in(ContentCreatorOrchestrator::PLATFORM_KEYS)],
            'brief' => ['required', 'string', 'max:3000'],
            'additional_context' => ['nullable', 'string', 'max:5000'],
            'include_references' => ['nullable', 'boolean'],
            'model' => ['nullable', 'string', 'max:100'],
        ]);

        $brand = $this->knowledge->current()->draft_data ?? [];
        $components = $this->prompts->current()->draft_components ?? [];
        $references = ($data['include_references'] ?? true)
            ? $this->orchestrator->retrieveReferences($data['brief'], $data['content_type'], $data['platform'])
            : [];

        $prompt = $this->assembler->assemble(
            $components,
            $brand,
            $references,
            $data['content_type'],
            $data['platform'],
            $data['brief'],
            $data['additional_context'] ?? null,
        );

        $ai = app(AIService::class);
        $usage = app(AIUsageService::class);

        try {
            $model = $this->orchestrator->resolveContentCreatorModel($data['model'] ?? null);
        } catch (ContentCreatorException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $maxOutputTokens = (int) config('ai.content_creator.max_output_tokens.generate', ContentCreatorOrchestrator::DEFAULT_MAX_OUTPUT_TOKENS);
        $temperature = (float) config('ai.content_creator.temperature.generate', ContentCreatorOrchestrator::DEFAULT_GENERATE_TEMPERATURE);

        try {
            $usage->assertWithinUserLimits($request->user(), app(AISettingsService::class));

            $response = $ai->generate(new AIRequest(
                model: $model,
                messages: [['role' => 'user', 'content' => $prompt['user']]],
                systemPrompt: $prompt['system'],
                maxOutputTokens: $maxOutputTokens,
                userIdentifier: 'user:'.$request->user()->id,
                contextMetadata: ['content_creator_prompt_test' => true],
                temperature: $temperature,
                responseFormat: 'json_schema',
                responseSchema: ContentCreatorOrchestrator::VARIATIONS_SCHEMA,
                responseSchemaName: 'content_creator_variations',
            ));
            $usage->recordSuccess($request->user(), null, null, $response);
        } catch (AIProviderException $e) {
            if ($e->errorCode !== AIProviderException::CODE_USAGE_LIMIT) {
                $usage->recordFailure(
                    $request->user(),
                    null,
                    null,
                    $ai->providerName(),
                    $model,
                    $e->errorCode,
                    AIUsageLog::STATUS_FAILED,
                );
            }

            return response()->json(['message' => $e->safeMessage, 'error_code' => $e->errorCode], $e->httpStatus);
        }

        $parsed = null;
        $parseError = null;
        try {
            $parsed = $this->orchestrator->parseVariations($response->content);
        } catch (ContentCreatorException $e) {
            $parseError = $e->getMessage();
        }

        return response()->json([
            'output' => $response->content,
            'parsed_variations' => $parsed,
            'parse_error' => $parseError,
            'provider' => $response->provider,
            'model' => $response->model,
            'provider_payloads' => $this->orchestrator->buildProviderPayloads(
                system: $prompt['system'],
                user: $prompt['user'],
                provider: $response->provider,
                model: $response->model,
                maxOutputTokens: $maxOutputTokens,
                temperature: $temperature,
                schema: ContentCreatorOrchestrator::VARIATIONS_SCHEMA,
                schemaName: 'content_creator_variations',
            ),
        ]);
    }

    public function generationPrompt(string $uuid)
    {
        $generation = ContentCreatorGeneration::query()
            ->with(['brandKnowledgeVersion:id,version', 'promptVersion:id,version'])
            ->where('uuid', $uuid)
            ->firstOrFail();

        $assembled = is_array($generation->assembled_prompt) ? $generation->assembled_prompt : [];
        $system = (string) ($assembled['system'] ?? '');
        $user = (string) ($assembled['user'] ?? '');
        $provider = $generation->provider ?: app(AIService::class)->providerName();
        $model = $generation->model ?: $this->orchestrator->resolveContentCreatorModel();

        return response()->json([
            'uuid' => $generation->uuid,
            'provider' => $provider,
            'model' => $model,
            'content_type' => $generation->content_type,
            'platform' => $generation->platform,
            'brand_knowledge_version' => $generation->brandKnowledgeVersion?->version,
            'prompt_version' => $generation->promptVersion?->version,
            'system' => $system,
            'user' => $user,
            'provider_payloads' => $this->orchestrator->buildProviderPayloads(
                system: $system,
                user: $user,
                provider: $provider,
                model: $model,
                maxOutputTokens: (int) config('ai.content_creator.max_output_tokens.generate', ContentCreatorOrchestrator::DEFAULT_MAX_OUTPUT_TOKENS),
                temperature: (float) config('ai.content_creator.temperature.generate', ContentCreatorOrchestrator::DEFAULT_GENERATE_TEMPERATURE),
                schema: ContentCreatorOrchestrator::VARIATIONS_SCHEMA,
                schemaName: 'content_creator_variations',
            ),
        ]);
    }

    public function references()
    {
        return BrandReferenceExample::query()->orderByDesc('id')->paginate(30);
    }

    public function storeReference(Request $request)
    {
        $data = $request->validate([
            'title' => 'required|string|max:190',
            'category' => 'required|in:brand_voice,brand_story,brand_message,product_specification,promotion_offer',
            'language' => 'nullable|string|max:12',
            'platform' => ['nullable', 'string', 'max:50', Rule::in(array_merge([''], ContentCreatorOrchestrator::PLATFORM_KEYS))],
            'content' => 'required|string|max:20000',
        ]);
        $data['platform'] = isset($data['platform']) && $data['platform'] !== '' ? $data['platform'] : null;
        $data['created_by'] = $request->user()->id;

        return response()->json(BrandReferenceExample::create($data), 201);
    }

    public function approveReference(BrandReferenceExample $reference)
    {
        $reference->update(['approved' => true]);

        return response()->json($reference);
    }

    public function unapproveReference(BrandReferenceExample $reference)
    {
        $reference->update(['approved' => false]);

        return response()->json($reference);
    }

    public function deleteReference(BrandReferenceExample $reference)
    {
        $reference->delete();

        return response()->noContent();
    }

    public function promoteVariation(Request $request, ContentCreatorVariation $variation)
    {
        $data = $request->validate([
            'category' => ['nullable', 'in:brand_voice,brand_story,brand_message'],
            'title' => ['nullable', 'string', 'max:190'],
        ]);

        $generation = $variation->generation;
        $rawTitle = trim((string) ($data['title'] ?? $variation->headline ?? ''));
        if ($rawTitle === '') {
            $rawTitle = trim(mb_substr(preg_replace('/\s+/u', ' ', (string) $variation->body), 0, 60));
        }

        $content = trim(implode("\n\n", array_filter([
            $variation->headline ? trim($variation->headline) : null,
            trim((string) $variation->body),
        ])));

        $reference = BrandReferenceExample::create([
            'title' => mb_substr($rawTitle, 0, 190),
            'category' => $data['category'] ?? 'brand_message',
            'language' => 'my',
            'platform' => $generation?->platform,
            'content' => $content,
            'approved' => false,
            'created_by' => $request->user()->id,
        ]);

        return response()->json($reference, 201);
    }
}
