<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Controller;
use App\Models\Kpi\KpiTaskApprovalStep;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\Kpi\KpiTaskSubmissionImage;
use App\Models\TaskNotification;
use App\Models\TodoList;
use App\Services\Kpi\KpiMyTasksQueryService;
use App\Services\Mobile\ExpoPushService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class MobileTaskController extends Controller
{
    /**
     * List assigned KPI task instances for the authenticated submitter.
     * Shares the exact query, month window, and must-do summary logic with web /kpi/tasks.
     */
    public function index(Request $request, KpiMyTasksQueryService $queryService): JsonResponse
    {
        $user = $request->user();
        $page = $request->query('page') !== null ? (int) $request->query('page') : null;
        $perPage = $request->query('per_page') !== null ? (int) $request->query('per_page') : null;

        $payload = $queryService->getTasksPayload(
            authUser: $user,
            requestedMonth: $request->query('month'),
            targetUserId: (int) $user->id,
            isSuperAdmin: false,
            page: $page,
            perPage: $perPage,
        );

        return response()->json($payload);
    }

    /**
     * Display details for a single task instance.
     */
    public function show(Request $request, int $id): JsonResponse
    {
        $user = $request->user();

        $task = KpiTaskInstance::with([
            'template.evidenceFields',
            'group',
            'submissions.images',
        ])
        ->where('user_id', $user->id)
        ->findOrFail($id);

        return response()->json([
            'task' => $task,
        ]);
    }

    /**
     * Submit a task instance with form data & compressed evidence photo(s).
     */
    public function submit(Request $request, int $id): JsonResponse
    {
        $user = $request->user();

        $task = KpiTaskInstance::with(['template.evidenceFields', 'assignment'])
            ->where('user_id', $user->id)
            ->findOrFail($id);

        $request->validate([
            'remark' => 'nullable|string|max:1000',
            'evidence_data' => 'nullable|array',
            'images' => 'nullable|array',
            'images.*' => 'image|mimes:jpeg,png,jpg,webp|max:10240', // Max 10MB per file (client auto-resizes to ~500KB)
            'image_titles' => 'nullable|array',
            'image_titles.*' => 'nullable|string|max:255',
            'image_remarks' => 'nullable|array',
            'image_remarks.*' => 'nullable|string|max:1000',
        ]);

        $imageTitles = $request->input('image_titles', []);
        $imageRemarks = $request->input('image_remarks', []);

        // Check if template requires images
        if ($task->template && $task->template->requires_images) {
            $existingCount = $task->submissions()->withCount('images')->get()->sum('images_count');
            $newCount = $request->hasFile('images') ? count($request->file('images')) : 0;
            $minImages = max(1, (int) ($task->required_image_count ?? $task->template->min_images ?? 1));
            $maxImages = $task->required_image_count !== null
                ? (int) $task->required_image_count
                : ($task->template->max_images !== null ? (int) $task->template->max_images : null);

            if (($existingCount + $newCount) < $minImages) {
                throw ValidationException::withMessages([
                    'images' => ['At least ' . $minImages . ' evidence photo(s) are required.'],
                ]);
            }

            if ($maxImages !== null && $newCount > $maxImages) {
                throw ValidationException::withMessages([
                    'images' => ["This task allows a maximum of {$maxImages} photo(s)."],
                ]);
            }

            if ($task->template->image_remark_required && $newCount > 0) {
                $overallRemark = trim((string) $request->input('remark', ''));
                foreach ($request->file('images') as $idx => $file) {
                    $photoRemark = trim((string) ($imageRemarks[$idx] ?? ''));
                    if ($photoRemark === '' && $overallRemark === '') {
                        throw ValidationException::withMessages([
                            "image_remarks.{$idx}" => 'Remark is required for each photo on this task.',
                        ]);
                    }
                }
            }
        }

        if (in_array($task->status, ['approved', 'passed', 'cancelled'], true)) {
            return response()->json([
                'message' => 'This task has already been finalized and cannot be resubmitted.',
            ], 422);
        }

        $isResubmit = in_array($task->status, ['waiting_first_approval', 'waiting_final_approval', 'submitted', 'pending_approval', 'rejected'], true);

        DB::beginTransaction();

        try {
            $now = now();
            $isLate = $task->due_at && $now->isAfter($task->due_at);
            $nextSequence = ((int) ($task->submissions()->max('sequence') ?? 0)) + 1;

            $submission = KpiTaskSubmission::create([
                'task_instance_id' => $task->id,
                'submitted_by_user_id' => $user->id,
                'sequence' => $nextSequence,
                'submitted_at' => $now,
                'status' => 'submitted',
                'employee_remark' => $request->input('remark'),
                'is_late' => $isLate,
            ]);

            // Save uploaded evidence images
            if ($request->hasFile('images')) {
                foreach ($request->file('images') as $idx => $file) {
                    $path = $file->store('kpi_submissions/' . date('Y/m'), 'public');
                    $customTitle = trim((string) ($imageTitles[$idx] ?? ''));
                    $customRemark = trim((string) ($imageRemarks[$idx] ?? ''));

                    KpiTaskSubmissionImage::create([
                        'task_submission_id' => $submission->id,
                        'image_path' => $path,
                        'title' => $customTitle !== '' ? $customTitle : $file->getClientOriginalName(),
                        'remark' => $customRemark !== '' ? $customRemark : null,
                        'sort_order' => $idx + 1,
                    ]);
                }
            }

            // Create approval steps (and supersede any older pending steps on resubmission)
            $firstApproverId = $task->assignment?->first_approver_user_id;
            $finalApproverId = $task->assignment?->final_approver_user_id;

            if (Schema::hasTable('kpi_task_approval_steps')) {
                $previousSubmissionIds = $task->submissions()
                    ->where('id', '!=', $submission->id)
                    ->pluck('id')
                    ->all();

                if (!empty($previousSubmissionIds)) {
                    KpiTaskApprovalStep::query()
                        ->whereIn('task_submission_id', $previousSubmissionIds)
                        ->where('status', 'pending')
                        ->update([
                            'status' => 'cancelled',
                            'acted_at' => $now,
                            'remark' => 'Superseded by resubmission.',
                        ]);
                }

                if ($firstApproverId) {
                    $submission->approvalSteps()->create([
                        'step_order' => 1,
                        'approver_user_id' => $firstApproverId,
                        'role_label' => 'First Approver',
                        'status' => 'pending',
                    ]);

                    if ($finalApproverId && (int) $finalApproverId !== (int) $firstApproverId) {
                        $submission->approvalSteps()->create([
                            'step_order' => 2,
                            'approver_user_id' => $finalApproverId,
                            'role_label' => 'Final Approver',
                            'status' => 'pending',
                        ]);
                    }
                }
            }

            // Update task instance state
            $task->update([
                'submitted_at' => $now,
                'status' => $firstApproverId ? 'waiting_first_approval' : 'pending_approval',
                'is_on_time' => !$isLate,
                'failure_reason' => null,
            ]);

            $taskTitle = $task->template?->title ?? 'Assigned Task';

            // Create In-App Notification for submitter
            TaskNotification::create([
                'user_id' => $user->id,
                'type' => 'task_submitted',
                'title' => $isResubmit ? 'Task Resubmitted Successfully' : 'Task Submitted Successfully',
                'message' => $isResubmit
                    ? "Your task '{$taskTitle}' has been resubmitted and is pending review."
                    : "Your task '{$taskTitle}' has been submitted and is pending review.",
                'data' => [
                    'task_instance_id' => $task->id,
                    'submission_id' => $submission->id,
                ],
            ]);

            DB::commit();

            return response()->json([
                'message' => $isResubmit
                    ? 'Task resubmitted successfully.'
                    : 'Task submitted successfully.',
                'task' => $task->fresh(['latestSubmission.images']),
            ]);

        } catch (\Exception $e) {
            DB::rollBack();
            return response()->json([
                'message' => 'Failed to submit task: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * List actionable KPI submissions awaiting approval by the authenticated approver,
     * scoped to the current month (or requested YYYY-MM month) with pagination.
     */
    public function approvals(Request $request): JsonResponse
    {
        $user = $request->user();

        if (!Schema::hasTable('kpi_task_approval_steps')) {
            return response()->json([
                'data' => [],
                'count' => 0,
                'total_all' => 0,
                'employees' => [],
                'pagination' => [
                    'current_page' => 1,
                    'per_page' => 20,
                    'total' => 0,
                    'last_page' => 1,
                    'has_more' => false,
                ],
            ]);
        }

        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);
        $requestedMonth = (string) ($request->query('month') ?: $now->format('Y-m'));
        if (!preg_match('/^\d{4}-\d{2}$/', $requestedMonth)) {
            $requestedMonth = $now->format('Y-m');
        }
        $monthStart = \Carbon\Carbon::createFromFormat('Y-m', $requestedMonth, $tz)->startOfMonth();
        $monthEnd = $monthStart->copy()->endOfMonth();

        $finalizedStatuses = ['passed', 'rejected', 'failed_late', 'failed_missed', 'excluded'];

        $allMonthSteps = KpiTaskApprovalStep::query()
            ->with([
                'submission.images',
                'submission.submittedBy:id,name',
                'submission.approvalSteps',
                'submission.instance.latestSubmission',
                'submission.instance.template.group',
                'submission.instance.user:id,name',
            ])
            ->where('approver_user_id', $user->id)
            ->where('status', 'pending')
            ->latest('id')
            ->get()
            ->filter(function (KpiTaskApprovalStep $step) use ($monthStart, $monthEnd, $tz, $finalizedStatuses): bool {
                $submission = $step->submission;
                if (!$submission || $submission->status === 'rejected' || !$submission->instance) {
                    return false;
                }

                $instance = $submission->instance;

                // Match web Audit page: ignore already finalized/excluded/rejected instances
                if (in_array((string) $instance->status, $finalizedStatuses, true)) {
                    return false;
                }

                // Match web Audit page: only evaluate steps belonging to the instance's latest submission
                if (
                    $instance->latestSubmission &&
                    (int) $instance->latestSubmission->id !== (int) $submission->id
                ) {
                    return false;
                }

                // Match KpiMonthlyAuditService::instanceBelongedDate() for current-month scoping
                $belongedDate = $instance->task_date
                    ?? $instance->due_at
                    ?? $instance->period_end
                    ?? $instance->period_start
                    ?? $instance->submitted_at;
                if ($belongedDate) {
                    $belongedCarbon = \Carbon\Carbon::parse($belongedDate)->timezone($tz)->startOfDay();
                    if (!$belongedCarbon->betweenIncluded($monthStart->copy()->startOfDay(), $monthEnd->copy()->endOfDay())) {
                        return false;
                    }
                }

                return $submission->approvalSteps
                    ->where('step_order', '<', $step->step_order)
                    ->every(fn (KpiTaskApprovalStep $prev) => $prev->status === 'approved');
            })
            ->values();

        // Build Audit-style employees summary across ALL actionable items in the month
        $employeeBuckets = [];
        foreach ($allMonthSteps as $step) {
            $submission = $step->submission;
            $instance = $submission->instance;
            $submitter = $submission->submittedBy ?? $instance->user;
            $empId = (int) ($instance->user_id ?? $submission->submitted_by_user_id ?? 0);
            $empName = $submitter?->name ?? 'Employee';
            $key = $empId > 0 ? (string) $empId : 'name:' . $empName;

            if (!isset($employeeBuckets[$key])) {
                $employeeBuckets[$key] = [
                    'id' => $empId,
                    'name' => $empName,
                    'count' => 0,
                ];
            }
            $employeeBuckets[$key]['count']++;
        }

        $employees = collect($employeeBuckets)
            ->sort(function (array $a, array $b) {
                return ($b['count'] <=> $a['count']) ?: strcasecmp($a['name'], $b['name']);
            })
            ->values()
            ->all();

        $totalAll = $allMonthSteps->count();

        // Optional filter by specific employee (matching Audit page employee selector chips)
        $filterUserId = $request->query('user_id');
        $pendingSteps = ($filterUserId !== null && $filterUserId !== '' && is_numeric($filterUserId))
            ? $allMonthSteps->filter(function (KpiTaskApprovalStep $step) use ($filterUserId): bool {
                $submission = $step->submission;
                $instance = $submission->instance;
                $empId = (int) ($instance->user_id ?? $submission->submitted_by_user_id ?? 0);
                return $empId === (int) $filterUserId;
            })->values()
            : $allMonthSteps;

        $total = $pendingSteps->count();
        $perPage = max(1, min(100, (int) ($request->query('per_page') ?? 20)));
        $page = max(1, (int) ($request->query('page') ?? 1));
        $lastPage = max(1, (int) ceil($total / $perPage));
        $pagedSteps = $pendingSteps->forPage($page, $perPage)->values();

        $items = $pagedSteps->map(function (KpiTaskApprovalStep $step) use ($request, $tz) {
            $submission = $step->submission;
            $instance = $submission->instance;
            $template = $instance->template;
            $submitter = $submission->submittedBy ?? $instance->user;

            $images = $submission->images
                ->sortBy('sort_order')
                ->values()
                ->map(function (KpiTaskSubmissionImage $img) use ($request) {
                    $relativeUrl = $img->image_path
                        ? Storage::disk('public')->url($img->image_path)
                        : null;
                    $fullUrl = $relativeUrl
                        ? (str_starts_with($relativeUrl, 'http')
                            ? $relativeUrl
                            : rtrim($request->getSchemeAndHttpHost(), '/') . '/' . ltrim($relativeUrl, '/'))
                        : null;

                    return [
                        'id' => $img->id,
                        'image_url' => $fullUrl,
                        'image_path' => $img->image_path,
                        'title' => $img->title,
                        'remark' => $img->remark,
                        'created_at' => $img->created_at?->toIso8601String(),
                    ];
                })
                ->all();

            return [
                'step_id' => $step->id,
                'step_order' => (int) $step->step_order,
                'role_label' => $step->role_label ?: ((int) $step->step_order === 1 ? 'First Approver' : 'Final Approver'),
                'submission_id' => $submission->id,
                'task_instance_id' => $instance->id,
                'title' => $template?->title ?? 'Untitled KPI Task',
                'description' => $template?->description,
                'group_name' => $template?->group?->name ?? 'KPI',
                'period_type' => $instance->period_type ?? 'task',
                'submitter_user_id' => (int) ($instance->user_id ?? $submission->submitted_by_user_id ?? 0) ?: null,
                'submitter_name' => $submitter?->name ?? 'Employee',
                'employee_remark' => $submission->employee_remark,
                'is_late' => (bool) $submission->is_late,
                'submitted_at' => $submission->submitted_at?->timezone($tz)->toIso8601String(),
                'submitted_label' => $submission->submitted_at
                    ? $submission->submitted_at->timezone($tz)->format('M j, g:i A')
                    : '',
                'due_label' => $instance->due_at
                    ? $instance->due_at->timezone($tz)->format('M j, g:i A')
                    : 'No cutoff',
                'images' => $images,
            ];
        })->all();

        return response()->json([
            'data' => $items,
            'count' => $total,
            'total_all' => $totalAll,
            'employees' => $employees,
            'month' => $requestedMonth,
            'pagination' => [
                'current_page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'last_page' => $lastPage,
                'has_more' => $page < $lastPage,
            ],
        ]);
    }

    /**
     * Approve or reject a pending KPI approval step from mobile.
     * Matches web Livewire Approvals::decideSelected() rules.
     */
    public function decideApproval(Request $request, int $stepId): JsonResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'decision' => ['required', 'string', 'in:approved,rejected'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $decision = $validated['decision'];
        $remarkText = trim((string) ($validated['remark'] ?? ''));

        if ($decision === 'rejected' && $remarkText === '') {
            throw ValidationException::withMessages([
                'remark' => ['Remark is required when rejecting a submission.'],
            ]);
        }

        $outcome = DB::transaction(function () use ($stepId, $user, $decision, $remarkText) {
            $lockedStep = KpiTaskApprovalStep::query()
                ->whereKey($stepId)
                ->where('approver_user_id', $user->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedStep->status !== 'pending') {
                throw ValidationException::withMessages([
                    'step_id' => ['This approval has already been processed.'],
                ]);
            }

            $submission = $lockedStep->submission()
                ->with(['instance.template', 'instance.user', 'approvalSteps'])
                ->firstOrFail();

            $approvalSteps = $submission->approvalSteps->sortBy('step_order')->values();

            if ($approvalSteps
                ->where('step_order', '<', $lockedStep->step_order)
                ->contains(fn (KpiTaskApprovalStep $prev) => $prev->status !== 'approved')
            ) {
                throw ValidationException::withMessages([
                    'step_id' => ['A previous approval step is still pending.'],
                ]);
            }

            $now = now();
            $remark = $remarkText !== '' ? $remarkText : null;

            $lockedStep->update([
                'status' => $decision,
                'acted_at' => $now,
                'remark' => $remark,
            ]);

            $instance = $submission->instance;
            $taskTitle = $instance->template?->title ?? 'KPI Task';
            $submitter = $instance->user;

            if ($decision === 'rejected') {
                $submission->approvalSteps()
                    ->where('step_order', '>', $lockedStep->step_order)
                    ->where('status', 'pending')
                    ->update([
                        'status' => 'cancelled',
                        'acted_at' => $now,
                        'remark' => 'Stopped because an earlier approver rejected the submission.',
                    ]);

                $submission->update([
                    'status' => 'rejected',
                    'rejection_reason' => $remark,
                ]);

                $instance->update([
                    'status' => 'rejected',
                    'failure_reason' => $remark,
                    'final_outcome' => null,
                    'finalized_at' => null,
                ]);

                KpiTaskInstance::syncApprovalForTodoList(
                    $instance,
                    'rejected',
                    (int) $lockedStep->step_order,
                    $now,
                    $remark
                );

                if ($submitter && (int) $submitter->id !== (int) $user->id) {
                    $notifTitle = 'KPI Submission Rejected';
                    $notifMsg = "{$user->name} rejected '{$taskTitle}': {$remark}. You can resubmit now.";
                    TaskNotification::create([
                        'user_id' => $submitter->id,
                        'type' => 'task_rejected',
                        'title' => $notifTitle,
                        'message' => $notifMsg,
                        'data' => [
                            'task_instance_id' => $instance->id,
                            'submission_id' => $submission->id,
                            'rejection_reason' => $remark,
                        ],
                    ]);
                    app(ExpoPushService::class)->sendToUser(
                        $submitter,
                        $notifTitle,
                        $notifMsg,
                        ['task_instance_id' => $instance->id, 'type' => 'task_rejected'],
                        'kpi-reminders'
                    );
                }

                return ['status' => 'rejected', 'message' => 'Submission rejected and returned to the employee for resubmission.'];
            }

            // Auto-approve any duplicate subsequent step assigned to the same approver
            $approvalSteps
                ->filter(fn (KpiTaskApprovalStep $s) => $s->step_order > $lockedStep->step_order
                    && $s->status === 'pending'
                    && (int) $s->approver_user_id === (int) $lockedStep->approver_user_id)
                ->each(function (KpiTaskApprovalStep $dupStep) use ($now, $remark): void {
                    $dupStep->update([
                        'status' => 'approved',
                        'acted_at' => $now,
                        'remark' => $remark,
                    ]);
                });

            $nextPendingStep = $approvalSteps
                ->first(fn (KpiTaskApprovalStep $s) => $s->step_order > $lockedStep->step_order && $s->status === 'pending');

            if ($nextPendingStep) {
                $submission->update([
                    'status' => 'waiting_final_approval',
                    'first_approved_at' => $submission->first_approved_at ?: $now,
                ]);

                $instance->update([
                    'status' => 'waiting_final_approval',
                    'failure_reason' => null,
                ]);

                KpiTaskInstance::syncApprovalForTodoList(
                    $instance,
                    'waiting_final_approval',
                    (int) $lockedStep->step_order,
                    $now,
                    $remark
                );

                return ['status' => 'waiting_final_approval', 'message' => 'First step approved and forwarded to final approver.'];
            }

            $outcome = $instance->resolveApprovedOutcome($submission);
            $finalStatus = $outcome['status'];
            $finalReason = $outcome['reason'];

            $submission->update([
                'status' => 'approved',
                'is_late' => $outcome['is_late'],
                'first_approved_at' => $submission->first_approved_at ?: $now,
                'final_approved_at' => $now,
                'rejection_reason' => null,
            ]);

            $instance->update([
                'status' => $finalStatus,
                'is_on_time' => !$outcome['is_late'],
                'final_outcome' => $finalStatus,
                'finalized_at' => $now,
                'failure_reason' => $finalReason,
            ]);

            KpiTaskInstance::syncApprovalForTodoList(
                $instance,
                'final_approved',
                (int) $lockedStep->step_order,
                $now,
                $remark,
                $finalStatus,
                $finalReason
            );

            TodoList::syncKpiApproval($instance);

            if ($submitter && (int) $submitter->id !== (int) $user->id) {
                $notifTitle = 'KPI Submission Approved';
                $notifMsg = "{$user->name} approved your KPI submission for '{$taskTitle}'.";
                TaskNotification::create([
                    'user_id' => $submitter->id,
                    'type' => 'task_approved',
                    'title' => $notifTitle,
                    'message' => $notifMsg,
                    'data' => [
                        'task_instance_id' => $instance->id,
                        'submission_id' => $submission->id,
                    ],
                ]);
                app(ExpoPushService::class)->sendToUser(
                    $submitter,
                    $notifTitle,
                    $notifMsg,
                    ['task_instance_id' => $instance->id, 'type' => 'task_approved'],
                    'kpi-reminders'
                );
            }

            return ['status' => $finalStatus, 'message' => 'Submission approved successfully.'];
        });

        return response()->json($outcome);
    }
}
