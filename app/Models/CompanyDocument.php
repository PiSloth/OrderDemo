<?php

namespace App\Models;

use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Str;
use Laravel\Scout\Searchable;

class CompanyDocument extends Model
{
    use HasFactory;
    use SoftDeletes;
    use Searchable;

    public const STATUS_DRAFT = 'draft';
    public const STATUS_REVIEW = 'review';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_ARCHIVED = 'archived';
    public const STATUS_SUPERSEDED = 'superseded';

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

    public const SOURCE_EDITOR = 'editor';
    public const SOURCE_FILE = 'file';

    protected static function booted(): void
    {
        static::creating(function (self $document): void {
            if (empty($document->uuid)) {
                $document->uuid = (string) Str::uuid();
            }
            if (empty($document->share_token)) {
                $document->share_token = Str::random(40);
            }
            if (empty($document->general_access)) {
                $document->general_access = self::visibilityToGeneralAccess((string) ($document->visibility ?? self::VISIBILITY_RESTRICTED));
            }
            if (empty($document->general_access_role)) {
                $document->general_access_role = self::ROLE_VIEWER;
            }
        });

        static::saving(function (self $document): void {
            if ($document->isDirty('general_access') && ! $document->isDirty('visibility')) {
                $document->visibility = self::generalAccessToVisibility((string) $document->general_access);
            } elseif ($document->isDirty('visibility') && ! $document->isDirty('general_access')) {
                $document->general_access = self::visibilityToGeneralAccess((string) $document->visibility);
            }
            if (empty($document->general_access_role)) {
                $document->general_access_role = self::ROLE_VIEWER;
            }
            if ($document->isDirty('body') || $document->content_text === null) {
                $text = strip_tags((string) $document->body);
                $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                $text = preg_replace('/\s+/u', ' ', $text) ?? '';
                $document->content_text = trim($text);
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

    protected $fillable = [
        'uuid',
        'title',
        'description',
        'body',
        'content_text',
        'company_document_type_id',
        'folder_id',
        'department_id',
        'owner_id',
        'current_revision_id',
        'active_indexed_revision_id',
        'source_type',
        'status',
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
        'ai_enabled',
        'ai_document_type',
        'ai_subject',
        'ai_primary_language',
        'ai_classification_verified',
        'live_edit_enabled',
        'onlyoffice_revision',
        'announced_at',
        'effective_date',
        'review_date',
        'created_by',
        'updated_by',
    ];

    protected $hidden = [
        'share_link_passcode_hash',
    ];

    protected $casts = [
        'announced_at' => 'date',
        'effective_date' => 'date',
        'review_date' => 'date',
        'ai_enabled' => 'boolean',
        'ai_classification_verified' => 'boolean',
        'live_edit_enabled' => 'boolean',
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
        'onlyoffice_revision' => 'integer',
        'current_revision_id' => 'integer',
        'active_indexed_revision_id' => 'integer',
    ];

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function type(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentType::class, 'company_document_type_id');
    }

    public function folder(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentFolder::class, 'folder_id');
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function lastEditor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    public function revisions(): HasMany
    {
        return $this->hasMany(CompanyDocumentRevision::class)->orderByDesc('version');
    }

    public function currentRevision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'current_revision_id');
    }

    public function activeIndexedRevision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'active_indexed_revision_id');
    }

    public function permissions(): HasMany
    {
        return $this->hasMany(CompanyDocumentPermission::class, 'company_document_id');
    }

    public function accessRemovals(): HasMany
    {
        return $this->hasMany(\App\Models\DocumentIntelligence\CompanyDriveAccessRemoval::class, 'item_id')
            ->where('item_type', 'document');
    }

    public function comments(): HasMany
    {
        return $this->hasMany(\App\Models\DocumentIntelligence\CompanyDriveComment::class, 'item_id')
            ->where('item_type', 'document');
    }

    public function chunks(): HasMany
    {
        return $this->hasMany(CompanyDocumentChunk::class, 'company_document_id');
    }

    public function trainings(): BelongsToMany
    {
        return $this->belongsToMany(\App\Models\Training\Training::class, 'training_company_documents');
    }

    public function questions(): HasMany
    {
        return $this->hasMany(\App\Models\Training\TestQuestion::class, 'company_document_id')->orderBy('sort_order');
    }

    public function scopeVisibleTo(Builder $query, ?User $user): Builder
    {
        if (! $user) {
            return $query->whereRaw('1 = 0');
        }

        return app(\App\DocumentIntelligence\Documents\DocumentPermissionService::class)
            ->scopeViewable($query, $user, false);
    }

    public function toSearchableArray(): array
    {
        return [
            'id' => $this->id,
            'title' => $this->title,
            'content_text' => $this->content_text,
            'department_id' => $this->department_id,
            'department' => $this->department?->name,
            'category_id' => $this->company_document_type_id,
            'category' => $this->type?->name,
            'creator_id' => $this->created_by,
            'creator' => $this->author?->name,
            'is_announcement' => $this->announced_at !== null,
            'published_at' => optional($this->announced_at ?? $this->created_at)?->toDateString(),
            'updated_at' => optional($this->updated_at)?->toAtomString(),
        ];
    }

    public function searchableAs(): string
    {
        return 'company_documents';
    }
}
