<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDriveAuditLog extends Model
{
    public $timestamps = false;

    protected $table = 'company_drive_audit_logs';

    protected $fillable = [
        'item_type',
        'item_id',
        'item_uuid',
        'item_title',
        'actor_id',
        'actor_name',
        'actor_email',
        'event',
        'status',
        'ip_address',
        'user_agent',
        'metadata',
        'created_at',
    ];

    protected $casts = [
        'item_id' => 'integer',
        'actor_id' => 'integer',
        'metadata' => 'array',
        'created_at' => 'datetime',
    ];

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
