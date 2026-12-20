<?php

namespace App\Models\DocumentIntelligence;

use App\Models\Department;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Str;

class CompanyKnowledgeSheet extends Model
{
    use SoftDeletes;

    protected $table = 'company_knowledge_sheets';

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
        'title',
        'description',
        'folder_id',
        'department_id',
        'owner_id',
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
        'status',
        'columns_schema',
        'workbook_data',
        'onlyoffice_file_path',
        'onlyoffice_revision',
        'is_encrypted',
        'encryption_mode',
        'encryption_key_version',
        'encryption_metadata',
        'ai_enabled',
        'created_by',
        'updated_by',
    ];

    protected $hidden = [
        'share_link_passcode_hash',
    ];

    protected $casts = [
        'columns_schema' => 'array',
        'onlyoffice_revision' => 'integer',
        'is_encrypted' => 'boolean',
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
        'encryption_metadata' => 'array',
        'ai_enabled' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $sheet): void {
            if (empty($sheet->uuid)) {
                $sheet->uuid = (string) Str::uuid();
            }
            if (empty($sheet->share_token)) {
                $sheet->share_token = Str::random(40);
            }
        });

        static::saving(function (self $sheet): void {
            if (empty($sheet->general_access)) {
                $sheet->general_access = self::visibilityToGeneralAccess((string) ($sheet->visibility ?? self::VISIBILITY_DEPARTMENT));
            } elseif ($sheet->isDirty('general_access') && ! $sheet->isDirty('visibility')) {
                $sheet->visibility = self::generalAccessToVisibility((string) $sheet->general_access);
            } elseif ($sheet->isDirty('visibility') && ! $sheet->isDirty('general_access')) {
                $sheet->general_access = self::visibilityToGeneralAccess((string) $sheet->visibility);
            }
            if (empty($sheet->general_access_role)) {
                $sheet->general_access_role = (! $sheet->exists && $sheet->general_access === self::GENERAL_ACCESS_DEPARTMENT)
                    ? self::ROLE_EDITOR
                    : self::ROLE_VIEWER;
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

    public function folder(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentFolder::class, 'folder_id');
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    public function rows(): HasMany
    {
        return $this->hasMany(CompanyKnowledgeSheetRow::class, 'sheet_id')->orderBy('row_order')->orderBy('id');
    }

    public function permissions(): HasMany
    {
        return $this->hasMany(CompanyKnowledgeSheetPermission::class, 'sheet_id');
    }

    public function activities(): HasMany
    {
        return $this->hasMany(CompanyKnowledgeSheetActivity::class, 'sheet_id')->latest('id');
    }

    public function accessRemovals(): HasMany
    {
        return $this->hasMany(CompanyDriveAccessRemoval::class, 'item_id')
            ->where('item_type', 'sheet');
    }

    public function comments(): HasMany
    {
        return $this->hasMany(CompanyDriveComment::class, 'item_id')
            ->where('item_type', 'sheet');
    }
}
