<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIMetricDefinition extends Model
{
    protected $table = 'ai_metric_definitions';

    public const STATUS_DRAFT = 'draft';
    public const STATUS_ACTIVE = 'active';
    public const STATUS_DEPRECATED = 'deprecated';

    protected $fillable = [
        'key',
        'name',
        'domain',
        'business_definition',
        'formula_description',
        'allowed_dimensions',
        'allowed_filters',
        'permission_key',
        'version',
        'status',
        'created_by',
        'approved_by',
    ];

    protected $casts = [
        'allowed_dimensions' => 'array',
        'allowed_filters' => 'array',
        'version' => 'integer',
    ];

    public function scopeActive(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_ACTIVE);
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
            'name' => $this->name,
            'domain' => $this->domain,
            'business_definition' => $this->business_definition,
            'formula_description' => $this->formula_description,
            'allowed_dimensions' => $this->allowed_dimensions ?? [],
            'allowed_filters' => $this->allowed_filters ?? [],
            'permission_key' => $this->permission_key,
            'version' => (int) $this->version,
            'status' => $this->status,
        ];
    }
}
