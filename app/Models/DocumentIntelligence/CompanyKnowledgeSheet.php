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

    protected $fillable = [
        'uuid',
        'title',
        'description',
        'folder_id',
        'department_id',
        'owner_id',
        'visibility',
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

    protected $casts = [
        'columns_schema' => 'array',
        'onlyoffice_revision' => 'integer',
        'is_encrypted' => 'boolean',
        'encryption_metadata' => 'array',
        'ai_enabled' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $sheet): void {
            if (empty($sheet->uuid)) {
                $sheet->uuid = (string) Str::uuid();
            }
        });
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
}
