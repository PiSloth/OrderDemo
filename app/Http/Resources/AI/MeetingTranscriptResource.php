<?php

namespace App\Http\Resources\AI;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class MeetingTranscriptResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $original = $this->original_text !== null ? (string) $this->original_text : (string) $this->text;
        $corrected = $this->corrected_text !== null ? (string) $this->corrected_text : null;

        return [
            'id' => $this->id,
            'sequence' => (int) $this->sequence,
            'segment_index' => (int) $this->segment_index,
            'start_time_ms' => (int) $this->start_time_ms,
            'end_time_ms' => (int) $this->end_time_ms,
            'original_text' => $original,
            'corrected_text' => $corrected,
            'text' => $corrected ?? $original,
            'language' => $this->language,
            'speaker_label' => $this->speaker_label,
            'confidence' => $this->confidence !== null ? (float) $this->confidence : null,
            'is_edited' => (bool) $this->is_edited,
            'review_status' => (string) ($this->review_status ?: 'not_reviewed'),
            'uncertain_terms' => is_array($this->uncertain_terms) ? array_values($this->uncertain_terms) : [],
            'ai_corrected_at' => $this->ai_corrected_at?->toIso8601String(),
            'reviewed_at' => $this->reviewed_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
