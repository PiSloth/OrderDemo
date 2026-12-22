<?php

namespace App\Http\Resources\AI;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class MeetingRecordingResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->uuid,
            'title' => $this->title,
            'status' => $this->status,
            'recording_started_at' => $this->recording_started_at?->toIso8601String(),
            'recording_ended_at' => $this->recording_ended_at?->toIso8601String(),
            'duration_seconds' => (int) $this->duration_seconds,
            'mime_type' => $this->mime_type,
            'file_size' => (int) $this->file_size,
            'expected_chunks' => $this->expected_chunks !== null ? (int) $this->expected_chunks : null,
            'uploaded_chunks' => (int) $this->uploaded_chunks,
            'transcription_provider' => $this->transcription_provider,
            'transcription_model' => $this->transcription_model,
            'transcription_status' => $this->transcription_status,
            'transcription_error' => $this->transcription_error,
            'transcribed_segments' => (int) $this->transcribed_segments,
            'total_segments' => (int) $this->total_segments,
            'completed_at' => $this->completed_at?->toIso8601String(),
            'transcripts_count' => $this->whenCounted('transcripts'),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
            'audio_playback_segments' => is_array($this->audio_segments) && count($this->audio_segments) > 0
                ? array_values(array_map(function (array $seg): array {
                    $index = (int) ($seg['index'] ?? 0);

                    return [
                        'index' => $index,
                        'start_ms' => (int) ($seg['start_ms'] ?? 0),
                        'duration_ms' => isset($seg['duration_ms']) ? (int) $seg['duration_ms'] : null,
                        'mime_type' => (string) ($seg['mime_type'] ?? $this->mime_type ?? 'audio/webm'),
                        'url' => "/api/v1/ai/meetings/{$this->uuid}/audio/{$index}",
                    ];
                }, $this->audio_segments))
                : [],
            'transcripts' => $this->whenLoaded('transcripts', function () {
                return $this->transcripts
                    ->map(static fn ($transcript): array => (new MeetingTranscriptResource($transcript))->resolve())
                    ->values()
                    ->all();
            }),
            'uploaded_sequences' => $this->whenLoaded('chunks', function () {
                return $this->chunks
                    ->pluck('sequence')
                    ->map(static fn ($seq): int => (int) $seq)
                    ->values()
                    ->all();
            }),
        ];
    }
}
