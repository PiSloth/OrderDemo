<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Controller;
use App\Models\Kpi\KpiTaskApprovalStep;
use App\Models\TaskComment;
use App\Models\TaskNotification;
use App\Services\Todo\TodoDashboardService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class MobileNotificationController extends Controller
{
    /**
     * List alerts/notifications from the last 1 month for the authenticated user,
     * enriched with alert categories and any live pending action-step requests.
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $cutoff = now()->subMonth();
        $hostPrefix = $request->getSchemeAndHttpHost();
        $hasKpiTables = Schema::hasTable('kpi_task_instances') && Schema::hasTable('kpi_task_submissions');

        $notifRelations = [
            'todoList:id,task,closed_at,created_by_user_id,assigned_user_id,requested_by_department_id,kpi_task_instance_id',
            'taskComment:id,todo_list_id,user_id,comment,comment_type,action_status,action_data,created_at',
            'taskComment.user:id,name',
        ];
        if ($hasKpiTables) {
            $notifRelations[] = 'todoList.kpiTaskInstance.latestSubmission.images';
            $notifRelations[] = 'todoList.kpiTaskInstances.latestSubmission.images';
        }

        $notifications = TaskNotification::query()
            ->with($notifRelations)
            ->where('user_id', $user->id)
            ->where('type', '!=', 'task_submitted')
            ->where('created_at', '>=', $cutoff)
            ->orderBy('created_at', 'desc')
            ->paginate(50);

        $existingCommentIds = [];
        $existingKpiDecisionSubmissionIds = [];
        $items = [];

        foreach ($notifications->items() as $notification) {
            if ($notification->task_comment_id) {
                $existingCommentIds[] = (int) $notification->task_comment_id;
            }
            if (
                in_array($notification->type, ['task_approved', 'task_rejected'], true)
                && !empty($notification->data['submission_id'])
            ) {
                $existingKpiDecisionSubmissionIds[] = (int) $notification->data['submission_id'];
            }

            $comment = $notification->taskComment;
            $category = $this->resolveAlertCategory($notification, $comment);

            // Do not show self-submitted pending requests in Alerts
            if (
                $category === 'pending_request'
                && $comment
                && (int) $comment->user_id === (int) $user->id
            ) {
                continue;
            }

            $canRespond = $comment
                && $comment->isActionStep()
                && $comment->isPendingAction()
                && $comment->canUserRespond((int) $user->id);

            $items[] = [
                'id' => $notification->id,
                'alert_key' => 'notif:' . $notification->id,
                'is_virtual' => false,
                'type' => $notification->type,
                'alert_category' => $category,
                'title' => $notification->title,
                'message' => $notification->message,
                'request_message' => $comment?->comment,
                'read' => (bool) $notification->read,
                'created_at' => $notification->created_at?->toIso8601String(),
                'todo_list_id' => $notification->todo_list_id,
                'task_title' => $notification->todoList?->task,
                'task_comment_id' => $notification->task_comment_id,
                'actor_name' => $comment?->user?->name
                    ?? ($notification->data['closed_by_name'] ?? null),
                'action_status' => $comment?->action_status,
                'can_respond' => (bool) $canRespond,
                'evidence_images' => $category === 'pending_request'
                    ? TodoDashboardService::resolveEvidenceImagesForTodo($notification->todoList, $comment, $hostPrefix)
                    : [],
                'data' => $notification->data,
            ];
        }

        // On page 1, also surface all live pending action-step requests (last 1 month)
        // requested by the user or their same department, or awaiting their department's approval.
        if ($notifications->currentPage() === 1) {
            $userDeptId = $user->department_id;

            $pendingRelations = [
                'user:id,name,department_id',
                'todoList:id,task,closed_at,created_by_user_id,assigned_user_id,requested_by_department_id,kpi_task_instance_id',
                'todoList.createdByUser:id,name,department_id',
                'todoList.department:id,name',
            ];
            if ($hasKpiTables) {
                $pendingRelations[] = 'todoList.kpiTaskInstance.latestSubmission.images';
                $pendingRelations[] = 'todoList.kpiTaskInstances.latestSubmission.images';
            }

            $pendingComments = TaskComment::query()
                ->with($pendingRelations)
                ->where('comment_type', 'action_step')
                ->where('action_status', 'pending')
                ->where('user_id', '!=', $user->id)
                ->where('created_at', '>=', $cutoff)
                ->whereHas('todoList', function ($q) {
                    $q->whereNull('closed_at');
                })
                ->where(function ($scopeQuery) use ($user, $userDeptId) {
                    // Pending request on a task requested by the user or the user's same department (or assigned to user)
                    $scopeQuery->whereHas('todoList', function ($taskQuery) use ($user, $userDeptId) {
                        $taskQuery->where('created_by_user_id', $user->id)
                            ->orWhere('assigned_user_id', $user->id);

                        if ($userDeptId) {
                            $taskQuery->orWhere('requested_by_department_id', $userDeptId)
                                ->orWhereHas('createdByUser', function ($creatorQuery) use ($userDeptId) {
                                    $creatorQuery->where('department_id', $userDeptId);
                                });
                        }
                    });

                    // Or pending request submitted by a colleague in the same department
                    if ($userDeptId) {
                        $scopeQuery->orWhereHas('user', function ($authorQuery) use ($userDeptId) {
                            $authorQuery->where('department_id', $userDeptId);
                        });
                    }
                })
                ->orderBy('created_at', 'desc')
                ->limit(50)
                ->get();

            foreach ($pendingComments as $pendingComment) {
                if (in_array((int) $pendingComment->id, $existingCommentIds, true)) {
                    continue;
                }

                $task = $pendingComment->todoList;
                $actionType = $pendingComment->action_data['type'] ?? 'request';
                $requesterName = $pendingComment->user?->name ?? 'A team member';
                $label = match ($actionType) {
                    'status_change' => 'Close Request Pending',
                    'due_date_change' => 'Due Date Change Request',
                    'resolver_change' => 'Resolver Change Request',
                    default => 'Pending Request',
                };

                $items[] = [
                    'id' => -1 * (int) $pendingComment->id,
                    'alert_key' => 'pending:' . $pendingComment->id,
                    'is_virtual' => true,
                    'type' => 'action_step',
                    'alert_category' => 'pending_request',
                    'title' => $task ? "{$label}: #{$task->id}" : $label,
                    'message' => "{$requesterName}: " . Str::limit((string) $pendingComment->comment, 90),
                    'request_message' => $pendingComment->comment,
                    'read' => false,
                    'created_at' => $pendingComment->created_at?->toIso8601String(),
                    'todo_list_id' => $pendingComment->todo_list_id,
                    'task_title' => $task?->task,
                    'task_comment_id' => $pendingComment->id,
                    'actor_name' => $requesterName,
                    'action_status' => 'pending',
                    'can_respond' => $pendingComment->canUserRespond((int) $user->id),
                    'evidence_images' => TodoDashboardService::resolveEvidenceImagesForTodo($task, $pendingComment, $hostPrefix),
                    'data' => $pendingComment->action_data,
                ];
            }

            // Also surface KPI submissions approved or rejected (from web or mobile) within last 1 month
            if (Schema::hasTable('kpi_task_approval_steps')) {
                $kpiDecisionSteps = KpiTaskApprovalStep::query()
                    ->with([
                        'approver:id,name',
                        'submission.instance.template:id,title',
                    ])
                    ->whereIn('status', ['approved', 'rejected'])
                    ->where('approver_user_id', '!=', $user->id)
                    ->whereNotNull('acted_at')
                    ->where('acted_at', '>=', $cutoff)
                    ->whereHas('submission.instance', function ($q) use ($user) {
                        $q->where('user_id', $user->id);
                    })
                    ->orderBy('acted_at', 'desc')
                    ->limit(30)
                    ->get();

                foreach ($kpiDecisionSteps as $step) {
                    $submission = $step->submission;
                    $instance = $submission?->instance;
                    if (!$submission || !$instance) {
                        continue;
                    }
                    if (in_array((int) $submission->id, $existingKpiDecisionSubmissionIds, true)) {
                        continue;
                    }

                    $isApproved = $step->status === 'approved';
                    $approverName = $step->approver?->name ?? 'Approver';
                    $taskTitle = $instance->template?->title ?? "KPI #{$instance->id}";
                    $remark = trim((string) ($step->remark ?? $submission->rejection_reason ?? ''));

                    $message = $isApproved
                        ? "{$approverName} approved your KPI submission for \"{$taskTitle}\"."
                            . ($remark !== '' ? " Note: {$remark}" : '')
                        : "{$approverName} rejected your KPI submission for \"{$taskTitle}\"."
                            . ($remark !== '' ? " Reason: {$remark}" : '') . ' You can resubmit now.';

                    $items[] = [
                        'id' => -1000000 - (int) $step->id,
                        'alert_key' => 'kpi_decision:' . $step->id,
                        'is_virtual' => true,
                        'type' => $isApproved ? 'task_approved' : 'task_rejected',
                        'alert_category' => 'approved_back',
                        'title' => $isApproved ? 'KPI Approved' : 'KPI Rejected',
                        'message' => $message,
                        'request_message' => $remark !== '' ? $remark : null,
                        'read' => false,
                        'created_at' => $step->acted_at?->toIso8601String(),
                        'todo_list_id' => $instance->todo_list_id,
                        'task_title' => $taskTitle,
                        'task_comment_id' => null,
                        'actor_name' => $approverName,
                        'action_status' => $step->status,
                        'can_respond' => false,
                        'data' => [
                            'task_instance_id' => $instance->id,
                            'submission_id' => $submission->id,
                            'step_id' => $step->id,
                        ],
                    ];
                }
            }

            usort($items, function (array $a, array $b) {
                return strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? ''));
            });
        }

        $unreadCount = TaskNotification::query()
            ->where('user_id', $user->id)
            ->where('type', '!=', 'task_submitted')
            ->where('created_at', '>=', $cutoff)
            ->where('read', false)
            ->count();

        return response()->json([
            'notifications' => array_values($items),
            'unread_count' => $unreadCount,
            'current_page' => $notifications->currentPage(),
            'last_page' => $notifications->lastPage(),
            'retention_days' => 30,
        ]);
    }

    protected function resolveAlertCategory(TaskNotification $notification, ?TaskComment $comment): string
    {
        if ($notification->type === 'kpi_approval_request') {
            $stepId = $notification->data['approval_step_id'] ?? null;
            if ($stepId && Schema::hasTable('kpi_task_approval_steps')) {
                $stepStatus = KpiTaskApprovalStep::where('id', (int) $stepId)->value('status');
                if ($stepStatus && $stepStatus !== 'pending') {
                    return 'approved_back';
                }
            }
            return 'pending_request';
        }

        if ($comment && $comment->comment_type === 'action_step') {
            if ($comment->action_status === 'pending') {
                return 'pending_request';
            }

            if (in_array($comment->action_status, ['accepted', 'rejected'], true)) {
                return 'approved_back';
            }
        }

        // If a pending-type notification's task is already closed and no longer pending, move it out of Pending
        if (
            in_array($notification->type, ['action_step', 'negotiation_proposal', 'close_request', 'due_date_change'], true)
            && $notification->todoList?->closed_at !== null
        ) {
            return 'approved_back';
        }

        return match ($notification->type) {
            'action_step', 'negotiation_proposal', 'close_request', 'due_date_change' => 'pending_request',
            'action_accepted', 'action_rejected', 'negotiation_accepted', 'negotiation_rejected', 'task_approved', 'task_rejected' => 'approved_back',
            'comment', 'reply' => 'comment',
            'task_closed' => 'closed_by_other',
            default => 'other',
        };
    }

    /**
     * Mark a specific notification as read.
     */
    public function markAsRead(Request $request, int $id): JsonResponse
    {
        $user = $request->user();

        $notification = TaskNotification::where('user_id', $user->id)
            ->findOrFail($id);

        $notification->markAsRead();

        return response()->json([
            'message' => 'Notification marked as read.',
            'notification' => $notification,
        ]);
    }

    /**
     * Mark all notifications as read for current submitter.
     */
    public function markAllAsRead(Request $request): JsonResponse
    {
        $user = $request->user();

        TaskNotification::where('user_id', $user->id)
            ->where('read', false)
            ->update([
                'read' => true,
                'read_at' => now(),
            ]);

        return response()->json([
            'message' => 'All notifications marked as read.',
        ]);
    }
}
