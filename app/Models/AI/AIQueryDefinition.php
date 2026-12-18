<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIQueryDefinition extends Model
{
    protected $table = 'ai_query_definitions';

    public const TYPE_BUILDER = 'builder';
    public const TYPE_EXECUTOR = 'executor';

    public const APPROVAL_DRAFT = 'draft';
    public const APPROVAL_APPROVED = 'approved';
    public const APPROVAL_REJECTED = 'rejected';
    public const APPROVAL_ARCHIVED = 'archived';

    protected $fillable = [
        'key',
        'title',
        'description',
        'query_type',
        'domain',
        'query_config',
        'parameter_schema',
        'permission_key',
        'scope_mode',
        'cache_ttl_seconds',
        'max_rows',
        'timeout_seconds',
        'version',
        'approval_status',
        'approved_by',
        'approved_at',
        'created_by',
    ];

    protected $casts = [
        'query_config' => 'array',
        'parameter_schema' => 'array',
        'cache_ttl_seconds' => 'integer',
        'max_rows' => 'integer',
        'timeout_seconds' => 'integer',
        'version' => 'integer',
        'approved_at' => 'datetime',
    ];

    public function scopeApproved(Builder $query): Builder
    {
        return $query->where('approval_status', self::APPROVAL_APPROVED);
    }

    public function isApproved(): bool
    {
        return $this->approval_status === self::APPROVAL_APPROVED;
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    /**
     * @return array<string, mixed>
     */
    public function toToolArray(): array
    {
        return [
            'key' => $this->key,
            'title' => $this->title,
            'description' => $this->description,
            'query_type' => $this->query_type,
            'domain' => $this->domain,
            'parameter_schema' => $this->parameter_schema ?? [],
            'permission_key' => $this->permission_key,
            'scope_mode' => $this->scope_mode,
            'cache_ttl_seconds' => (int) $this->cache_ttl_seconds,
            'max_rows' => (int) $this->max_rows,
            'version' => (int) $this->version,
            'approval_status' => $this->approval_status,
        ];
    }
}
