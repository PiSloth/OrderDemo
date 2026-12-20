<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyWordDocumentPermission extends Model
{
    protected $table = 'company_word_document_permissions';

    protected $fillable = [
        'word_document_id',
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
        'action_permissions' => 'array',
        'expires_at' => 'datetime',
        'can_view' => 'boolean',
        'can_edit' => 'boolean',
        'can_download' => 'boolean',
        'can_manage' => 'boolean',
    ];

    public function wordDocument(): BelongsTo
    {
        return $this->belongsTo(CompanyWordDocument::class, 'word_document_id');
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by');
    }
}
