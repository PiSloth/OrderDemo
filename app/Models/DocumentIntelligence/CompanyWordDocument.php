<?php

namespace App\Models\DocumentIntelligence;

use App\Models\Department;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Str;

class CompanyWordDocument extends Model
{
    use SoftDeletes;

    public const VISIBILITY_COMPANY = 'company';

    public const VISIBILITY_DEPARTMENT = 'department';

    public const VISIBILITY_RESTRICTED = 'restricted';

    protected $table = 'company_word_documents';

    protected $fillable = [
        'uuid',
        'title',
        'description',
        'folder_id',
        'department_id',
        'owner_id',
        'visibility',
        'status',
        'content_html',
        'content_text',
        'onlyoffice_file_path',
        'onlyoffice_revision',
        'word_count',
        'is_encrypted',
        'encryption_mode',
        'encryption_key_version',
        'encryption_metadata',
        'ai_enabled',
        'created_by',
        'updated_by',
    ];

    protected $casts = [
        'word_count' => 'integer',
        'onlyoffice_revision' => 'integer',
        'is_encrypted' => 'boolean',
        'encryption_metadata' => 'array',
        'ai_enabled' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::creating(function (CompanyWordDocument $doc): void {
            if (empty($doc->uuid)) {
                $doc->uuid = (string) Str::uuid();
            }
        });
    }

    public function folder(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentFolder::class, 'folder_id');
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class, 'department_id');
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    public function permissions(): HasMany
    {
        return $this->hasMany(CompanyWordDocumentPermission::class, 'word_document_id');
    }

    public function activities(): HasMany
    {
        return $this->hasMany(CompanyWordDocumentActivity::class, 'word_document_id')->orderByDesc('created_at')->orderByDesc('id');
    }

    public function questions(): HasMany
    {
        return $this->hasMany(\App\Models\Training\TestQuestion::class, 'word_document_id')->orderBy('sort_order');
    }
}
