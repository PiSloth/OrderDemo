<?php

namespace App\AI\Transcription\Services;

use App\AI\Transcription\Exceptions\DuplicateChunkException;
use App\AI\Transcription\Exceptions\IncompleteRecordingException;
use App\Jobs\TranscribeMeetingSegmentJob;
use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingRecordingChunk;
use App\Models\AI\MeetingTranscript;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Throwable;

class MeetingRecordingService
{
    public const ALLOWED_MIME_TYPES = [
        'audio/webm',
        'audio/ogg',
        'audio/mp4',
        'audio/mpeg',
        'audio/wav',
        'audio/x-wav',
        'video/webm',
    ];

    /**
     * @param  array<string, mixed>  $data
     */
    public function createSession(User $user, array $data): MeetingRecording
    {
        $title = trim((string) ($data['title'] ?? ''));
        if ($title === '') {
            $title = 'Meeting ' . now()->format('Y-m-d H:i');
        }

        return MeetingRecording::create([
            'uuid' => (string) Str::uuid(),
            'title' => mb_substr($title, 0, 255),
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_RECORDING,
            'recording_started_at' => now(),
            'duration_seconds' => 0,
            'audio_disk' => (string) config('ai.transcription.storage_disk', 'meetings_private'),
            'mime_type' => $this->normalizeMimeType($data['mime_type'] ?? 'audio/webm'),
            'file_size' => 0,
            'uploaded_chunks' => 0,
            'transcription_status' => MeetingRecording::TRANSCRIPTION_PENDING,
        ]);
    }

    /**
     * @param  array<string, mixed>  $meta
     */
    public function storeChunk(MeetingRecording $recording, UploadedFile $file, array $meta): MeetingRecordingChunk
    {
        if (in_array($recording->status, [MeetingRecording::STATUS_FINALIZING, MeetingRecording::STATUS_FINALIZED], true)) {
            abort(409, 'This recording has already been finalized and cannot accept new chunks.');
        }

        $maxChunkBytes = max(1024, (int) config('ai.transcription.max_chunk_bytes', 20 * 1024 * 1024));
        $fileSize = (int) $file->getSize();
        if ($fileSize <= 0) {
            throw ValidationException::withMessages(['chunk' => ['Uploaded audio chunk is empty.']]);
        }
        if ($fileSize > $maxChunkBytes) {
            throw ValidationException::withMessages(['chunk' => ["Audio chunk exceeds maximum allowed size ({$maxChunkBytes} bytes)."]]);
        }

        $rawMime = (string) ($meta['mime_type'] ?? $file->getClientMimeType() ?? $file->getMimeType() ?? 'audio/webm');
        $baseMime = $this->normalizeMimeType($rawMime);
        if (! in_array($baseMime, self::ALLOWED_MIME_TYPES, true)) {
            throw ValidationException::withMessages(['mime_type' => ["Unsupported audio format ({$baseMime})."]]);
        }

        $computedChecksum = hash_file('sha256', $file->getRealPath());
        if ($computedChecksum === false) {
            throw new RuntimeException('Failed to calculate audio chunk checksum.');
        }

        if (! empty($meta['checksum'])) {
            $provided = strtolower(trim((string) $meta['checksum']));
            if (! hash_equals($computedChecksum, $provided)) {
                throw ValidationException::withMessages(['checksum' => ['Audio chunk checksum mismatch. Please retry upload.']]);
            }
        }

        $sequence = (int) $meta['sequence'];
        $segmentIndex = max(0, (int) ($meta['segment_index'] ?? 0));
        $segmentSequence = max(0, (int) ($meta['segment_sequence'] ?? $sequence));
        $segmentStartMs = max(0, (int) ($meta['segment_start_ms'] ?? 0));
        $durationMs = isset($meta['duration_ms']) && is_numeric($meta['duration_ms'])
            ? max(0, (int) $meta['duration_ms'])
            : null;

        $existing = MeetingRecordingChunk::query()
            ->where('recording_id', $recording->id)
            ->where('sequence', $sequence)
            ->first();

        if ($existing) {
            throw new DuplicateChunkException(
                $sequence,
                hash_equals(strtolower($existing->checksum), strtolower($computedChecksum)),
                $existing->id
            );
        }

        $diskName = $recording->audio_disk ?: (string) config('ai.transcription.storage_disk', 'meetings_private');
        $directory = "recordings/{$recording->uuid}/chunks";
        $filename = sprintf('seg_%04d_sseq_%06d_seq_%06d.bin', $segmentIndex, $segmentSequence, $sequence);

        $storedPath = Storage::disk($diskName)->putFileAs($directory, $file, $filename);
        if ($storedPath === false) {
            throw new RuntimeException('Failed to persist audio chunk to private storage.');
        }

        try {
            $chunk = DB::transaction(function () use (
                $recording,
                $sequence,
                $segmentIndex,
                $segmentSequence,
                $segmentStartMs,
                $durationMs,
                $storedPath,
                $fileSize,
                $computedChecksum,
                $baseMime
            ): MeetingRecordingChunk {
                $chunk = MeetingRecordingChunk::create([
                    'recording_id' => $recording->id,
                    'sequence' => $sequence,
                    'segment_index' => $segmentIndex,
                    'segment_sequence' => $segmentSequence,
                    'segment_start_ms' => $segmentStartMs,
                    'duration_ms' => $durationMs,
                    'storage_path' => $storedPath,
                    'file_size' => $fileSize,
                    'checksum' => $computedChecksum,
                    'upload_status' => MeetingRecordingChunk::STATUS_UPLOADED,
                ]);

                $count = MeetingRecordingChunk::query()
                    ->where('recording_id', $recording->id)
                    ->count();

                $recording->forceFill([
                    'uploaded_chunks' => $count,
                    'mime_type' => $baseMime === 'video/webm' ? 'audio/webm' : $baseMime,
                ])->save();

                return $chunk;
            });
        } catch (Throwable $e) {
            Storage::disk($diskName)->delete($storedPath);

            $duplicate = MeetingRecordingChunk::query()
                ->where('recording_id', $recording->id)
                ->where('sequence', $sequence)
                ->first();
            if ($duplicate) {
                throw new DuplicateChunkException(
                    $sequence,
                    hash_equals(strtolower($duplicate->checksum), strtolower($computedChecksum)),
                    $duplicate->id
                );
            }

            throw $e;
        }

        return $chunk;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function updateSession(MeetingRecording $recording, array $data): MeetingRecording
    {
        $updates = [];

        if (array_key_exists('title', $data) && trim((string) $data['title']) !== '') {
            $updates['title'] = mb_substr(trim((string) $data['title']), 0, 255);
        }

        if (
            array_key_exists('status', $data)
            && ! in_array($recording->status, [MeetingRecording::STATUS_FINALIZING, MeetingRecording::STATUS_FINALIZED], true)
        ) {
            $allowed = [
                MeetingRecording::STATUS_RECORDING,
                MeetingRecording::STATUS_PAUSED,
                MeetingRecording::STATUS_INTERRUPTED,
            ];
            if (in_array($data['status'], $allowed, true)) {
                $updates['status'] = $data['status'];
            }
        }

        if (
            array_key_exists('duration_seconds', $data)
            && ! in_array($recording->status, [MeetingRecording::STATUS_FINALIZING, MeetingRecording::STATUS_FINALIZED], true)
        ) {
            $updates['duration_seconds'] = max(0, (int) $data['duration_seconds']);
        }

        if ($updates !== []) {
            $recording->update($updates);
        }

        return $recording->fresh();
    }

    /**
     * Prepare an existing meeting conversation to receive another continuous recording take.
     * Existing audio segments, transcripts, and reviewed edits are preserved untouched.
     *
     * @return array{recording: MeetingRecording, append: array{next_sequence: int, next_segment_index: int, base_duration_ms: int, base_duration_seconds: int}}
     */
    public function continueSession(MeetingRecording $recording): array
    {
        if (in_array($recording->status, [
            MeetingRecording::STATUS_FINALIZING,
            MeetingRecording::STATUS_RECORDING,
            MeetingRecording::STATUS_PAUSED,
        ], true)) {
            abort(409, 'This recording session is already active or finalizing.');
        }

        $maxChunkSeq = (int) MeetingRecordingChunk::query()
            ->where('recording_id', $recording->id)
            ->max('sequence');
        $nextSequence = max(1, $maxChunkSeq + 1);

        $existingSegments = is_array($recording->audio_segments) ? $recording->audio_segments : [];
        $nextSegmentIndex = 0;
        if ($existingSegments !== []) {
            $maxSegIdx = max(array_map(static fn (array $s): int => (int) ($s['index'] ?? 0), $existingSegments));
            $nextSegmentIndex = $maxSegIdx + 1;
        }

        $maxTranscriptEndMs = (int) MeetingTranscript::query()
            ->where('recording_id', $recording->id)
            ->max('end_time_ms');
        $baseDurationMs = max((int) $recording->duration_seconds * 1000, $maxTranscriptEndMs);

        $recording->update([
            'status' => MeetingRecording::STATUS_RECORDING,
        ]);

        return [
            'recording' => $recording->fresh(),
            'append' => [
                'next_sequence' => $nextSequence,
                'next_segment_index' => $nextSegmentIndex,
                'base_duration_ms' => $baseDurationMs,
                'base_duration_seconds' => (int) floor($baseDurationMs / 1000),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function finalize(MeetingRecording $recording, array $data): MeetingRecording
    {
        if ($recording->status === MeetingRecording::STATUS_FINALIZED) {
            return $recording;
        }

        if ($recording->status === MeetingRecording::STATUS_FINALIZING) {
            abort(409, 'This recording is currently being finalized.');
        }

        $startSequence = max(1, (int) ($data['start_sequence'] ?? 1));
        $totalChunks = (int) ($data['total_chunks'] ?? 0);
        if ($totalChunks < $startSequence) {
            throw ValidationException::withMessages(['total_chunks' => ['Recording take must contain at least one audio chunk.']]);
        }

        $diskName = $recording->audio_disk ?: (string) config('ai.transcription.storage_disk', 'meetings_private');
        $disk = Storage::disk($diskName);

        $chunks = MeetingRecordingChunk::query()
            ->where('recording_id', $recording->id)
            ->whereBetween('sequence', [$startSequence, $totalChunks])
            ->orderBy('sequence')
            ->get();

        $chunksBySequence = $chunks->keyBy('sequence');
        $missingSequences = [];
        for ($seq = $startSequence; $seq <= $totalChunks; $seq++) {
            $chunk = $chunksBySequence->get($seq);
            if (! $chunk || $chunk->upload_status !== MeetingRecordingChunk::STATUS_UPLOADED || ! $disk->exists($chunk->storage_path)) {
                $missingSequences[] = $seq;
            }
        }

        if ($missingSequences !== []) {
            throw new IncompleteRecordingException($missingSequences);
        }

        $recording->update([
            'status' => MeetingRecording::STATUS_FINALIZING,
        ]);

        $mimeType = $this->normalizeMimeType($data['mime_type'] ?? $recording->mime_type ?? 'audio/webm');
        if ($mimeType === 'video/webm') {
            $mimeType = 'audio/webm';
        }
        $ext = $this->extensionForMimeType($mimeType);

        try {
            $grouped = $chunks
                ->groupBy('segment_index')
                ->sortKeys();

            $existingManifest = is_array($recording->audio_segments) ? $recording->audio_segments : [];
            $manifestByIndex = [];
            foreach ($existingManifest as $existingSeg) {
                $manifestByIndex[(int) ($existingSeg['index'] ?? 0)] = $existingSeg;
            }

            $newSegmentIndices = [];

            foreach ($grouped as $segmentIndex => $segmentChunks) {
                $orderedChunks = $segmentChunks->sortBy(static function (MeetingRecordingChunk $c): string {
                    return sprintf('%010d-%010d', $c->segment_sequence, $c->sequence);
                })->values();

                $segIdxInt = (int) $segmentIndex;
                $segmentPath = sprintf('recordings/%s/segments/segment_%04d.%s', $recording->uuid, $segIdxInt, $ext);
                $segmentSize = $this->streamConcatenateChunks($diskName, $orderedChunks->all(), $segmentPath);

                if ($segmentSize <= 0) {
                    throw new RuntimeException("Assembled audio segment {$segmentIndex} is empty.");
                }

                $firstChunk = $orderedChunks->first();
                $durationMs = (int) $orderedChunks->sum(static fn (MeetingRecordingChunk $c): int => (int) ($c->duration_ms ?? 0));

                $manifestByIndex[$segIdxInt] = [
                    'index' => $segIdxInt,
                    'path' => $segmentPath,
                    'start_ms' => (int) ($firstChunk?->segment_start_ms ?? 0),
                    'duration_ms' => $durationMs > 0 ? $durationMs : null,
                    'file_size' => $segmentSize,
                    'mime_type' => $mimeType,
                    'transcribed' => false,
                ];
                $newSegmentIndices[] = $segIdxInt;
            }

            if ($manifestByIndex === [] || $newSegmentIndices === []) {
                throw new RuntimeException('No audio segments could be assembled.');
            }

            ksort($manifestByIndex);
            $mergedManifest = array_values($manifestByIndex);
            $totalSize = array_sum(array_map(static fn (array $s): int => (int) ($s['file_size'] ?? 0), $mergedManifest));
            $transcribedCount = count(array_filter($mergedManifest, static fn (array $s): bool => (bool) ($s['transcribed'] ?? false)));
            $durationSeconds = max((int) $recording->duration_seconds, max(0, (int) ($data['duration_seconds'] ?? 0)));
            $firstNewSegmentIndex = min($newSegmentIndices);

            $recording->update([
                'status' => MeetingRecording::STATUS_FINALIZED,
                'recording_ended_at' => now(),
                'duration_seconds' => $durationSeconds,
                'audio_disk' => $diskName,
                'audio_path' => $mergedManifest[0]['path'],
                'audio_segments' => $mergedManifest,
                'mime_type' => $mimeType,
                'file_size' => $totalSize,
                'expected_chunks' => max((int) ($recording->expected_chunks ?? 0), $totalChunks),
                'uploaded_chunks' => max((int) $recording->uploaded_chunks, $totalChunks),
                'transcription_provider' => (string) config('ai.transcription.provider', 'gemini'),
                'transcription_model' => (string) config('ai.transcription.model', 'gemini-3.5-flash-lite'),
                'transcription_status' => MeetingRecording::TRANSCRIPTION_QUEUED,
                'transcription_error' => null,
                'total_segments' => count($mergedManifest),
                'transcribed_segments' => $transcribedCount,
                'completed_at' => null,
            ]);

            $this->purgeTemporaryChunks($recording, $diskName);

            TranscribeMeetingSegmentJob::dispatch($recording->id, $firstNewSegmentIndex)
                ->onQueue((string) config('ai.transcription.queue', 'default'));

            return $recording->fresh();
        } catch (Throwable $e) {
            Log::error('Failed to finalize meeting recording', [
                'recording_id' => $recording->id,
                'exception' => $e::class,
            ]);

            $recording->update([
                'status' => MeetingRecording::STATUS_INTERRUPTED,
                'transcription_status' => MeetingRecording::TRANSCRIPTION_FAILED,
                'transcription_error' => 'Failed to assemble audio file for transcription. Please retry finalization.',
            ]);

            throw $e;
        }
    }

    public function retryTranscription(MeetingRecording $recording): MeetingRecording
    {
        if ($recording->status !== MeetingRecording::STATUS_FINALIZED) {
            abort(422, 'Only finalized recordings can be transcribed.');
        }

        if ($recording->transcription_status === MeetingRecording::TRANSCRIPTION_PROCESSING) {
            $isStuck = $recording->updated_at !== null && $recording->updated_at->lt(now()->subMinutes(5));
            if (! $isStuck) {
                abort(409, 'Transcription is already in progress.');
            }
        }

        $segments = is_array($recording->audio_segments) ? $recording->audio_segments : [];
        if ($segments === []) {
            abort(422, 'No finalized audio segments are available for transcription.');
        }

        $firstPendingIndex = null;
        foreach ($segments as $idx => $segment) {
            if (! ($segment['transcribed'] ?? false)) {
                $firstPendingIndex = (int) ($segment['index'] ?? $idx);
                break;
            }
        }

        if ($firstPendingIndex === null) {
            // Reset all segments if user explicitly retries a completed recording
            foreach ($segments as $idx => $segment) {
                $segments[$idx]['transcribed'] = false;
            }
            $firstPendingIndex = (int) ($segments[0]['index'] ?? 0);
            $recording->audio_segments = $segments;
            $recording->transcribed_segments = 0;
        }

        $recording->forceFill([
            'transcription_provider' => (string) config('ai.transcription.provider', 'gemini'),
            'transcription_model' => (string) config('ai.transcription.model', 'gemini-3.5-flash-lite'),
            'transcription_status' => MeetingRecording::TRANSCRIPTION_QUEUED,
            'transcription_error' => null,
            'completed_at' => null,
        ])->save();

        TranscribeMeetingSegmentJob::dispatch($recording->id, $firstPendingIndex)
            ->onQueue((string) config('ai.transcription.queue', 'default'));

        return $recording->fresh();
    }

    /**
     * @param  array<string, mixed>|string  $data
     */
    public function updateTranscriptSegment(
        MeetingRecording $recording,
        MeetingTranscript $transcript,
        array|string $data,
        ?User $actor = null
    ): MeetingTranscript {
        if ((int) $transcript->recording_id !== (int) $recording->id) {
            abort(404);
        }

        if (is_string($data)) {
            $data = ['corrected_text' => $data];
        }

        // Guarantee immutable original_text is locked once and never overwritten
        $originalText = $transcript->original_text !== null ? (string) $transcript->original_text : (string) $transcript->text;
        $updates = [
            'original_text' => $originalText,
        ];

        $resetToOriginal = (bool) ($data['reset_to_original'] ?? false);

        if ($resetToOriginal) {
            $updates['corrected_text'] = null;
            $updates['text'] = $originalText;
            $updates['is_edited'] = false;
            $updates['uncertain_terms'] = null;
            $updates['review_status'] = MeetingTranscript::REVIEW_NOT_REVIEWED;
            $updates['reviewed_at'] = null;
            $updates['reviewed_by'] = null;
        } else {
            if (array_key_exists('corrected_text', $data) || array_key_exists('text', $data)) {
                $rawText = array_key_exists('corrected_text', $data) ? $data['corrected_text'] : $data['text'];
                $cleaned = trim((string) ($rawText ?? ''));
                if ($cleaned === '') {
                    throw ValidationException::withMessages(['text' => ['Transcript segment text cannot be empty.']]);
                }

                $updates['corrected_text'] = $cleaned;
                $updates['text'] = $cleaned;
                $updates['is_edited'] = $cleaned !== $originalText;
            }

            if (array_key_exists('speaker_label', $data)) {
                $speaker = trim((string) ($data['speaker_label'] ?? ''));
                $updates['speaker_label'] = $speaker !== '' ? mb_substr($speaker, 0, 64) : null;
            }

            if (array_key_exists('review_status', $data) && $data['review_status'] !== null) {
                $status = (string) $data['review_status'];
                if (! in_array($status, [
                    MeetingTranscript::REVIEW_NOT_REVIEWED,
                    MeetingTranscript::REVIEW_NEEDS_REVIEW,
                    MeetingTranscript::REVIEW_REVIEWED,
                ], true)) {
                    throw ValidationException::withMessages(['review_status' => ['Invalid review status.']]);
                }

                $updates['review_status'] = $status;
                if ($status === MeetingTranscript::REVIEW_REVIEWED) {
                    $updates['reviewed_at'] = now();
                    $updates['reviewed_by'] = $actor?->id;
                    $updates['uncertain_terms'] = null;
                } else {
                    $updates['reviewed_at'] = null;
                    $updates['reviewed_by'] = null;
                }
            }
        }

        // Preserve timestamps strictly (start_time_ms and end_time_ms are never modified here)
        $transcript->update($updates);

        return $transcript->fresh();
    }

    /**
     * Split a transcript segment into two segments at $splitTimeMs while preserving total timestamp span.
     *
     * @return \Illuminate\Support\Collection<int, MeetingTranscript>
     */
    public function splitTranscriptSegment(
        MeetingRecording $recording,
        MeetingTranscript $transcript,
        int $splitTimeMs,
        string $firstText,
        string $secondText
    ) {
        if ((int) $transcript->recording_id !== (int) $recording->id) {
            abort(404);
        }

        $first = trim($firstText);
        $second = trim($secondText);
        if ($first === '' || $second === '') {
            throw ValidationException::withMessages(['text' => ['Both split parts must contain text.']]);
        }

        $startMs = (int) $transcript->start_time_ms;
        $endMs = (int) $transcript->end_time_ms;
        if ($splitTimeMs <= $startMs || $splitTimeMs >= $endMs) {
            throw ValidationException::withMessages([
                'split_time_ms' => ["Split timestamp must be strictly between {$startMs}ms and {$endMs}ms."],
            ]);
        }

        $originalText = $transcript->original_text !== null ? (string) $transcript->original_text : (string) $transcript->text;

        DB::transaction(function () use ($recording, $transcript, $splitTimeMs, $endMs, $first, $second, $originalText): void {
            // Shift follower sequences descending to avoid unique constraint collisions
            $followers = MeetingTranscript::query()
                ->where('recording_id', $recording->id)
                ->where('sequence', '>', $transcript->sequence)
                ->orderByDesc('sequence')
                ->get(['id', 'sequence']);

            foreach ($followers as $follower) {
                MeetingTranscript::where('id', $follower->id)->update(['sequence' => $follower->sequence + 1]);
            }

            $transcript->update([
                'end_time_ms' => $splitTimeMs,
                'original_text' => $originalText,
                'corrected_text' => $first,
                'text' => $first,
                'is_edited' => true,
                'review_status' => MeetingTranscript::REVIEW_NEEDS_REVIEW,
                'reviewed_at' => null,
                'reviewed_by' => null,
            ]);

            MeetingTranscript::create([
                'recording_id' => $recording->id,
                'sequence' => $transcript->sequence + 1,
                'segment_index' => $transcript->segment_index,
                'start_time_ms' => $splitTimeMs,
                'end_time_ms' => $endMs,
                'original_text' => $originalText,
                'corrected_text' => $second,
                'text' => $second,
                'language' => $transcript->language,
                'speaker_label' => $transcript->speaker_label,
                'confidence' => $transcript->confidence,
                'is_edited' => true,
                'review_status' => MeetingTranscript::REVIEW_NEEDS_REVIEW,
            ]);
        });

        return MeetingTranscript::query()
            ->where('recording_id', $recording->id)
            ->orderBy('sequence')
            ->get();
    }

    /**
     * Merge contiguous transcript segments (same audio segment) into one segment preserving raw STT text & bounds.
     *
     * @param  array<int, int>  $transcriptIds
     * @return \Illuminate\Support\Collection<int, MeetingTranscript>
     */
    public function mergeTranscriptSegments(MeetingRecording $recording, array $transcriptIds)
    {
        $ids = array_values(array_unique(array_map('intval', $transcriptIds)));
        if (count($ids) < 2) {
            throw ValidationException::withMessages(['transcript_ids' => ['Select at least 2 segments to merge.']]);
        }

        $targets = MeetingTranscript::query()
            ->where('recording_id', $recording->id)
            ->whereIn('id', $ids)
            ->orderBy('sequence')
            ->get();

        if ($targets->count() !== count($ids)) {
            abort(404, 'One or more transcript segments were not found for this recording.');
        }

        $first = $targets->first();
        $expectedSeq = (int) $first->sequence;
        foreach ($targets as $item) {
            if ((int) $item->segment_index !== (int) $first->segment_index) {
                throw ValidationException::withMessages([
                    'transcript_ids' => ['Only segments belonging to the same audio file segment can be merged.'],
                ]);
            }
            if ((int) $item->sequence !== $expectedSeq) {
                throw ValidationException::withMessages([
                    'transcript_ids' => ['Only contiguous adjacent segments can be merged.'],
                ]);
            }
            $expectedSeq++;
        }

        DB::transaction(function () use ($recording, $targets, $first): void {
            $mergedOriginal = $targets
                ->map(static fn (MeetingTranscript $t): string => trim((string) ($t->original_text ?? $t->text)))
                ->filter()
                ->implode(' ');

            $mergedCorrected = $targets
                ->map(static fn (MeetingTranscript $t): string => trim((string) ($t->corrected_text ?? $t->original_text ?? $t->text)))
                ->filter()
                ->implode(' ');

            $mergedUncertain = [];
            foreach ($targets as $t) {
                if (is_array($t->uncertain_terms)) {
                    foreach ($t->uncertain_terms as $u) {
                        $mergedUncertain[] = $u;
                    }
                }
            }

            $first->update([
                'start_time_ms' => (int) $targets->min('start_time_ms'),
                'end_time_ms' => (int) $targets->max('end_time_ms'),
                'original_text' => $mergedOriginal,
                'corrected_text' => $mergedCorrected,
                'text' => $mergedCorrected,
                'is_edited' => true,
                'review_status' => MeetingTranscript::REVIEW_NEEDS_REVIEW,
                'uncertain_terms' => $mergedUncertain !== [] ? $mergedUncertain : null,
                'reviewed_at' => null,
                'reviewed_by' => null,
            ]);

            $deleteIds = $targets->slice(1)->pluck('id')->all();
            MeetingTranscript::whereIn('id', $deleteIds)->delete();

            // Re-sequence cleanly 1..N (use temp negative/high offset? Sequential ascending is safe since deleted rows leave gaps strictly >= current)
            $remaining = MeetingTranscript::query()
                ->where('recording_id', $recording->id)
                ->orderBy('sequence')
                ->get(['id', 'sequence']);

            $seq = 1;
            foreach ($remaining as $row) {
                if ((int) $row->sequence !== $seq) {
                    MeetingTranscript::where('id', $row->id)->update(['sequence' => $seq]);
                }
                $seq++;
            }
        });

        return MeetingTranscript::query()
            ->where('recording_id', $recording->id)
            ->orderBy('sequence')
            ->get();
    }

    public function exportPlainText(MeetingRecording $recording, string $layer = 'corrected'): string
    {
        $recording->loadMissing('transcripts');
        $normalizedLayer = in_array($layer, ['corrected', 'original', 'both'], true) ? $layer : 'corrected';
        $layerLabel = match ($normalizedLayer) {
            'original' => 'Original Transcript (Raw STT)',
            'both' => 'Original (Raw STT) + Corrected Reading Text',
            default => 'Corrected Reading Text',
        };

        $lines = [
            $recording->title,
            str_repeat('=', min(60, max(12, mb_strlen($recording->title)))),
            'Recorded: ' . ($recording->recording_started_at?->format('Y-m-d H:i') ?? 'N/A'),
            'Duration: ' . $this->formatDuration((int) $recording->duration_seconds),
            'Layer: ' . $layerLabel,
            'Status: ' . $recording->transcription_status,
            '',
        ];

        if ($recording->transcripts->isEmpty()) {
            $lines[] = '(No transcript segments available yet.)';
        } else {
            foreach ($recording->transcripts as $segment) {
                $ts = $this->formatTimestampMs((int) $segment->start_time_ms);
                $endTs = $this->formatTimestampMs((int) $segment->end_time_ms);
                $header = $segment->speaker_label
                    ? "[{$ts}-{$endTs}] {$segment->speaker_label}: "
                    : "[{$ts}-{$endTs}] ";
                $rawText = (string) ($segment->original_text ?? $segment->text);
                $readingText = (string) ($segment->corrected_text ?? $rawText);

                if ($normalizedLayer === 'original') {
                    $lines[] = $header . $rawText;
                } elseif ($normalizedLayer === 'both' && $segment->corrected_text !== null && $segment->corrected_text !== $rawText) {
                    $lines[] = $header . '[Corrected] ' . $readingText;
                    $lines[] = str_repeat(' ', 2) . '[Raw STT] ' . $rawText;
                } else {
                    $lines[] = $header . $readingText;
                }
            }
        }

        return implode("\n", $lines) . "\n";
    }

    public function deleteRecording(MeetingRecording $recording): void
    {
        $diskName = $recording->audio_disk ?: (string) config('ai.transcription.storage_disk', 'meetings_private');
        $directory = "recordings/{$recording->uuid}";

        try {
            Storage::disk($diskName)->deleteDirectory($directory);
        } catch (Throwable $e) {
            Log::warning('Failed to delete meeting private storage directory', [
                'recording_id' => $recording->id,
                'exception' => $e::class,
            ]);
        }

        $recording->delete();
    }

    /**
     * @param  array<int, MeetingRecordingChunk>  $chunks
     */
    protected function streamConcatenateChunks(string $diskName, array $chunks, string $targetPath): int
    {
        $disk = Storage::disk($diskName);
        $tempPath = tempnam(sys_get_temp_dir(), 'stt_mtg_');
        if ($tempPath === false) {
            throw new RuntimeException('Unable to allocate temporary file for segment assembly.');
        }

        $out = fopen($tempPath, 'wb');
        if (! is_resource($out)) {
            @unlink($tempPath);
            throw new RuntimeException('Unable to open temporary assembly stream.');
        }

        $bytesWritten = 0;
        try {
            foreach ($chunks as $chunk) {
                $in = $disk->readStream($chunk->storage_path);
                if (! is_resource($in)) {
                    throw new RuntimeException("Unable to read audio chunk sequence {$chunk->sequence}.");
                }
                try {
                    $copied = stream_copy_to_stream($in, $out);
                    if ($copied === false) {
                        throw new RuntimeException("Failed copying chunk sequence {$chunk->sequence}.");
                    }
                    $bytesWritten += $copied;
                } finally {
                    fclose($in);
                }
            }
            fclose($out);
            $out = null;

            $storeStream = fopen($tempPath, 'rb');
            if (! is_resource($storeStream)) {
                throw new RuntimeException('Unable to reopen assembled audio segment.');
            }
            try {
                $disk->writeStream($targetPath, $storeStream);
            } finally {
                fclose($storeStream);
            }

            return $bytesWritten;
        } finally {
            if (is_resource($out)) {
                fclose($out);
            }
            @unlink($tempPath);
        }
    }

    protected function purgeTemporaryChunks(MeetingRecording $recording, string $diskName): void
    {
        $disk = Storage::disk($diskName);

        try {
            $disk->deleteDirectory("recordings/{$recording->uuid}/chunks");
        } catch (Throwable $e) {
            Log::warning('Failed to purge temporary meeting chunk directory', [
                'recording_id' => $recording->id,
                'exception' => $e::class,
            ]);
        }

        MeetingRecordingChunk::query()
            ->where('recording_id', $recording->id)
            ->update(['upload_status' => MeetingRecordingChunk::STATUS_CLEANED]);
    }

    protected function normalizeMimeType(string $mimeType): string
    {
        $base = strtolower(trim(explode(';', $mimeType)[0] ?? 'audio/webm'));

        return $base !== '' ? $base : 'audio/webm';
    }

    protected function extensionForMimeType(string $mimeType): string
    {
        return match ($mimeType) {
            'audio/ogg' => 'ogg',
            'audio/mp4' => 'm4a',
            'audio/mpeg' => 'mp3',
            'audio/wav', 'audio/x-wav' => 'wav',
            default => 'webm',
        };
    }

    protected function formatDuration(int $seconds): string
    {
        $hours = intdiv($seconds, 3600);
        $minutes = intdiv($seconds % 3600, 60);
        $secs = $seconds % 60;

        return sprintf('%02d:%02d:%02d', $hours, $minutes, $secs);
    }

    protected function formatTimestampMs(int $ms): string
    {
        return $this->formatDuration(intdiv(max(0, $ms), 1000));
    }
}
