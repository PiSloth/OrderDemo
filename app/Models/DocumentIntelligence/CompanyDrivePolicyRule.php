<?php

namespace App\Models\DocumentIntelligence;

use App\Models\Department;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDrivePolicyRule extends Model
{
    public const SCOPE_ORGANIZATION = 'organization';
    public const SCOPE_DEPARTMENT = 'department';

    protected $table = 'company_drive_policy_rules';

    protected $fillable = [
        'scope_type',
        'department_id',
        'block_anyone_with_link',
        'max_public_link_days',
        'require_passcode_for_public_link',
        'disable_viewer_download',
        'disable_viewer_export',
        'disable_viewer_print',
        'disable_viewer_copy',
        'enforce_watermark',
        'block_ai_indexing',
        'updated_by',
    ];

    protected $casts = [
        'department_id' => 'integer',
        'block_anyone_with_link' => 'boolean',
        'max_public_link_days' => 'integer',
        'require_passcode_for_public_link' => 'boolean',
        'disable_viewer_download' => 'boolean',
        'disable_viewer_export' => 'boolean',
        'disable_viewer_print' => 'boolean',
        'disable_viewer_copy' => 'boolean',
        'enforce_watermark' => 'boolean',
        'block_ai_indexing' => 'boolean',
        'updated_by' => 'integer',
    ];

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class, 'department_id');
    }

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
