<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDriveAccessRemoval extends Model
{
    protected $table = 'company_drive_access_removals';

    public const GRANTEE_USER = 'user';
    public const GRANTEE_DEPARTMENT = 'department';
    public const GRANTEE_ROLE = 'role';
    public const GRANTEE_GENERAL_ACCESS = 'general_access';

    protected $fillable = [
        'item_type',
        'item_id',
        'grantee_type',
        'grantee_id',
        'removed_by',
    ];

    protected $casts = [
        'item_id' => 'integer',
        'grantee_id' => 'integer',
    ];

    public function removedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'removed_by');
    }
}
