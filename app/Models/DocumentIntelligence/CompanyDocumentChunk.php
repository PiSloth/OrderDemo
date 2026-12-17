<?php

namespace App\Models\DocumentIntelligence;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class CompanyDocumentChunk extends Model
{
    protected $table = 'company_document_chunks';

    protected $fillable = [
        'company_document_id',
        'company_document_revision_id',
        'chunk_index',
        'page_number',
        'section_title',
        'content',
        'token_estimate',
        'content_hash',
        'metadata',
    ];

    protected $casts = [
        'chunk_index' => 'integer',
        'page_number' => 'integer',
        'token_estimate' => 'integer',
        'metadata' => 'array',
    ];

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
    }

    public function revision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'company_document_revision_id');
    }

    public function embedding(): HasOne
    {
        return $this->hasOne(CompanyDocumentEmbedding::class, 'chunk_id');
    }
}
