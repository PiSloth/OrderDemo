<?php

namespace App\AI\Services;

use App\AI\Exceptions\AIProviderException;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Throwable;

class ConversationContextService
{
    public function __construct(
        protected AIService $aiService,
        protected AISettingsService $settingsService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * Build the optimized system prompt, compact message history (summary + recent turns),
     * and prompt cache key while enforcing max_input_tokens WITHOUT silently truncating context.
     *
     * @return array{
     *   system_prompt: string,
     *   messages: array<int, array{role: string, content: string}>,
     *   estimated_input_tokens: int,
     *   max_output_tokens: int,
     *   prompt_cache_key: string|null,
     *   summary_used: bool
     * }
     */
    public function buildOptimizedContext(
        User $user,
        AIConversation $conversation,
        ?string $businessContextBlock = null
    ): array {
        $settings = $this->settingsService->all();
        $maxInputTokens = max(500, (int) ($settings['max_input_tokens'] ?? 6000));
        $maxOutputTokens = max(128, (int) ($settings['max_output_tokens'] ?? 1500));
        $recentWindow = max(2, (int) ($settings['recent_message_window'] ?? 8));
        $summaryTrigger = max($recentWindow + 2, (int) ($settings['summary_trigger_messages'] ?? 10));

        // 1. Check if older unsummarized messages should be folded into the rolling summary.
        $unsummarizedQuery = AIMessage::query()
            ->where('conversation_id', $conversation->id)
            ->whereIn('role', [AIMessage::ROLE_USER, AIMessage::ROLE_ASSISTANT])
            ->whereIn('status', [AIMessage::STATUS_COMPLETED, AIMessage::STATUS_CANCELLED])
            ->when($conversation->summarized_until_message_id, function ($q, $lastId) {
                $q->where('id', '>', $lastId);
            })
            ->orderBy('id');

        $unsummarizedCount = (clone $unsummarizedQuery)->count();

        if ($unsummarizedCount > $summaryTrigger) {
            $this->summarizeOlderMessages($user, $conversation, $recentWindow);
            $conversation->refresh();
        }

        // 2. Assemble system prompt (once — never repeated in message history) + optional concise instruction.
        $systemPrompt = $this->buildSystemPrompt($settings, $conversation->context_summary, $businessContextBlock);

        // 3. Load only recent unsummarized messages.
        $recentMessages = $this->loadRecentMessages($conversation, $recentWindow);

        // 4. Estimate input tokens and enforce max_input_tokens WITHOUT silent truncation.
        $estimatedTokens = $this->estimatePayloadTokens($systemPrompt, $recentMessages);

        if ($estimatedTokens > $maxInputTokens) {
            // First try summarizing all older messages except the latest 2 turns to preserve accuracy.
            if ($recentMessages->count() > 2) {
                $this->summarizeOlderMessages($user, $conversation, 2);
                $conversation->refresh();
                $systemPrompt = $this->buildSystemPrompt($settings, $conversation->context_summary, $businessContextBlock);
                $recentMessages = $this->loadRecentMessages($conversation, 2);
                $estimatedTokens = $this->estimatePayloadTokens($systemPrompt, $recentMessages);
            }

            // Never silently truncate important business context — return a clear 422 error instead.
            if ($estimatedTokens > $maxInputTokens) {
                throw AIProviderException::inputTokenLimitExceeded($maxInputTokens);
            }
        }

        $normalizedMessages = $recentMessages->map(static fn (AIMessage $m): array => [
            'role' => $m->role,
            'content' => $m->content,
        ])->values()->all();

        $promptCacheKey = ! empty($settings['prompt_caching_enabled'])
            ? 'stt-ai-' . substr(hash('sha256', $conversation->uuid . '|' . $this->aiService->providerName()), 0, 24)
            : null;

        return [
            'system_prompt' => $systemPrompt,
            'messages' => $normalizedMessages,
            'estimated_input_tokens' => $estimatedTokens,
            'max_output_tokens' => $maxOutputTokens,
            'prompt_cache_key' => $promptCacheKey,
            'summary_used' => ! empty($conversation->context_summary),
        ];
    }

    /**
     * Summarize older unsummarized messages into $conversation->context_summary,
     * preserving exact facts, numbers, dates, IDs, and decisions.
     */
    public function summarizeOlderMessages(User $user, AIConversation $conversation, int $keepRecentCount): void
    {
        $allUnsummarized = AIMessage::query()
            ->where('conversation_id', $conversation->id)
            ->whereIn('role', [AIMessage::ROLE_USER, AIMessage::ROLE_ASSISTANT])
            ->whereIn('status', [AIMessage::STATUS_COMPLETED, AIMessage::STATUS_CANCELLED])
            ->when($conversation->summarized_until_message_id, function ($q, $lastId) {
                $q->where('id', '>', $lastId);
            })
            ->orderBy('id')
            ->get(['id', 'role', 'content']);

        if ($allUnsummarized->count() <= $keepRecentCount) {
            return;
        }

        $toSummarize = $allUnsummarized->slice(0, $allUnsummarized->count() - $keepRecentCount);
        if ($toSummarize->isEmpty()) {
            return;
        }

        $lastSummarizedId = (int) $toSummarize->last()->id;
        $transcript = $toSummarize->map(static function (AIMessage $m): string {
            $speaker = $m->role === AIMessage::ROLE_USER ? 'User' : 'Assistant';

            return "{$speaker}: {$m->content}";
        })->implode("\n\n");

        $existingSummary = trim((string) ($conversation->context_summary ?? ''));
        $prompt = ($existingSummary !== '' ? "Existing summary:\n{$existingSummary}\n\n" : '')
            . "New conversation messages to fold into the summary:\n{$transcript}\n\n"
            . 'Produce an updated, concise factual summary (under 250 words) preserving all key numbers, dates, names, IDs, constraints, and decisions. Do not invent information.';

        $simpleModel = (string) $this->settingsService->get('simple_task_model', '');
        $summaryModel = $this->aiService->isAllowedModel($simpleModel)
            ? $simpleModel
            : $this->aiService->defaultModel();

        try {
            $request = new \App\AI\DTOs\AIRequest(
                model: $summaryModel,
                messages: [['role' => 'user', 'content' => $prompt]],
                systemPrompt: 'You are a precise conversation summarizer. Preserve factual accuracy, numbers, dates, and business constraints in concise bullet points.',
                maxOutputTokens: 450,
                userIdentifier: 'user:' . $user->id,
            );

            $response = $this->aiService->generate($request);

            if (trim($response->content) !== '') {
                $conversation->forceFill([
                    'context_summary' => trim($response->content),
                    'summarized_until_message_id' => $lastSummarizedId,
                ])->save();

                $this->usageService->recordSuccess($user, $conversation, null, $response);
            }
        } catch (Throwable $e) {
            // Never break the user's active turn if background summarization fails.
            Log::warning('AI rolling summarization skipped due to provider error', [
                'conversation_uuid' => $conversation->uuid,
                'exception' => $e::class,
            ]);
        }
    }

    /**
     * Conservative token estimator (~3.5 chars/token for mixed English/Myanmar/code).
     */
    public function estimateTokens(string $text): int
    {
        $len = mb_strlen($text);
        if ($len === 0) {
            return 0;
        }

        return (int) ceil($len / 3.5);
    }

    /**
     * @param  \Illuminate\Support\Collection<int, AIMessage>  $messages
     */
    protected function estimatePayloadTokens(string $systemPrompt, $messages): int
    {
        $total = $this->estimateTokens($systemPrompt) + 12;
        foreach ($messages as $msg) {
            $total += $this->estimateTokens((string) $msg->content) + 6;
        }

        return $total;
    }

    /**
     * @param  array<string, mixed>  $settings
     */
    protected function buildSystemPrompt(
        array $settings,
        ?string $contextSummary,
        ?string $businessContextBlock
    ): string {
        $parts = [trim((string) config('ai.system_prompt'))];

        if (! empty($settings['concise_response_enabled'])) {
            $concise = trim((string) ($settings['concise_response_instruction'] ?? ''));
            if ($concise !== '') {
                $parts[] = $concise;
            }
        }

        if ($businessContextBlock !== null && trim($businessContextBlock) !== '') {
            $parts[] = "Verified workspace metrics (pre-calculated by backend services):\n" . trim($businessContextBlock);
        }

        if ($contextSummary !== null && trim($contextSummary) !== '') {
            $parts[] = "Conversation history summary (earlier turns):\n" . trim($contextSummary);
        }

        return implode("\n\n", array_filter($parts));
    }

    /**
     * @return \Illuminate\Support\Collection<int, AIMessage>
     */
    protected function loadRecentMessages(AIConversation $conversation, int $limit)
    {
        return AIMessage::query()
            ->where('conversation_id', $conversation->id)
            ->whereIn('role', [AIMessage::ROLE_USER, AIMessage::ROLE_ASSISTANT])
            ->whereIn('status', [AIMessage::STATUS_COMPLETED, AIMessage::STATUS_CANCELLED])
            ->when($conversation->summarized_until_message_id, function ($q, $lastId) {
                $q->where('id', '>', $lastId);
            })
            ->orderByDesc('id')
            ->limit($limit)
            ->get(['id', 'role', 'content'])
            ->reverse()
            ->values();
    }
}
