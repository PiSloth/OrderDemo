<?php

namespace App\Models\AI;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIRagLearningExample extends Model
{
    public const ACTION_ANSWER = 'answer';
    public const ACTION_ABSTAIN = 'abstain';

    public const STATUS_PENDING = 'pending';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_REJECTED = 'rejected';

    protected $table = 'ai_rag_learning_examples';

    protected $fillable = [
        'source_feedback_id',
        'source_diagnostic_id',
        'question',
        'normalized_question',
        'question_hash',
        'question_embedding',
        'embedding_provider',
        'embedding_model',
        'language',
        'expected_action',
        'company_document_id',
        'company_document_revision_id',
        'relevant_chunk_ids',
        'relevant_chunk_hashes',
        'excluded_document_refs',
        'approval_status',
        'is_published',
        'approved_by',
        'approved_at',
        'published_at',
        'notes',
    ];

    protected $casts = [
        'question_embedding' => 'array',
        'relevant_chunk_ids' => 'array',
        'relevant_chunk_hashes' => 'array',
        'excluded_document_refs' => 'array',
        'is_published' => 'boolean',
        'approved_at' => 'datetime',
        'published_at' => 'datetime',
    ];

    public function sourceFeedback(): BelongsTo
    {
        return $this->belongsTo(AIRagFeedback::class, 'source_feedback_id');
    }

    public function sourceDiagnostic(): BelongsTo
    {
        return $this->belongsTo(AIRagDiagnostic::class, 'source_diagnostic_id');
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
    }

    public function revision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'company_document_revision_id');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function isRevisionCurrent(): bool
    {
        if ($this->expected_action !== self::ACTION_ANSWER) {
            return true;
        }

        if (! $this->company_document_id || ! $this->company_document_revision_id) {
            return false;
        }

        $doc = $this->document;
        if (! $doc) {
            return false;
        }

        return (int) $doc->active_indexed_revision_id === (int) $this->company_document_revision_id;
    }
}
