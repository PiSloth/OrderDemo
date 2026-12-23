<?php

namespace App\Models;

use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentProcessingLog;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class CompanyDocumentRevision extends Model
{
    use HasFactory;

    public const INDEXING_PENDING = 'pending';
    public const INDEXING_PROCESSING = 'processing';
    public const INDEXING_COMPLETED = 'completed';
    public const INDEXING_FAILED = 'failed';
    public const INDEXING_SKIPPED = 'skipped';

    protected $fillable = [
        'uuid',
        'company_document_id',
        'version',
        'status',
        'is_current',
        'title',
        'body',
        'original_filename',
        'mime_type',
        'file_extension',
        'file_size_bytes',
        'file_hash_sha256',
        'storage_disk',
        'storage_path',
        'page_count',
        'indexing_status',
        'indexing_error',
        'indexed_at',
        'activated_at',
        'indexing_metadata',
        'company_document_type_id',
        'department_id',
        'announced_at',
        'edited_by',
        'approved_by',
        'approved_at',
        'change_notes',
    ];

    protected $hidden = [
        'storage_path',
        'storage_disk',
    ];

    protected $casts = [
        'announced_at' => 'date',
        'approved_at' => 'datetime',
        'indexed_at' => 'datetime',
        'activated_at' => 'datetime',
        'indexing_metadata' => 'array',
        'is_current' => 'boolean',
        'version' => 'integer',
        'file_size_bytes' => 'integer',
        'page_count' => 'integer',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $revision): void {
            if (empty($revision->uuid)) {
                $revision->uuid = (string) Str::uuid();
            }
        });
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'edited_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function type(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentType::class, 'company_document_type_id');
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function chunks(): HasMany
    {
        return $this->hasMany(CompanyDocumentChunk::class, 'company_document_revision_id')->orderBy('chunk_index');
    }

    public function embeddings(): HasMany
    {
        return $this->hasMany(CompanyDocumentEmbedding::class, 'company_document_revision_id');
    }

    public function processingLogs(): HasMany
    {
        return $this->hasMany(CompanyDocumentProcessingLog::class, 'company_document_revision_id')->latest('id');
    }
}
