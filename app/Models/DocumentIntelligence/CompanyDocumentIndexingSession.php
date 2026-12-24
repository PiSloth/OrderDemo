<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class CompanyDocumentIndexingSession extends Model
{
    protected $table = 'company_document_indexing_sessions';

    public const STATUS_RUNNING = 'running';
    public const STATUS_PAUSED = 'paused';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_COMPLETED_WITH_ERRORS = 'completed_with_errors';
    public const STATUS_CANCELLED = 'cancelled';

    protected $fillable = [
        'uuid',
        'created_by',
        'status',
        'provider',
        'model',
        'document_ids',
        'total_documents',
        'estimated_chunks',
        'started_at',
        'paused_at',
        'completed_at',
        'notes',
    ];

    protected $casts = [
        'document_ids' => 'array',
        'total_documents' => 'integer',
        'estimated_chunks' => 'integer',
        'started_at' => 'datetime',
        'paused_at' => 'datetime',
        'completed_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $session): void {
            if (empty($session->uuid)) {
                $session->uuid = (string) Str::uuid();
            }
        });
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
