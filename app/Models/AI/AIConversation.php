<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class AIConversation extends Model
{
    protected $table = 'ai_conversations';

    protected $fillable = [
        'uuid',
        'user_id',
        'title',
        'provider',
        'model',
        'status',
        'context_summary',
        'summarized_until_message_id',
        'last_message_at',
    ];

    protected $casts = [
        'last_message_at' => 'datetime',
        'summarized_until_message_id' => 'integer',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $conversation): void {
            if (empty($conversation->uuid)) {
                $conversation->uuid = (string) Str::uuid();
            }
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function messages(): HasMany
    {
        return $this->hasMany(AIMessage::class, 'conversation_id')->orderBy('id');
    }

    public function usageLogs(): HasMany
    {
        return $this->hasMany(AIUsageLog::class, 'conversation_id');
    }
}
