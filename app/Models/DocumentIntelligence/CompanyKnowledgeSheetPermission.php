<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyKnowledgeSheetPermission extends Model
{
    protected $table = 'company_knowledge_sheet_permissions';

    protected $fillable = [
        'sheet_id',
        'grantee_type',
        'grantee_id',
        'role',
        'action_permissions',
        'expires_at',
        'can_view',
        'can_edit',
        'can_download',
        'can_manage',
        'granted_by',
    ];

    protected $casts = [
        'grantee_id' => 'integer',
        'action_permissions' => 'array',
        'expires_at' => 'datetime',
        'can_view' => 'boolean',
        'can_edit' => 'boolean',
        'can_download' => 'boolean',
        'can_manage' => 'boolean',
    ];

    public function sheet(): BelongsTo
    {
        return $this->belongsTo(CompanyKnowledgeSheet::class, 'sheet_id');
    }

    public function granter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by');
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by');
    }
}
