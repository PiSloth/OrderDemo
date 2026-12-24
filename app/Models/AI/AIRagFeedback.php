<?php

namespace App\Models\AI;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class AIRagFeedback extends Model
{
    public const RATING_HELPFUL = 'helpful';
    public const RATING_NOT_HELPFUL = 'not_helpful';

    public const REASON_WRONG_DOCUMENT = 'wrong_document';
    public const REASON_INCORRECT_ANSWER = 'incorrect_answer';
    public const REASON_MISSING_INFORMATION = 'missing_information';
    public const REASON_BURMESE_LANGUAGE = 'burmese_language';
    public const REASON_UNSUPPORTED_BY_SOURCE = 'unsupported_by_source';
    public const REASON_OTHER = 'other';

    public const VALID_REASONS = [
        self::REASON_WRONG_DOCUMENT,
        self::REASON_INCORRECT_ANSWER,
        self::REASON_MISSING_INFORMATION,
        self::REASON_BURMESE_LANGUAGE,
        self::REASON_UNSUPPORTED_BY_SOURCE,
        self::REASON_OTHER,
    ];

    public const REVIEW_PENDING = 'pending';
    public const REVIEW_APPROVED = 'approved';
    public const REVIEW_REJECTED = 'rejected';

    protected $table = 'ai_rag_feedback';

    protected $fillable = [
        'diagnostic_id',
        'message_id',
        'user_id',
        'rating',
        'reason',
        'comment',
        'correction_text',
        'corrected_document_id',
        'corrected_revision_id',
        'review_status',
        'reviewed_by',
        'reviewed_at',
        'review_notes',
    ];

    protected $casts = [
        'reviewed_at' => 'datetime',
    ];

    public function diagnostic(): BelongsTo
    {
        return $this->belongsTo(AIRagDiagnostic::class, 'diagnostic_id');
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(AIMessage::class, 'message_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function correctedDocument(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'corrected_document_id');
    }

    public function correctedRevision(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentRevision::class, 'corrected_revision_id');
    }

    public function learningExample(): HasOne
    {
        return $this->hasOne(AIRagLearningExample::class, 'source_feedback_id');
    }
}
