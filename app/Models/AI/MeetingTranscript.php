<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MeetingTranscript extends Model
{
    protected $table = 'meeting_transcripts';

    public const REVIEW_NOT_REVIEWED = 'not_reviewed';
    public const REVIEW_NEEDS_REVIEW = 'needs_review';
    public const REVIEW_REVIEWED = 'reviewed';

    protected $fillable = [
        'recording_id',
        'sequence',
        'segment_index',
        'start_time_ms',
        'end_time_ms',
        'text',
        'original_text',
        'corrected_text',
        'language',
        'speaker_label',
        'confidence',
        'is_edited',
        'review_status',
        'uncertain_terms',
        'ai_corrected_at',
        'reviewed_at',
        'reviewed_by',
    ];

    protected $casts = [
        'recording_id' => 'integer',
        'sequence' => 'integer',
        'segment_index' => 'integer',
        'start_time_ms' => 'integer',
        'end_time_ms' => 'integer',
        'confidence' => 'float',
        'is_edited' => 'boolean',
        'uncertain_terms' => 'array',
        'ai_corrected_at' => 'datetime',
        'reviewed_at' => 'datetime',
        'reviewed_by' => 'integer',
    ];

    public function recording(): BelongsTo
    {
        return $this->belongsTo(MeetingRecording::class, 'recording_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }
}
