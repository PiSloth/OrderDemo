<?php

namespace App\Models\DocumentIntelligence;

use Illuminate\Database\Eloquent\Model;

class AIEmbeddingRateLimit extends Model
{
    protected $table = 'ai_embedding_rate_limits';

    protected $fillable = [
        'scope_key',
        'provider',
        'model',
        'window_started_at',
        'window_consumed',
        'target_rpm',
        'in_flight_token',
        'in_flight_expires_at',
        'cooldown_until',
        'is_paused',
        'pause_reason',
        'paused_until',
        'last_error',
    ];

    protected $casts = [
        'window_started_at' => 'datetime',
        'window_consumed' => 'integer',
        'target_rpm' => 'integer',
        'in_flight_expires_at' => 'datetime',
        'cooldown_until' => 'datetime',
        'is_paused' => 'boolean',
        'paused_until' => 'datetime',
        'last_error' => 'array',
    ];
}
