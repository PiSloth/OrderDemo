<?php

namespace App\Models\Training;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

class TestAttempt extends Model
{
    use HasFactory;

    public const SELF_RESULT_VIEW_DAYS = 2;

    protected $fillable = [
        'test_id',
        'user_id',
        'training_assignment_id',
        'training_session_id',
        'attempt_number',
        'started_at',
        'submitted_at',
        'score',
        'max_score',
        'percentage',
        'result', // IN_PROGRESS, PENDING_GRADING, PASSED, FAILED
        'grading_status', // PENDING, COMPLETED
        'graded_by',
        'graded_at',
        'grader_notes',
    ];

    protected $casts = [
        'attempt_number' => 'integer',
        'started_at' => 'datetime',
        'submitted_at' => 'datetime',
        'score' => 'float',
        'max_score' => 'float',
        'percentage' => 'float',
        'graded_at' => 'datetime',
    ];

    public function test(): BelongsTo
    {
        return $this->belongsTo(Test::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function grader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'graded_by');
    }

    public function assignment(): BelongsTo
    {
        return $this->belongsTo(TrainingAssignment::class, 'training_assignment_id');
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(TrainingSession::class, 'training_session_id');
    }

    public function answers(): HasMany
    {
        return $this->hasMany(TestAnswer::class);
    }

    /**
     * Timestamp when marking/evaluation was finalized.
     * Returns null while in progress or awaiting manual grading.
     */
    public function finalizedAt(): ?Carbon
    {
        if (
            in_array($this->result, ['IN_PROGRESS', 'PENDING_GRADING'], true)
            || $this->grading_status === 'PENDING'
        ) {
            return null;
        }

        return $this->graded_at ?? $this->submitted_at;
    }

    /**
     * Deadline until which the employee may view their own PASSED result.
     */
    public function selfResultExpiresAt(): ?Carbon
    {
        if ($this->result !== 'PASSED') {
            return null;
        }

        $finalized = $this->finalizedAt();

        return $finalized ? $finalized->copy()->addDays(self::SELF_RESULT_VIEW_DAYS) : null;
    }

    /**
     * Whether the 2-day self-result viewing window has expired for a PASSED attempt.
     */
    public function isSelfResultExpired(): bool
    {
        if ($this->result !== 'PASSED') {
            return false;
        }

        $expires = $this->selfResultExpiresAt();

        return $expires !== null && now()->greaterThan($expires);
    }
}
