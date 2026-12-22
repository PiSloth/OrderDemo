<?php

namespace App\Http\Controllers\AI;

use App\Http\Controllers\Controller;
use App\Http\Resources\AI\MeetingRecordingResource;
use App\Models\AI\MeetingRecording;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class MeetingRecorderPageController extends Controller
{
    public function index(Request $request): Response
    {
        $props = $this->sharedWorkspaceProps($request);

        return Inertia::render('AI/Meetings/Index', [
            ...$props,
            'filters' => [
                'search' => trim((string) $request->query('search', '')),
            ],
        ]);
    }

    public function record(Request $request): Response
    {
        return Inertia::render('AI/Meetings/Record', [
            ...$this->sharedWorkspaceProps($request),
            'recoverUuid' => $request->query('recover'),
        ]);
    }

    public function show(Request $request, string $uuid): Response
    {
        $recording = MeetingRecording::query()
            ->where('uuid', $uuid)
            ->with('transcripts')
            ->withCount('transcripts')
            ->firstOrFail();

        $this->authorize('view', $recording);

        return Inertia::render('AI/Meetings/Show', [
            ...$this->sharedWorkspaceProps($request),
            'recording' => (new MeetingRecordingResource($recording))->resolve(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    protected function sharedWorkspaceProps(Request $request): array
    {
        $query = MeetingRecording::query()
            ->where('created_by', $request->user()->id)
            ->withCount('transcripts')
            ->latest();

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            $query->where('title', 'like', "%{$search}%");
        }

        $recordings = $query->paginate(30)->withQueryString();

        return [
            'recordings' => MeetingRecordingResource::collection($recordings)->response()->getData(true),
            'recorderConfig' => [
                'chunkTimesliceMs' => (int) config('ai.transcription.chunk_timeslice_ms', 15000),
                'segmentDurationSeconds' => (int) config('ai.transcription.segment_duration_seconds', 600),
                'maxRecordingSeconds' => (int) config('ai.transcription.max_recording_seconds', 14400),
                'maxChunkBytes' => (int) config('ai.transcription.max_chunk_bytes', 20 * 1024 * 1024),
                'transcriptionEnabled' => (bool) config('ai.transcription.enabled', true),
                'transcriptionModel' => (string) config('ai.transcription.model', 'gemini-3.5-flash-lite'),
            ],
            'transcriptionEnabled' => (bool) config('ai.transcription.enabled', true),
            'transcriptionModel' => (string) config('ai.transcription.model', 'gemini-3.5-flash-lite'),
        ];
    }
}
