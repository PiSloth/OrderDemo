<?php

namespace App\Jobs;

use App\AI\DTOs\AIResponse;
use App\AI\Exceptions\AIProviderException;
use App\AI\Services\AIUsageService;
use App\AI\Transcription\Contracts\TranscriptionProvider;
use App\AI\Transcription\DTOs\TranscriptionRequest;
use App\Models\AI\AIUsageLog;
use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingTranscript;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

class TranscribeMeetingSegmentJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public int $timeout = 165;

    public function __construct(
        public readonly int $recordingId,
        public readonly int $segmentIndex = 0,
    ) {}

    /**
     * @return array<int, int>
     */
    public function backoff(): array
    {
        return [15, 45, 120];
    }

    public function handle(TranscriptionProvider $provider, AIUsageService $usageService): void
    {
        $recording = MeetingRecording::with('creator')->find($this->recordingId);
        if (! $recording || $recording->status !== MeetingRecording::STATUS_FINALIZED) {
            return;
        }

        $segments = is_array($recording->audio_segments) ? array_values($recording->audio_segments) : [];
        $segmentPos = $this->findSegmentPosition($segments, $this->segmentIndex);
        if ($segmentPos === null) {
            return;
        }

        $segment = $segments[$segmentPos];

        if (($segment['transcribed'] ?? false) === true) {
            $this->advanceOrComplete($recording, $segments, $segmentPos);

            return;
        }

        $recording->update([
            'transcription_status' => MeetingRecording::TRANSCRIPTION_PROCESSING,
            'transcription_error' => null,
        ]);

        $model = (string) ($recording->transcription_model ?: config('ai.transcription.model', 'gemini-3.5-flash-lite'));
        $requestId = Str::uuid()->toString();
        $startedAt = microtime(true);

        $request = new TranscriptionRequest(
            audioPath: (string) $segment['path'],
            audioDisk: (string) ($recording->audio_disk ?: config('ai.transcription.storage_disk', 'meetings_private')),
            mimeType: (string) ($segment['mime_type'] ?? $recording->mime_type ?? 'audio/webm'),
            model: $model,
            segmentIndex: (int) ($segment['index'] ?? $this->segmentIndex),
            segmentOffsetMs: max(0, (int) ($segment['start_ms'] ?? 0)),
            durationMs: isset($segment['duration_ms']) ? (int) $segment['duration_ms'] : null,
            timeoutSeconds: min(150, max(30, (int) config('ai.transcription.timeout', 150))),
            requestId: $requestId,
            recordingId: $recording->id,
        );

        try {
            $result = $provider->transcribe($request);
        } catch (AIProviderException $e) {
            if ($recording->creator) {
                $status = $e->errorCode === AIProviderException::CODE_RATE_LIMITED
                    ? AIUsageLog::STATUS_RATE_LIMITED
                    : AIUsageLog::STATUS_FAILED;

                $usageService->recordFailure(
                    $recording->creator,
                    null,
                    null,
                    $provider->name(),
                    $model,
                    $e->errorCode,
                    $status,
                    $requestId,
                    (int) round((microtime(true) - $startedAt) * 1000),
                    null,
                    $recording
                );
            }

            $nonRetryable = [
                AIProviderException::CODE_NOT_CONFIGURED,
                AIProviderException::CODE_AUTHENTICATION,
                AIProviderException::CODE_MODEL_NOT_AVAILABLE,
                AIProviderException::CODE_INVALID_REQUEST,
            ];

            if (in_array($e->errorCode, $nonRetryable, true)) {
                if ($this->job) {
                    $this->fail($e);
                } else {
                    $this->failed($e);
                }

                return;
            }

            if ($this->attempts() < $this->tries) {
                $recording->update([
                    'transcription_status' => MeetingRecording::TRANSCRIPTION_QUEUED,
                    'transcription_error' => $e->safeMessage,
                ]);
            }

            throw $e;
        }

        DB::transaction(function () use ($recording, $segments, $segmentPos, $segment, $result): void {
            $segIdx = (int) ($segment['index'] ?? $this->segmentIndex);

            MeetingTranscript::query()
                ->where('recording_id', $recording->id)
                ->where('segment_index', $segIdx)
                ->delete();

            $baseSequence = (int) MeetingTranscript::query()
                ->where('recording_id', $recording->id)
                ->max('sequence');

            $rows = [];
            $now = now();
            foreach ($result->segments as $idx => $item) {
                $rows[] = [
                    'recording_id' => $recording->id,
                    'sequence' => $baseSequence + $idx + 1,
                    'segment_index' => $segIdx,
                    'start_time_ms' => $item->startTimeMs,
                    'end_time_ms' => $item->endTimeMs,
                    'text' => $item->text,
                    'original_text' => $item->text,
                    'corrected_text' => null,
                    'language' => $item->language,
                    'speaker_label' => $item->speakerLabel,
                    'confidence' => $item->confidence,
                    'is_edited' => false,
                    'review_status' => MeetingTranscript::REVIEW_NOT_REVIEWED,
                    'uncertain_terms' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }

            if ($rows !== []) {
                MeetingTranscript::insert($rows);
            }

            $segments[$segmentPos]['transcribed'] = true;
            $completedCount = count(array_filter($segments, static fn (array $s): bool => (bool) ($s['transcribed'] ?? false)));

            $recording->update([
                'audio_segments' => $segments,
                'transcribed_segments' => $completedCount,
                'total_segments' => count($segments),
                'transcription_provider' => $result->provider,
                'transcription_model' => $result->model,
            ]);
        });

        if ($recording->creator) {
            $usageService->recordSuccess(
                $recording->creator,
                null,
                null,
                new AIResponse(
                    content: '',
                    provider: $result->provider,
                    model: $result->model,
                    providerResponseId: $result->providerResponseId,
                    inputTokens: $result->inputTokens,
                    outputTokens: $result->outputTokens,
                    finishReason: 'STOP',
                    metadata: [
                        'feature' => 'meeting_transcription',
                        'segment_index' => $this->segmentIndex,
                    ],
                    requestId: $result->requestId ?? $requestId,
                    latencyMs: $result->latencyMs,
                ),
                AIUsageLog::STATUS_SUCCEEDED,
                null,
                $recording
            );
        }

        $recording->refresh();
        $this->advanceOrComplete($recording, $segments, $segmentPos);
    }

    public function failed(Throwable $exception): void
    {
        $recording = MeetingRecording::find($this->recordingId);
        if (! $recording) {
            return;
        }

        $safeMessage = $exception instanceof AIProviderException
            ? $exception->safeMessage
            : 'Transcription failed due to a temporary processing error. Please retry.';

        Log::error('Meeting transcription job failed', [
            'recording_id' => $this->recordingId,
            'segment_index' => $this->segmentIndex,
            'exception' => $exception::class,
        ]);

        $recording->update([
            'transcription_status' => MeetingRecording::TRANSCRIPTION_FAILED,
            'transcription_error' => $safeMessage,
        ]);
    }

    /**
     * @param  array<int, array<string, mixed>>  $segments
     */
    protected function findSegmentPosition(array $segments, int $targetIndex): ?int
    {
        foreach ($segments as $pos => $segment) {
            if ((int) ($segment['index'] ?? $pos) === $targetIndex) {
                return $pos;
            }
        }

        return null;
    }

    /**
     * @param  array<int, array<string, mixed>>  $segments
     */
    protected function advanceOrComplete(MeetingRecording $recording, array $segments, int $currentPos): void
    {
        for ($pos = $currentPos + 1; $pos < count($segments); $pos++) {
            if (! ($segments[$pos]['transcribed'] ?? false)) {
                $nextIndex = (int) ($segments[$pos]['index'] ?? $pos);
                self::dispatch($recording->id, $nextIndex)
                    ->onQueue((string) config('ai.transcription.queue', 'default'));

                return;
            }
        }

        $recording->update([
            'transcription_status' => MeetingRecording::TRANSCRIPTION_COMPLETED,
            'transcription_error' => null,
            'completed_at' => now(),
        ]);
    }
}
