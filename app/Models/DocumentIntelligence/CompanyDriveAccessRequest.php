<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDriveAccessRequest extends Model
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_DENIED = 'denied';

    protected $table = 'company_drive_access_requests';

    protected $fillable = [
        'item_type',
        'item_id',
        'item_uuid',
        'item_title',
        'owner_id',
        'requester_id',
        'requested_role',
        'message',
        'status',
        'granted_role',
        'grant_expires_at',
        'reviewed_by',
        'reviewed_at',
        'review_note',
    ];

    protected $casts = [
        'item_id' => 'integer',
        'owner_id' => 'integer',
        'requester_id' => 'integer',
        'reviewed_by' => 'integer',
        'grant_expires_at' => 'datetime',
        'reviewed_at' => 'datetime',
    ];

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requester_id');
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }
}
