<?php

namespace App\Models\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIRagDiagnostic extends Model
{
    protected $table = 'ai_rag_diagnostics';

    public $timestamps = false;

    protected $fillable = [
        'request_id',
        'user_id',
        'conversation_id',
        'message_id',
        'entry_point',
        'query_hash',
        'query_preview',
        'detected_language',
        'response_language',
        'intent',
        'main_entity',
        'requested_action',
        'retrieved_document_ids',
        'retrieval_scores',
        'reranking_scores',
        'rejected_candidates',
        'evidence_status',
        'judge_status',
        'judge_diagnostics',
        'final_citations',
        'validation_result',
        'duration_ms',
        'judge_input_tokens',
        'judge_output_tokens',
        'generation_input_tokens',
        'generation_output_tokens',
        'created_at',
    ];

    protected $casts = [
        'retrieved_document_ids' => 'array',
        'retrieval_scores' => 'array',
        'reranking_scores' => 'array',
        'rejected_candidates' => 'array',
        'final_citations' => 'array',
        'judge_diagnostics' => 'array',
        'validation_result' => 'array',
        'duration_ms' => 'integer',
        'judge_input_tokens' => 'integer',
        'judge_output_tokens' => 'integer',
        'generation_input_tokens' => 'integer',
        'generation_output_tokens' => 'integer',
        'created_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(AIConversation::class, 'conversation_id');
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(AIMessage::class, 'message_id');
    }
}
