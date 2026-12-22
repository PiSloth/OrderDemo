<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class MeetingRecording extends Model
{
    protected $table = 'meeting_recordings';

    public const STATUS_RECORDING = 'recording';
    public const STATUS_PAUSED = 'paused';
    public const STATUS_INTERRUPTED = 'interrupted';
    public const STATUS_FINALIZING = 'finalizing';
    public const STATUS_FINALIZED = 'finalized';
    public const STATUS_FAILED = 'failed';

    public const TRANSCRIPTION_PENDING = 'pending';
    public const TRANSCRIPTION_QUEUED = 'queued';
    public const TRANSCRIPTION_PROCESSING = 'processing';
    public const TRANSCRIPTION_COMPLETED = 'completed';
    public const TRANSCRIPTION_FAILED = 'failed';

    protected $fillable = [
        'uuid',
        'title',
        'created_by',
        'status',
        'recording_started_at',
        'recording_ended_at',
        'duration_seconds',
        'audio_disk',
        'audio_path',
        'audio_segments',
        'mime_type',
        'file_size',
        'expected_chunks',
        'uploaded_chunks',
        'transcription_provider',
        'transcription_model',
        'transcription_status',
        'transcription_error',
        'transcribed_segments',
        'total_segments',
        'completed_at',
    ];

    protected $casts = [
        'created_by' => 'integer',
        'recording_started_at' => 'datetime',
        'recording_ended_at' => 'datetime',
        'completed_at' => 'datetime',
        'duration_seconds' => 'integer',
        'audio_segments' => 'array',
        'file_size' => 'integer',
        'expected_chunks' => 'integer',
        'uploaded_chunks' => 'integer',
        'transcribed_segments' => 'integer',
        'total_segments' => 'integer',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $recording): void {
            if (empty($recording->uuid)) {
                $recording->uuid = (string) Str::uuid();
            }
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function chunks(): HasMany
    {
        return $this->hasMany(MeetingRecordingChunk::class, 'recording_id')->orderBy('sequence');
    }

    public function transcripts(): HasMany
    {
        return $this->hasMany(MeetingTranscript::class, 'recording_id')->orderBy('sequence');
    }

    public function usageLogs(): HasMany
    {
        return $this->hasMany(AIUsageLog::class, 'meeting_recording_id');
    }
}
