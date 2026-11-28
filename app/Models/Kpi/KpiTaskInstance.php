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
                        'first_approved_at' => $sub->first_approved_at ?: $actedAt,
                        'final_approved_at' => $actedAt,
                        'rejection_reason' => null,
                    ]);
                }

                $sibling->update([
                    'status' => $statusToApply,
                    'final_outcome' => $statusToApply,
                    'finalized_at' => $actedAt,
                    'failure_reason' => $finalReason,
                ]);
            }
        }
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
