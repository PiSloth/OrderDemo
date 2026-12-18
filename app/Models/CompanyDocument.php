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

    public const SOURCE_EDITOR = 'editor';
    public const SOURCE_FILE = 'file';

    protected static function booted(): void
    {
        static::creating(function (self $document): void {
            if (empty($document->uuid)) {
                $document->uuid = (string) Str::uuid();
            }
        });

        static::saving(function (self $document): void {
            if ($document->isDirty('body') || $document->content_text === null) {
                $text = strip_tags((string) $document->body);
                $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                $text = preg_replace('/\s+/u', ' ', $text) ?? '';
                $document->content_text = trim($text);
            }
        });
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
        'source_type',
        'status',
        'visibility',
        'ai_enabled',
        'live_edit_enabled',
        'onlyoffice_revision',
        'announced_at',
        'effective_date',
        'review_date',
        'created_by',
        'updated_by',
    ];

    protected $casts = [
        'announced_at' => 'date',
        'effective_date' => 'date',
        'review_date' => 'date',
        'ai_enabled' => 'boolean',
        'live_edit_enabled' => 'boolean',
        'onlyoffice_revision' => 'integer',
        'current_revision_id' => 'integer',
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

    public function permissions(): HasMany
    {
        return $this->hasMany(CompanyDocumentPermission::class, 'company_document_id');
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
