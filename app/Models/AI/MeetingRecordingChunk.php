<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MeetingRecordingChunk extends Model
{
    protected $table = 'meeting_recording_chunks';

    public const STATUS_UPLOADED = 'uploaded';
    public const STATUS_MERGED = 'merged';
    public const STATUS_CLEANED = 'cleaned';

    protected $fillable = [
        'recording_id',
        'sequence',
        'segment_index',
        'segment_sequence',
        'segment_start_ms',
        'duration_ms',
        'storage_path',
        'file_size',
        'checksum',
        'upload_status',
    ];

    protected $casts = [
        'recording_id' => 'integer',
        'sequence' => 'integer',
        'segment_index' => 'integer',
        'segment_sequence' => 'integer',
        'segment_start_ms' => 'integer',
        'duration_ms' => 'integer',
        'file_size' => 'integer',
    ];

    public function recording(): BelongsTo
    {
        return $this->belongsTo(MeetingRecording::class, 'recording_id');
    }
}
