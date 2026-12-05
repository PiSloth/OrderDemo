<?php

namespace App\Services\Kpi;

use App\Models\Kpi\KpiTaskApprovalStep;
use App\Models\TaskNotification;
use App\Services\Mobile\ExpoPushService;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class KpiApprovalNotificationService
{
    /**
     * Send an in-app TaskNotification + Expo Push Notification to the approver
     * when a KPI approval step becomes actionable (Step 1 created, or Step 1 approved -> Step 2).
     */
    public function notifyApproverForStep(KpiTaskApprovalStep $step): bool
    {
        try {
            if ($step->status !== 'pending' || !$step->approver_user_id) {
                return false;
            }

            $step->loadMissing([
                'approver:id,name,suspended,expo_push_token',
                'submission.submittedBy:id,name',
                'submission.instance.template:id,title',
                'submission.instance.user:id,name',
            ]);

            $approver = $step->approver;
            $submission = $step->submission;
            $instance = $submission?->instance;

            if (!$approver || $approver->suspended || !$submission || !$instance) {
                return false;
            }

            $submitterId = (int) ($submission->submitted_by_user_id ?? $instance->user_id ?? 0);
            if ($submitterId > 0 && $submitterId === (int) $approver->id) {
                return false;
            }

            $submitterName = $submission->submittedBy?->name
                ?? $instance->user?->name
                ?? 'A team member';
            $taskTitle = Str::limit((string) ($instance->template?->title ?? "KPI #{$instance->id}"), 80);
            $isResubmit = (int) ($submission->sequence ?? 1) > 1;
            $isFinalStep = (int) $step->step_order > 1;

            if ($isFinalStep) {
                $title = 'Final KPI Approval Needed';
                $message = "{$submitterName}'s KPI \"{$taskTitle}\" passed first review and needs your final approval.";
            } elseif ($isResubmit) {
                $title = 'KPI Resubmitted for Approval';
                $message = "{$submitterName} resubmitted \"{$taskTitle}\" for your approval.";
            } else {
                $title = 'KPI Approval Request';
                $message = "{$submitterName} submitted \"{$taskTitle}\" for your approval.";
            }

            $data = [
                'type' => 'kpi_approval_request',
                'task_instance_id' => $instance->id,
                'submission_id' => $submission->id,
                'approval_step_id' => $step->id,
                'step_order' => (int) $step->step_order,
                'role_label' => $step->role_label,
                'submitter_name' => $submitterName,
            ];

            TaskNotification::create([
                'user_id' => $approver->id,
                'type' => 'kpi_approval_request',
                'title' => $title,
                'message' => $message,
                'todo_list_id' => $instance->todo_list_id,
                'data' => $data,
                'read' => false,
            ]);

            app(ExpoPushService::class)->sendToUser(
                $approver,
                $title,
                $message,
                $data,
                'kpi-reminders'
            );

            return true;
        } catch (\Throwable $e) {
            Log::warning('Failed to notify KPI approver for approval step', [
                'approval_step_id' => $step->id,
                'error' => $e->getMessage(),
            ]);

            return false;
        }
    }
}
