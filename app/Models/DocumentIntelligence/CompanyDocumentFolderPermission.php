<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDocumentFolderPermission extends Model
{
    protected $table = 'company_document_folder_permissions';

    public const GRANTEE_USER = 'user';
    public const GRANTEE_DEPARTMENT = 'department';
    public const GRANTEE_ROLE = 'role';

    public const ROLE_VIEWER = 'viewer';
    public const ROLE_COMMENTER = 'commenter';
    public const ROLE_EDITOR = 'editor';

    protected $fillable = [
        'folder_id',
        'grantee_type',
        'grantee_id',
        'role',
        'action_permissions',
        'expires_at',
        'can_download',
        'granted_by',
    ];

    protected $casts = [
        'grantee_id' => 'integer',
        'action_permissions' => 'array',
        'expires_at' => 'datetime',
        'can_download' => 'boolean',
    ];

    public function folder(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentFolder::class, 'folder_id');
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by');
    }
}
