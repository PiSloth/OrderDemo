<?php

namespace App\AI\Transcription\Services;

use App\AI\DTOs\AIRequest;
use App\AI\Exceptions\AIProviderException;
use App\AI\Services\AIService;
use App\AI\Services\AIUsageService;
use App\Models\AI\AIUsageLog;
use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingTranscript;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class TranscriptCorrectionService
{
    public const SYSTEM_PROMPT = <<<'PROMPT'
You are a strict Burmese and English transcript proofreading assistant for speech-to-text output.
Your job is to improve the READABILITY LAYER of raw speech-to-text segments WITHOUT changing meaning, translating, summarizing, or inventing words.

MANDATORY RULES — NO EXCEPTIONS:
1. ONLY improve:
   - Burmese and English word spacing / word boundaries.
   - Punctuation (e.g. ။ , . ?).
   - Obvious speech-recognition spelling/homophone errors (e.g. "ဘက်ချက်" -> "Budget" when clearly referring to budget, "ကျောင်းကြားအပ်" -> "အကြောင်းကြားအပ်").
2. NEVER translate Burmese into English or English into Burmese. Preserve natural Burmese-English code-switching in its original spoken language.
3. NEVER summarize, paraphrase, rewrite tone, reorder ideas, or omit spoken words.
4. NEVER invent speaker names or missing facts.
5. CRITICAL UNCERTAINTY RULE: Do NOT silently change uncertain words, unclear phrases, proper names, branch names, numbers, dates, or [unclear] markers.
   - Whenever a word or phrase is uncertain or ambiguous, KEEP it conservatively (or keep [unclear]), set "needs_review": true, and add an entry to "uncertain_terms" with:
     - "original": the exact substring from the raw STT
     - "suggestion": your cautious candidate (or empty string if unknown)
     - "reason": short explanation of why a human must verify against the audio
6. Return JSON strictly matching the required schema with one entry for every input segment id.
PROMPT;

    public function __construct(
        protected AIService $aiService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * @param  array<int, int>|null  $transcriptIds
     * @return Collection<int, MeetingTranscript>
     */
    public function correctSegments(User $user, MeetingRecording $recording, ?array $transcriptIds = null): Collection
    {
        $query = MeetingTranscript::query()
            ->where('recording_id', $recording->id)
            ->orderBy('sequence');

        if ($transcriptIds !== null && $transcriptIds !== []) {
            $query->whereIn('id', array_map('intval', $transcriptIds));
        } else {
            $query->where('review_status', '!=', MeetingTranscript::REVIEW_REVIEWED);
        }

        $segments = $query->get();
        if ($segments->isEmpty()) {
            return collect();
        }

        $configuredModel = trim((string) config('ai.transcription.model', 'gemini-3.5-flash-lite'));
        $model = $this->aiService->isAllowedModel($configuredModel)
            ? $configuredModel
            : $this->aiService->defaultModel();

        $schema = [
            'type' => 'object',
            'properties' => [
                'corrections' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'properties' => [
                            'id' => ['type' => 'integer'],
                            'corrected_text' => ['type' => 'string'],
                            'needs_review' => ['type' => 'boolean'],
                            'uncertain_terms' => [
                                'type' => 'array',
                                'items' => [
                                    'type' => 'object',
                                    'properties' => [
                                        'original' => ['type' => 'string'],
                                        'suggestion' => ['type' => ['string', 'null']],
                                        'reason' => ['type' => 'string'],
                                    ],
                                    'required' => ['original', 'reason'],
                                ],
                            ],
                        ],
                        'required' => ['id', 'corrected_text', 'needs_review'],
                    ],
                ],
            ],
            'required' => ['corrections'],
        ];

        $updatedIds = [];

        foreach ($segments->chunk(20) as $batch) {
            $inputItems = $batch->map(static function (MeetingTranscript $seg): array {
                return [
                    'id' => (int) $seg->id,
                    'language' => $seg->language,
                    'raw_stt' => (string) ($seg->original_text ?? $seg->text),
                ];
            })->values()->all();

            $userMessage = "Clean spacing, punctuation, and obvious ASR errors only (no translation, no summarization). Flag any uncertain words for human review.\n\nSegments JSON:\n"
                . json_encode($inputItems, JSON_UNESCAPED_UNICODE);

            $requestId = Str::uuid()->toString();
            $request = new AIRequest(
                model: $model,
                messages: [
                    ['role' => 'user', 'content' => $userMessage],
                ],
                systemPrompt: self::SYSTEM_PROMPT,
                maxOutputTokens: max(4096, (int) config('ai.providers.' . $this->aiService->providerName() . '.max_output_tokens', 4096)),
                userIdentifier: (string) $user->id,
                contextMetadata: [
                    'feature' => 'meeting_transcript_correction',
                    'recording_id' => $recording->id,
                ],
                requestId: $requestId,
                temperature: 0.1,
                responseFormat: 'json_schema',
                responseSchema: $schema,
                responseSchemaName: 'transcript_corrections',
            );

            try {
                $response = $this->aiService->generate($request);
            } catch (AIProviderException $e) {
                $status = $e->errorCode === AIProviderException::CODE_RATE_LIMITED
                    ? AIUsageLog::STATUS_RATE_LIMITED
                    : AIUsageLog::STATUS_FAILED;

                $this->usageService->recordFailure(
                    $user,
                    null,
                    null,
                    $this->aiService->providerName(),
                    $model,
                    $e->errorCode,
                    $status,
                    $requestId,
                    null,
                    null,
                    $recording
                );

                throw $e;
            }

            $this->usageService->recordSuccess(
                $user,
                null,
                null,
                $response,
                AIUsageLog::STATUS_SUCCEEDED,
                null,
                $recording
            );

            $decoded = json_decode(trim($response->content), true);
            if (! is_array($decoded) || ! isset($decoded['corrections']) || ! is_array($decoded['corrections'])) {
                Log::warning('AI transcript correction returned invalid JSON structure', [
                    'recording_id' => $recording->id,
                    'request_id' => $requestId,
                ]);
                throw AIProviderException::providerUnavailable();
            }

            $batchById = $batch->keyBy('id');

            DB::transaction(function () use ($decoded, $batchById, &$updatedIds): void {
                foreach ($decoded['corrections'] as $item) {
                    if (! is_array($item) || ! isset($item['id'])) {
                        continue;
                    }

                    /** @var MeetingTranscript|null $segment */
                    $segment = $batchById->get((int) $item['id']);
                    if (! $segment) {
                        continue;
                    }

                    $original = (string) ($segment->original_text ?? $segment->text);
                    $corrected = trim((string) ($item['corrected_text'] ?? ''));
                    if ($corrected === '') {
                        continue;
                    }

                    $rawUncertain = is_array($item['uncertain_terms'] ?? null) ? $item['uncertain_terms'] : [];
                    $uncertainTerms = [];
                    foreach ($rawUncertain as $u) {
                        if (! is_array($u)) {
                            continue;
                        }
                        $origTerm = trim((string) ($u['original'] ?? ''));
                        $reason = trim((string) ($u['reason'] ?? ''));
                        if ($origTerm === '' || $reason === '') {
                            continue;
                        }
                        $uncertainTerms[] = [
                            'original' => mb_substr($origTerm, 0, 200),
                            'suggestion' => isset($u['suggestion']) && trim((string) $u['suggestion']) !== ''
                                ? mb_substr(trim((string) $u['suggestion']), 0, 200)
                                : null,
                            'reason' => mb_substr($reason, 0, 300),
                        ];
                    }

                    $needsReview = (bool) ($item['needs_review'] ?? false) || $uncertainTerms !== [];

                    $segment->forceFill([
                        // Immutable Raw STT layer & timestamps are NEVER modified here
                        'original_text' => $original,
                        'corrected_text' => $corrected,
                        'text' => $corrected,
                        'is_edited' => $corrected !== $original,
                        'uncertain_terms' => $uncertainTerms !== [] ? $uncertainTerms : null,
                        'ai_corrected_at' => now(),
                        'review_status' => $needsReview
                            ? MeetingTranscript::REVIEW_NEEDS_REVIEW
                            : ($segment->review_status === MeetingTranscript::REVIEW_REVIEWED
                                ? MeetingTranscript::REVIEW_REVIEWED
                                : MeetingTranscript::REVIEW_NOT_REVIEWED),
                    ])->save();

                    $updatedIds[] = $segment->id;
                }
            });
        }

        if ($updatedIds === []) {
            return collect();
        }

        return MeetingTranscript::query()
            ->where('recording_id', $recording->id)
            ->whereIn('id', $updatedIds)
            ->orderBy('sequence')
            ->get();
    }
}
