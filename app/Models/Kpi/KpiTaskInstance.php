<?php

namespace App\Models\Kpi;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class KpiTaskInstance extends Model
{
    protected $guarded = [];

    protected $casts = [
        'task_date' => 'date',
        'period_start' => 'date',
        'period_end' => 'date',
        'due_at' => 'datetime',
        'submitted_at' => 'datetime',
        'finalized_at' => 'datetime',
        'is_on_time' => 'boolean',
        'required_image_count' => 'integer',
    ];

    public static function syncStatusForTodoList(self $instance, array $attributes): void
    {
        if ($instance->todo_list_id === null) {
            $instance->update($attributes);

            return;
        }

        self::query()
            ->where('todo_list_id', $instance->todo_list_id)
            ->lockForUpdate()
            ->update($attributes);
    }

    /**
     * Sync an approval/rejection decision across all sibling KPI task instances
     * linked to the same TodoList, auto-completing their approval steps & submissions.
     */
    public static function syncApprovalForTodoList(
        self $mainInstance,
        string $outcome,
        int $stepOrder,
        \Carbon\CarbonInterface $actedAt,
        ?string $remark = null,
        ?string $finalStatus = null,
        ?string $finalReason = null
    ): void {
        if ($mainInstance->todo_list_id === null) {
            return;
        }

        $siblings = self::query()
            ->where('todo_list_id', $mainInstance->todo_list_id)
            ->whereKeyNot($mainInstance->id)
            ->with(['latestSubmission.approvalSteps'])
            ->lockForUpdate()
            ->get();

        foreach ($siblings as $sibling) {
            $sub = $sibling->latestSubmission;

            if ($outcome === 'rejected') {
                if ($sub) {
                    $sub->approvalSteps()
                        ->where('step_order', '<=', $stepOrder)
                        ->where('status', 'pending')
                        ->update([
                            'status' => 'rejected',
                            'acted_at' => $actedAt,
                            'remark' => $remark,
                        ]);

                    $sub->approvalSteps()
                        ->where('step_order', '>', $stepOrder)
                        ->where('status', 'pending')
                        ->update([
                            'status' => 'cancelled',
                            'acted_at' => $actedAt,
                            'remark' => 'Stopped because a linked Todo submission was rejected.',
                        ]);

                    $sub->update([
                        'status' => 'rejected',
                        'rejection_reason' => $remark,
                    ]);
                }

                $sibling->update([
                    'status' => 'rejected',
                    'failure_reason' => $remark,
                    'final_outcome' => null,
                    'finalized_at' => null,
                ]);
            } elseif ($outcome === 'waiting_final_approval') {
                if ($sub) {
                    $sub->approvalSteps()
                        ->where('step_order', '<=', $stepOrder)
                        ->where('status', 'pending')
                        ->update([
                            'status' => 'approved',
                            'acted_at' => $actedAt,
                            'remark' => $remark,
                        ]);

                    $sub->update([
                        'status' => 'waiting_final_approval',
                        'first_approved_at' => $sub->first_approved_at ?: $actedAt,
                    ]);
                }

                $sibling->update([
                    'status' => 'waiting_final_approval',
                    'failure_reason' => null,
                ]);
            } elseif ($outcome === 'final_approved') {
                $statusToApply = $finalStatus ?? 'passed';

                if ($sub) {
                    $sub->approvalSteps()
                        ->where('status', 'pending')
                        ->update([
                            'status' => 'approved',
                            'acted_at' => $actedAt,
                            'remark' => $remark,
                        ]);

                    $sub->update([
                        'status' => 'approved',
                        'is_late' => $statusToApply === 'failed_late',
                        'first_approved_at' => $sub->first_approved_at ?: $actedAt,
                        'final_approved_at' => $actedAt,
                        'rejection_reason' => null,
                    ]);
                }

                $sibling->update([
                    'status' => $statusToApply,
                    'is_on_time' => $statusToApply === 'passed',
                    'final_outcome' => $statusToApply,
                    'finalized_at' => $actedAt,
                    'failure_reason' => $finalReason,
                ]);
            }
        }
    }

    /**
     * Check whether this KPI instance's related Todo task is on time.
     */
    public function isRelatedTodoOnTime(?KpiTaskSubmission $submission = null): bool
    {
        $todo = $this->todo_list_id
            ? ($this->relationLoaded('todoList') ? $this->todoList : \App\Models\TodoList::with('status')->find($this->todo_list_id))
            : \App\Models\TodoList::with('status')->where('kpi_task_instance_id', $this->id)->first();

        if (!$todo) {
            return false;
        }

        $todo->loadMissing('status');
        $statusName = strtolower((string) ($todo->status?->status ?? ''));

        // If Todo was explicitly closed as failed/late, it is not on time
        if ($statusName !== '' && str_contains($statusName, 'fail')) {
            return false;
        }

        if (!$todo->due_date) {
            return true;
        }

        if ($todo->closed_at !== null) {
            if ($todo->closed_at->lte($todo->due_date)) {
                return true;
            }

            // Closed with explicit Success status (e.g. close request submitted before due_date)
            return str_contains($statusName, 'success');
        }

        $referenceTime = $submission?->submitted_at ?? $this->submitted_at ?? now();

        return $referenceTime->lte($todo->due_date);
    }

    /**
     * Resolve final approved status for a KPI submission.
     * If linked to a Todo task that is on time, the KPI task must NOT be marked as failed_late.
     *
     * @return array{is_late: bool, status: string, reason: ?string}
     */
    public function resolveApprovedOutcome(KpiTaskSubmission $submission): array
    {
        $isLate = (bool) $submission->is_late;

        if ($isLate && $this->isRelatedTodoOnTime($submission)) {
            $isLate = false;
        }

        return [
            'is_late' => $isLate,
            'status' => $isLate ? 'failed_late' : 'passed',
            'reason' => $isLate ? 'Approved after cutoff time.' : null,
        ];
    }

    public function assignment(): BelongsTo
    {
        return $this->belongsTo(KpiTaskAssignment::class, 'task_assignment_id');
    }

    public function template(): BelongsTo
    {
        return $this->belongsTo(KpiTaskTemplate::class, 'task_template_id');
    }

    public function group(): BelongsTo
    {
        return $this->belongsTo(KpiGroup::class, 'kpi_group_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function submissions(): HasMany
    {
        return $this->hasMany(KpiTaskSubmission::class, 'task_instance_id');
    }

    public function latestSubmission(): HasOne
    {
        return $this->hasOne(KpiTaskSubmission::class, 'task_instance_id')->latestOfMany('submitted_at');
    }

    public function todoList(): BelongsTo
    {
        return $this->belongsTo(\App\Models\TodoList::class, 'todo_list_id');
    }
}
