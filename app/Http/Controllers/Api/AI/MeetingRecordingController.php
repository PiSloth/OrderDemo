<?php

namespace App\Http\Controllers\Api\AI;

use App\AI\Exceptions\AIProviderException;
use App\AI\Transcription\Exceptions\DuplicateChunkException;
use App\AI\Transcription\Exceptions\IncompleteRecordingException;
use App\AI\Transcription\Services\MeetingRecordingService;
use App\AI\Transcription\Services\TranscriptCorrectionService;
use App\Http\Controllers\Controller;
use App\Http\Resources\AI\MeetingRecordingResource;
use App\Http\Resources\AI\MeetingTranscriptResource;
use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingTranscript;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class MeetingRecordingController extends Controller
{
    public function __construct(
        protected MeetingRecordingService $recordingService,
        protected TranscriptCorrectionService $correctionService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $query = MeetingRecording::query()
            ->where('created_by', $request->user()->id)
            ->withCount('transcripts')
            ->latest();

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            $query->where('title', 'like', "%{$search}%");
        }

        $status = trim((string) $request->query('status', ''));
        if ($status !== '') {
            $query->where('transcription_status', $status);
        }

        $perPage = max(1, min(50, (int) $request->query('per_page', 20)));
        $paginator = $query->paginate($perPage);

        return MeetingRecordingResource::collection($paginator)->response();
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'mime_type' => ['nullable', 'string', 'max:100'],
        ]);

        $recording = $this->recordingService->createSession($request->user(), $data);

        return response()->json([
            'data' => (new MeetingRecordingResource($recording))->resolve(),
            'config' => [
                'chunk_timeslice_ms' => (int) config('ai.transcription.chunk_timeslice_ms', 15000),
                'segment_duration_seconds' => (int) config('ai.transcription.segment_duration_seconds', 600),
                'max_recording_seconds' => (int) config('ai.transcription.max_recording_seconds', 14400),
                'max_chunk_bytes' => (int) config('ai.transcription.max_chunk_bytes', 20 * 1024 * 1024),
            ],
        ], 201);
    }

    public function show(string $uuid): JsonResponse
    {
        $recording = MeetingRecording::query()
            ->where('uuid', $uuid)
            ->with(['transcripts', 'chunks:id,recording_id,sequence'])
            ->withCount('transcripts')
            ->firstOrFail();

        $this->authorize('view', $recording);

        return response()->json([
            'data' => (new MeetingRecordingResource($recording))->resolve(),
        ]);
    }

    public function update(Request $request, string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('update', $recording);

        $data = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'status' => ['sometimes', Rule::in([
                MeetingRecording::STATUS_RECORDING,
                MeetingRecording::STATUS_PAUSED,
                MeetingRecording::STATUS_INTERRUPTED,
            ])],
            'duration_seconds' => ['sometimes', 'integer', 'min:0', 'max:86400'],
        ]);

        $updated = $this->recordingService->updateSession($recording, $data);

        return response()->json([
            'data' => (new MeetingRecordingResource($updated))->resolve(),
        ]);
    }

    public function uploadChunk(Request $request, string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('uploadChunk', $recording);

        $data = $request->validate([
            'chunk' => ['required', 'file'],
            'sequence' => ['required', 'integer', 'min:1'],
            'segment_index' => ['nullable', 'integer', 'min:0'],
            'segment_sequence' => ['nullable', 'integer', 'min:0'],
            'segment_start_ms' => ['nullable', 'integer', 'min:0'],
            'duration_ms' => ['nullable', 'integer', 'min:0'],
            'checksum' => ['nullable', 'string', 'size:64'],
            'mime_type' => ['nullable', 'string', 'max:100'],
        ]);

        try {
            $chunk = $this->recordingService->storeChunk($recording, $request->file('chunk'), $data);
        } catch (DuplicateChunkException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'error_code' => 'duplicate_chunk',
                'sequence' => $e->sequence,
                'checksum_matches' => $e->checksumMatches,
            ], 409);
        }

        return response()->json([
            'data' => [
                'sequence' => (int) $chunk->sequence,
                'segment_index' => (int) $chunk->segment_index,
                'file_size' => (int) $chunk->file_size,
                'checksum' => $chunk->checksum,
                'upload_status' => $chunk->upload_status,
                'uploaded_chunks' => (int) $recording->fresh()->uploaded_chunks,
            ],
        ], 201);
    }

    public function continueRecording(string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('update', $recording);

        $result = $this->recordingService->continueSession($recording);

        return response()->json([
            'data' => (new MeetingRecordingResource($result['recording']))->resolve(),
            'append' => $result['append'],
        ]);
    }

    public function finalize(Request $request, string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('finalize', $recording);

        $data = $request->validate([
            'start_sequence' => ['nullable', 'integer', 'min:1'],
            'total_chunks' => ['required', 'integer', 'min:1'],
            'duration_seconds' => ['nullable', 'integer', 'min:0', 'max:86400'],
            'mime_type' => ['nullable', 'string', 'max:100'],
        ]);

        try {
            $finalized = $this->recordingService->finalize($recording, $data);
        } catch (IncompleteRecordingException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'error_code' => 'incomplete_chunks',
                'missing_sequences' => $e->missingSequences,
            ], 422);
        }

        return response()->json([
            'data' => (new MeetingRecordingResource($finalized))->resolve(),
        ]);
    }

    public function retryTranscription(string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('retryTranscription', $recording);

        $updated = $this->recordingService->retryTranscription($recording);

        return response()->json([
            'data' => (new MeetingRecordingResource($updated))->resolve(),
        ], 202);
    }

    public function streamAudio(Request $request, string $uuid, int $segmentIndex = 0): StreamedResponse|Response
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('view', $recording);

        if (! is_array($recording->audio_segments) || count($recording->audio_segments) === 0) {
            abort(404, 'Finalized audio is not available for this recording.');
        }

        $segment = null;
        foreach ($recording->audio_segments as $item) {
            if ((int) ($item['index'] ?? 0) === $segmentIndex) {
                $segment = $item;
                break;
            }
        }

        if (! $segment || empty($segment['path'])) {
            abort(404, 'Audio segment not found.');
        }

        $diskName = $recording->audio_disk ?: (string) config('ai.transcription.storage_disk', 'meetings_private');
        $disk = Storage::disk($diskName);
        $path = (string) $segment['path'];

        if (! $disk->exists($path)) {
            abort(404, 'Audio file missing from private storage.');
        }

        $size = (int) $disk->size($path);
        $mime = (string) ($segment['mime_type'] ?? $recording->mime_type ?? 'audio/webm');

        $start = 0;
        $end = max(0, $size - 1);
        $status = 200;

        $rangeHeader = (string) $request->header('Range', '');
        if ($rangeHeader !== '' && preg_match('/bytes=(\d*)-(\d*)/i', $rangeHeader, $matches)) {
            if ($matches[1] === '' && $matches[2] !== '') {
                // Suffix byte range: bytes=-500
                $suffixLength = (int) $matches[2];
                $start = max(0, $size - $suffixLength);
                $end = max(0, $size - 1);
            } else {
                $start = $matches[1] !== '' ? (int) $matches[1] : 0;
                $end = $matches[2] !== '' ? (int) $matches[2] : max(0, $size - 1);
            }

            if ($size === 0 || $start >= $size || $end < $start) {
                return response('', 416, [
                    'Content-Range' => "bytes */{$size}",
                ]);
            }

            $end = min($end, $size - 1);
            $status = 206;
        }

        $length = $size === 0 ? 0 : ($end - $start + 1);

        $headers = [
            'Content-Type' => $mime,
            'Accept-Ranges' => 'bytes',
            'Content-Length' => (string) $length,
            'Cache-Control' => 'private, no-store',
        ];

        if ($status === 206) {
            $headers['Content-Range'] = "bytes {$start}-{$end}/{$size}";
        }

        return response()->stream(function () use ($disk, $path, $start, $length): void {
            if ($length <= 0) {
                return;
            }

            $stream = $disk->readStream($path);
            if (! is_resource($stream)) {
                return;
            }

            try {
                if ($start > 0) {
                    $meta = stream_get_meta_data($stream);
                    if (! empty($meta['seekable'])) {
                        fseek($stream, $start);
                    } else {
                        $remainingSkip = $start;
                        while ($remainingSkip > 0 && ! feof($stream)) {
                            $chunk = fread($stream, min(8192, $remainingSkip));
                            if ($chunk === false || $chunk === '') {
                                break;
                            }
                            $remainingSkip -= strlen($chunk);
                        }
                    }
                }

                $remaining = $length;
                while ($remaining > 0 && ! feof($stream)) {
                    $chunk = fread($stream, min(8192, $remaining));
                    if ($chunk === false || $chunk === '') {
                        break;
                    }
                    echo $chunk;
                    $remaining -= strlen($chunk);
                    if (ob_get_level() > 0) {
                        @ob_flush();
                    }
                    flush();
                }
            } finally {
                fclose($stream);
            }
        }, $status, $headers);
    }

    public function updateTranscript(Request $request, string $uuid, MeetingTranscript $transcript): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('editTranscript', $recording);

        $data = $request->validate([
            'text' => ['sometimes', 'string', 'max:50000'],
            'corrected_text' => ['sometimes', 'string', 'max:50000'],
            'speaker_label' => ['sometimes', 'nullable', 'string', 'max:64'],
            'review_status' => ['sometimes', Rule::in([
                MeetingTranscript::REVIEW_NOT_REVIEWED,
                MeetingTranscript::REVIEW_NEEDS_REVIEW,
                MeetingTranscript::REVIEW_REVIEWED,
            ])],
            'reset_to_original' => ['sometimes', 'boolean'],
        ]);

        if ($data === []) {
            return response()->json(['message' => 'No transcript update fields provided.'], 422);
        }

        $updated = $this->recordingService->updateTranscriptSegment($recording, $transcript, $data, $request->user());

        return response()->json([
            'data' => (new MeetingTranscriptResource($updated))->resolve(),
        ]);
    }

    public function aiCorrectTranscripts(Request $request, string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('editTranscript', $recording);

        $data = $request->validate([
            'transcript_ids' => ['sometimes', 'nullable', 'array'],
            'transcript_ids.*' => ['integer', 'min:1'],
        ]);

        try {
            $updated = $this->correctionService->correctSegments(
                $request->user(),
                $recording,
                $data['transcript_ids'] ?? null
            );
        } catch (AIProviderException $e) {
            return response()->json([
                'message' => $e->safeMessage,
                'error_code' => $e->errorCode,
            ], $e->httpStatus);
        }

        return response()->json([
            'data' => $updated
                ->map(static fn (MeetingTranscript $t): array => (new MeetingTranscriptResource($t))->resolve())
                ->values()
                ->all(),
        ]);
    }

    public function splitTranscript(Request $request, string $uuid, MeetingTranscript $transcript): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('editTranscript', $recording);

        $data = $request->validate([
            'split_time_ms' => ['required', 'integer', 'min:1'],
            'first_text' => ['required', 'string', 'max:50000'],
            'second_text' => ['required', 'string', 'max:50000'],
        ]);

        $segments = $this->recordingService->splitTranscriptSegment(
            $recording,
            $transcript,
            (int) $data['split_time_ms'],
            $data['first_text'],
            $data['second_text']
        );

        return response()->json([
            'data' => $segments
                ->map(static fn (MeetingTranscript $t): array => (new MeetingTranscriptResource($t))->resolve())
                ->values()
                ->all(),
        ]);
    }

    public function mergeTranscripts(Request $request, string $uuid): JsonResponse
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('editTranscript', $recording);

        $data = $request->validate([
            'transcript_ids' => ['required', 'array', 'min:2'],
            'transcript_ids.*' => ['integer', 'min:1'],
        ]);

        $segments = $this->recordingService->mergeTranscriptSegments($recording, $data['transcript_ids']);

        return response()->json([
            'data' => $segments
                ->map(static fn (MeetingTranscript $t): array => (new MeetingTranscriptResource($t))->resolve())
                ->values()
                ->all(),
        ]);
    }

    public function exportTxt(Request $request, string $uuid): Response
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('view', $recording);

        $layer = (string) $request->query('layer', 'corrected');
        $content = $this->recordingService->exportPlainText($recording, $layer);
        $slug = Str::slug($recording->title, '-') ?: 'meeting-transcript';
        $suffix = in_array($layer, ['original', 'both'], true) ? "-{$layer}" : '';
        $filename = "{$slug}{$suffix}-{$recording->uuid}.txt";

        return response($content, 200, [
            'Content-Type' => 'text/plain; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
        ]);
    }

    public function destroy(string $uuid): Response
    {
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();
        $this->authorize('delete', $recording);

        $this->recordingService->deleteRecording($recording);

        return response()->noContent();
    }
}
