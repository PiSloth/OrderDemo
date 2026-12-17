<?php

namespace App\Models\DocumentIntelligence;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyDocumentEmbedding extends Model
{
    protected $table = 'company_document_embeddings';

    protected $fillable = [
        'chunk_id',
        'company_document_id',
        'company_document_revision_id',
        'provider',
        'model',
        'dimensions',
        'vector',
    ];

    protected $casts = [
        'dimensions' => 'integer',
        'vector' => 'array',
    ];

    public function chunk(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentChunk::class, 'chunk_id');
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
    }

    public function revision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'company_document_revision_id');
    }
}
