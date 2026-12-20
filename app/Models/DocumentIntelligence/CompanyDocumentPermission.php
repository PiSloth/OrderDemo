<?php

namespace App\Models\DocumentIntelligence;

use App\Models\CompanyDocument;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDocumentPermission extends Model
{
    protected $table = 'company_document_permissions';

    public const GRANTEE_USER = 'user';
    public const GRANTEE_DEPARTMENT = 'department';
    public const GRANTEE_ROLE = 'role';

    protected $fillable = [
        'company_document_id',
        'grantee_type',
        'grantee_id',
        'role',
        'action_permissions',
        'expires_at',
        'can_view',
        'can_download',
        'can_summarize',
        'can_manage',
        'granted_by',
    ];

    protected $casts = [
        'grantee_id' => 'integer',
        'action_permissions' => 'array',
        'expires_at' => 'datetime',
        'can_view' => 'boolean',
        'can_download' => 'boolean',
        'can_summarize' => 'boolean',
        'can_manage' => 'boolean',
    ];

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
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
