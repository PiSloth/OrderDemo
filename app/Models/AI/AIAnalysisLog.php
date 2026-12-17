<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIAnalysisLog extends Model
{
    protected $table = 'ai_analysis_logs';

    public const UPDATED_AT = null;

    public const STATUS_SUCCEEDED = 'succeeded';
    public const STATUS_DENIED = 'denied';
    public const STATUS_INVALID = 'invalid';
    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'user_id',
        'conversation_id',
        'dataset_id',
        'analysis_id',
        'parameters',
        'scope_applied',
        'row_count',
        'status',
        'error_code',
        'duration_ms',
        'created_at',
    ];

    protected $casts = [
        'parameters' => 'array',
        'scope_applied' => 'array',
        'row_count' => 'integer',
        'duration_ms' => 'integer',
        'created_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(AIConversation::class, 'conversation_id');
    }
}
