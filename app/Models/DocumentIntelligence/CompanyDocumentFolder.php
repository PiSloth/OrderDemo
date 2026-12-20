<?php

namespace App\Models\DocumentIntelligence;

use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Str;

class CompanyDocumentFolder extends Model
{
    use SoftDeletes;

    protected $table = 'company_document_folders';

    public const VISIBILITY_COMPANY = 'company';
    public const VISIBILITY_DEPARTMENT = 'department';
    public const VISIBILITY_RESTRICTED = 'restricted';

    public const GENERAL_ACCESS_RESTRICTED = 'restricted';
    public const GENERAL_ACCESS_DEPARTMENT = 'department';
    public const GENERAL_ACCESS_ORGANIZATION = 'organization';
    public const GENERAL_ACCESS_ANYONE_WITH_LINK = 'anyone_with_link';

    public const ROLE_VIEWER = 'viewer';
    public const ROLE_COMMENTER = 'commenter';
    public const ROLE_EDITOR = 'editor';

    protected $fillable = [
        'uuid',
        'parent_id',
        'department_id',
        'name',
        'description',
        'visibility',
        'general_access',
        'general_access_role',
        'limited_access',
        'security_controls',
        'editors_can_share',
        'share_link_expires_at',
        'share_link_passcode_hash',
        'share_link_max_views',
        'share_link_views_count',
        'share_link_max_downloads',
        'share_link_downloads_count',
        'allowed_branch_ids',
        'allowed_ip_cidrs',
        'sensitivity_label',
        'watermark_enabled',
        'require_reauth',
        'is_locked',
        'locked_by',
        'locked_at',
        'lock_reason',
        'share_token',
        'created_by',
    ];

    protected $hidden = [
        'share_link_passcode_hash',
    ];

    protected $casts = [
        'limited_access' => 'boolean',
        'security_controls' => 'array',
        'editors_can_share' => 'boolean',
        'share_link_expires_at' => 'datetime',
        'share_link_max_views' => 'integer',
        'share_link_views_count' => 'integer',
        'share_link_max_downloads' => 'integer',
        'share_link_downloads_count' => 'integer',
        'allowed_branch_ids' => 'array',
        'allowed_ip_cidrs' => 'array',
        'watermark_enabled' => 'boolean',
        'require_reauth' => 'boolean',
        'is_locked' => 'boolean',
        'locked_by' => 'integer',
        'locked_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $folder): void {
            if (empty($folder->uuid)) {
                $folder->uuid = (string) Str::uuid();
            }
            if (empty($folder->share_token)) {
                $folder->share_token = Str::random(40);
            }
            if (empty($folder->general_access)) {
                $folder->general_access = self::visibilityToGeneralAccess((string) ($folder->visibility ?? self::VISIBILITY_DEPARTMENT));
            }
            if (empty($folder->general_access_role)) {
                $folder->general_access_role = self::ROLE_VIEWER;
            }
        });

        static::saving(function (self $folder): void {
            if ($folder->isDirty('general_access') && ! $folder->isDirty('visibility')) {
                $folder->visibility = self::generalAccessToVisibility((string) $folder->general_access);
            } elseif ($folder->isDirty('visibility') && ! $folder->isDirty('general_access')) {
                $folder->general_access = self::visibilityToGeneralAccess((string) $folder->visibility);
            }
            if (empty($folder->general_access_role)) {
                $folder->general_access_role = self::ROLE_VIEWER;
            }
        });
    }

    public static function visibilityToGeneralAccess(string $visibility): string
    {
        return match ($visibility) {
            self::VISIBILITY_COMPANY => self::GENERAL_ACCESS_ORGANIZATION,
            self::VISIBILITY_DEPARTMENT => self::GENERAL_ACCESS_DEPARTMENT,
            default => self::GENERAL_ACCESS_RESTRICTED,
        };
    }

    public static function generalAccessToVisibility(string $generalAccess): string
    {
        return match ($generalAccess) {
            self::GENERAL_ACCESS_ORGANIZATION => self::VISIBILITY_COMPANY,
            self::GENERAL_ACCESS_DEPARTMENT => self::VISIBILITY_DEPARTMENT,
            default => self::VISIBILITY_RESTRICTED,
        };
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id')->orderBy('name');
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function documents(): HasMany
    {
        return $this->hasMany(CompanyDocument::class, 'folder_id');
    }

    public function permissions(): HasMany
    {
        return $this->hasMany(CompanyDocumentFolderPermission::class, 'folder_id');
    }

    public function accessRemovals(): HasMany
    {
        return $this->hasMany(CompanyDriveAccessRemoval::class, 'item_id')
            ->where('item_type', 'folder');
    }

    public function comments(): HasMany
    {
        return $this->hasMany(CompanyDriveComment::class, 'item_id')
            ->where('item_type', 'folder');
    }
}
