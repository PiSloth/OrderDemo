<?php

namespace App\Models\DocumentIntelligence;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDocumentEmbeddingBatch extends Model
{
    protected $table = 'company_document_embedding_batches';

    public const STATUS_PENDING = 'pending';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_RETRYING = 'retrying';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_FAILED = 'failed';
    public const STATUS_PAUSED = 'paused';

    protected $fillable = [
        'company_document_id',
        'company_document_revision_id',
        'batch_number',
        'chunk_ids',
        'chunk_count',
        'provider',
        'model',
        'status',
        'attempts',
        'max_attempts',
        'next_retry_at',
        'started_at',
        'completed_at',
        'last_error',
        'last_error_diagnostics',
    ];

    protected $casts = [
        'batch_number' => 'integer',
        'chunk_ids' => 'array',
        'chunk_count' => 'integer',
        'attempts' => 'integer',
        'max_attempts' => 'integer',
        'next_retry_at' => 'datetime',
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
        'last_error_diagnostics' => 'array',
    ];

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
    }

    public function revision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'company_document_revision_id');
    }
}
