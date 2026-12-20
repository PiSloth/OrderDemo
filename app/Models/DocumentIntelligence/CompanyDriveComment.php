<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDriveComment extends Model
{
    protected $table = 'company_drive_comments';

    protected $fillable = [
        'item_type',
        'item_id',
        'user_id',
        'body',
        'resolved_at',
        'resolved_by',
    ];

    protected $casts = [
        'item_id' => 'integer',
        'resolved_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function resolver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'resolved_by');
    }
}
