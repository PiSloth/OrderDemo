<?php

namespace App\Models\Kpi;

use App\Models\User;
use App\Services\Kpi\KpiApprovalNotificationService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class KpiTaskApprovalStep extends Model
{
    protected $guarded = [];

    protected $casts = [
        'acted_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        // Notify First Approver as soon as Step 1 (pending) is created
        static::created(function (KpiTaskApprovalStep $step): void {
            if ((int) $step->step_order === 1 && $step->status === 'pending') {
                app(KpiApprovalNotificationService::class)->notifyApproverForStep($step);
            }
        });

        // When a step is approved, notify the next pending approver (e.g. Step 2 Final Approver)
        static::updated(function (KpiTaskApprovalStep $step): void {
            if ($step->wasChanged('status') && $step->status === 'approved') {
                $nextStep = static::query()
                    ->where('task_submission_id', $step->task_submission_id)
                    ->where('step_order', (int) $step->step_order + 1)
                    ->where('status', 'pending')
                    ->first();

                if ($nextStep) {
                    app(KpiApprovalNotificationService::class)->notifyApproverForStep($nextStep);
                }
            }
        });
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(KpiTaskSubmission::class, 'task_submission_id');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_user_id');
    }

    public function getStepAttribute()
    {
        return $this->attributes['step_order'] ?? null;
    }
}
