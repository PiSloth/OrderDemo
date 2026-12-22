<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIUsageLog extends Model
{
    protected $table = 'ai_usage_logs';

    public const UPDATED_AT = null;

    public const STATUS_SUCCEEDED = 'succeeded';
    public const STATUS_FAILED = 'failed';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_RATE_LIMITED = 'rate_limited';

    protected $fillable = [
        'user_id',
        'conversation_id',
        'message_id',
        'content_creator_generation_id',
        'meeting_recording_id',
        'request_id',
        'provider',
        'model',
        'input_tokens',
        'output_tokens',
        'cached_tokens',
        'estimated_cost',
        'currency',
        'request_status',
        'error_code',
        'latency_ms',
        'created_at',
    ];

    protected $casts = [
        'input_tokens' => 'integer',
        'output_tokens' => 'integer',
        'cached_tokens' => 'integer',
        'estimated_cost' => 'float',
        'latency_ms' => 'integer',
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

    public function message(): BelongsTo
    {
        return $this->belongsTo(AIMessage::class, 'message_id');
    }
}
