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

    protected $fillable = [
        'uuid',
        'parent_id',
        'department_id',
        'name',
        'description',
        'visibility',
        'created_by',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $folder): void {
            if (empty($folder->uuid)) {
                $folder->uuid = (string) Str::uuid();
            }
        });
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
}
