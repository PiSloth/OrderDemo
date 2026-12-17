<?php

namespace App\Models\DocumentIntelligence;

use App\Models\CompanyDocumentRevision;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDocumentProcessingLog extends Model
{
    protected $table = 'company_document_processing_logs';

    public const UPDATED_AT = null;

    protected $fillable = [
        'company_document_revision_id',
        'stage',
        'status',
        'chunks_created',
        'duration_ms',
        'error_message',
        'created_at',
    ];

    protected $casts = [
        'chunks_created' => 'integer',
        'duration_ms' => 'integer',
        'created_at' => 'datetime',
    ];

    public function revision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'company_document_revision_id');
    }
}
