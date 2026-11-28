<?php

namespace App\Http\Controllers\Kpi;

use App\Http\Controllers\Controller;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\TodoList;
use App\Models\User;
use App\Services\Kpi\KpiSubmissionImageResizer;
use App\Services\Kpi\KpiTaskInstanceGenerator;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class KpiMyTasksController extends Controller
{
    public function index(Request $request, KpiTaskInstanceGenerator $generator): Response
    {
        $authUser = Auth::user();
        $isSuperAdmin = Gate::allows('isSuperAdmin');

        $selectedMonth = (string) $request->query('month', now()->format('Y-m'));
        if (!in_array($selectedMonth, $this->allowedMonthValues(), true)) {
            $selectedMonth = now()->format('Y-m');
        }

        $targetUserId = (int) $authUser->id;
        if ($isSuperAdmin && $request->filled('user_id')) {
            $requestedUserId = (int) $request->query('user_id');
            $exists = User::query()
                ->where('id', $requestedUserId)
                ->where('suspended', false)
                ->exists();
            if ($exists) {
                $targetUserId = $requestedUserId;
            }
        }

        // Only generate instances for the current month when viewing own tasks (avoids extra work on history/readonly)
        if ($targetUserId === (int) $authUser->id && $selectedMonth === now()->format('Y-m')) {
            $generator->generateForUser($authUser);
        }

        $employeeOptions = [];
        if ($isSuperAdmin) {
            $employeeOptions = User::query()
                ->where('suspended', false)
                ->orderBy('name')
                ->get(['id', 'name', 'email'])
                ->map(fn (User $employee): array => [
                    'id' => $employee->id,
                    'name' => $employee->name,
                    'email' => $employee->email,
                ])
                ->values()
                ->all();
        }

        $monthStart = Carbon::createFromFormat('Y-m', $selectedMonth)->startOfMonth();
        $monthEnd = $monthStart->copy()->endOfMonth();

        $instances = KpiTaskInstance::query()
            ->with([
                'template.group',
                'assignment.firstApprover',
                'assignment.finalApprover',
                'submissions' => fn ($query) => $query->latest('sequence')->latest('id'),
                'todoList.status',
            ])
            ->withCount('submissions')
            ->where('user_id', $targetUserId)
            ->where(function ($query) use ($monthStart, $monthEnd) {
                $query
                    ->where(function ($daily) use ($monthStart, $monthEnd) {
                        $daily
                            ->where('period_type', 'daily')
                            ->whereBetween('task_date', [$monthStart->toDateString(), $monthEnd->toDateString()]);
                    })
                    ->orWhere(function ($weekly) use ($monthStart, $monthEnd) {
                        $weekly
                            ->where('period_type', 'weekly')
                            ->whereDate('period_start', '<=', $monthEnd->toDateString())
                            ->whereDate('period_end', '>=', $monthStart->toDateString());
                    })
                    ->orWhere(function ($monthly) use ($monthStart, $monthEnd) {
                        $monthly
                            ->where('period_type', 'monthly')
                            ->whereDate('period_start', $monthStart->toDateString())
                            ->whereDate('period_end', $monthEnd->toDateString());
                    })
                    ->orWhere(function ($onDemand) use ($monthStart, $monthEnd) {
                        $onDemand
                            ->whereIn('period_type', ['on_demand', 'todo_on_demand'])
                            ->where(function ($onDemandDate) use ($monthStart, $monthEnd) {
                                $onDemandDate
                                    ->whereBetween('task_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
                                    ->orWhereBetween('period_start', [$monthStart->toDateString(), $monthEnd->toDateString()])
                                    ->orWhereBetween('period_end', [$monthStart->toDateString(), $monthEnd->toDateString()]);
                            });
                    });
            })
            ->orderBy('due_at')
            ->orderBy('period_index')
            ->get();

        // Batch-load linked TodoList records for on-demand instances without todo_list_id (eliminates N+1)
        $orphanOnDemandIds = $instances
            ->filter(fn (KpiTaskInstance $inst) => !$inst->todo_list_id && $this->isOnDemandInstance($inst))
            ->pluck('id')
            ->all();

        $linkedTodosByInstanceId = !empty($orphanOnDemandIds)
            ? TodoList::with('status')->whereIn('kpi_task_instance_id', $orphanOnDemandIds)->get()->keyBy('kpi_task_instance_id')
            : collect();

        // Batch-check if any sibling instance for the same todo_list_id is already submitted/finalized
        $todoListIds = $instances->pluck('todo_list_id')->filter()->unique()->values()->all();
        $lockedTodoListIds = !empty($todoListIds)
            ? KpiTaskInstance::query()
                ->whereIn('todo_list_id', $todoListIds)
                ->whereIn('status', ['waiting_first_approval', 'waiting_final_approval', 'passed', 'failed_late', 'failed_missed'])
                ->pluck('todo_list_id')
                ->unique()
                ->flip()
            : collect();

        $canModify = (int) $authUser->id === $targetUserId;
        $now = now();
        $todayStart = $now->copy()->startOfDay();
        $todayEnd = $now->copy()->endOfDay();
        $todayStr = $todayStart->toDateString();

        $openTasks = $instances
            ->filter(fn (KpiTaskInstance $inst) => !$this->isFinalized($inst))
            ->map(function (KpiTaskInstance $instance) use ($linkedTodosByInstanceId, $lockedTodoListIds, $canModify, $isSuperAdmin, $now, $todayStart, $todayEnd, $todayStr) {
                $todoClosed = $this->isTodoTaskClosed($instance, $linkedTodosByInstanceId);
                $todoAlreadySubmitted = $instance->todo_list_id !== null && $lockedTodoListIds->has($instance->todo_list_id);
                $isOverdue = $instance->due_at ? Carbon::parse($instance->due_at)->lt($now) : false;
                $isWaitingApproval = Str::startsWith((string) $instance->status, 'waiting_');
                $isRejected = $instance->status === 'rejected';
                $isOnDemand = $this->isOnDemandInstance($instance);
                $windowClosed = $this->submissionWindowClosed($instance);

                $isDueToday = false;
                if ($instance->due_at) {
                    $isDueToday = Carbon::parse($instance->due_at)->betweenIncluded($todayStart, $todayEnd);
                } elseif (($instance->task_date?->toDateString() ?? $instance->period_start?->toDateString()) === $todayStr) {
                    $isDueToday = true;
                }

                $template = $instance->template;
                $requiredImageCount = $instance->required_image_count !== null
                    ? (int) $instance->required_image_count
                    : null;
                $minImages = $requiredImageCount ?? (int) ($template?->min_images ?? 0);
                $maxImages = $requiredImageCount ?? ($template?->max_images !== null ? (int) $template->max_images : null);

                $canSubmit = $canModify
                    && $todoClosed
                    && !$todoAlreadySubmitted
                    && !($template?->requires_table)
                    && (!$windowClosed || $isOnDemand)
                    && in_array($instance->status, ['pending', 'rejected'], true);

                $canDirectSubmitNoEvidence = $canSubmit
                    && $template
                    && !$template->requires_images
                    && !$template->requires_table;

                $canResubmitOverdue = $isSuperAdmin
                    && $todoClosed
                    && $isOverdue
                    && in_array($instance->status, ['pending', 'rejected'], true)
                    && $template
                    && !$template->requires_table;

                $latestSubmission = $instance->submissions->first();

                // Classify primary bucket for clean UI tabs
                $category = match (true) {
                    $isWaitingApproval => 'waiting',
                    $instance->period_type === 'daily' => 'daily',
                    $instance->period_type === 'weekly' => 'weekly',
                    $instance->period_type === 'monthly' => 'monthly',
                    default => 'on_demand',
                };

                // Must-do alert priority: overdue, rejected, or due today (and not waiting approval)
                $isMustDo = !$isWaitingApproval && ($isOverdue || $isRejected || $isDueToday);

                return [
                    'id' => $instance->id,
                    'period_type' => $instance->period_type,
                    'category' => $category,
                    'status' => (string) $instance->status,
                    'task_date' => $instance->task_date?->toDateString(),
                    'period_start' => $instance->period_start?->toDateString(),
                    'period_end' => $instance->period_end?->toDateString(),
                    'due_at' => $instance->due_at?->toIso8601String(),
                    'due_label' => $instance->due_at ? $instance->due_at->format('M j, H:i') : 'No cutoff',
                    'submission_window_label' => $this->submissionWindowEndsAt($instance)?->format('Y-m-d H:i') ?? 'N/A',
                    'window_closed' => $windowClosed,
                    'is_overdue' => $isOverdue && !$isWaitingApproval,
                    'is_rejected' => $isRejected,
                    'is_due_today' => $isDueToday && !$isWaitingApproval,
                    'is_waiting_approval' => $isWaitingApproval,
                    'is_must_do' => $isMustDo,
                    'is_on_demand' => $isOnDemand,
                    'todo_closed' => $todoClosed,
                    'todo_task_text' => $instance->todoList?->task ?? $linkedTodosByInstanceId->get($instance->id)?->task,
                    'submissions_count' => (int) ($instance->submissions_count ?? 0),
                    'failure_reason' => $instance->failure_reason,
                    'latest_rejection_reason' => $latestSubmission?->rejection_reason,
                    'can_submit' => $canSubmit,
                    'can_direct_submit_no_evidence' => $canDirectSubmitNoEvidence,
                    'can_resubmit_overdue' => $canResubmitOverdue,
                    'template' => $template ? [
                        'id' => $template->id,
                        'title' => $template->title,
                        'description' => $template->description,
                        'guideline' => $template->guideline,
                        'frequency' => $template->frequency,
                        'requires_images' => (bool) $template->requires_images,
                        'requires_table' => (bool) $template->requires_table,
                        'min_images' => $minImages,
                        'max_images' => $maxImages,
                        'image_remark_required' => (bool) $template->image_remark_required,
                        'group_name' => $template->group?->name ?? 'No KPI Group',
                    ] : null,
                    'approvers' => [
                        'first' => $instance->assignment?->firstApprover?->name,
                        'final' => $instance->assignment?->finalApprover?->name,
                    ],
                ];
            })
            ->values();

        $mustDoSummary = [
            'total' => $openTasks->where('is_must_do', true)->count(),
            'overdue' => $openTasks->where('is_overdue', true)->count(),
            'rejected' => $openTasks->where('is_rejected', true)->count(),
            'due_today' => $openTasks->where('is_due_today', true)->count(),
            'waiting' => $openTasks->where('is_waiting_approval', true)->count(),
        ];

        return Inertia::render('Kpi/MyTasks', [
            'selectedMonth' => $selectedMonth,
            'monthOptions' => $this->monthOptions(),
            'selectedUserId' => $targetUserId,
            'authUserId' => (int) $authUser->id,
            'isSuperAdmin' => $isSuperAdmin,
            'canModify' => $canModify,
            'employeeOptions' => $employeeOptions,
            'tasks' => $openTasks->all(),
            'mustDoSummary' => $mustDoSummary,
        ]);
    }

    public function submit(
        Request $request,
        KpiTaskInstance $instance,
        KpiSubmissionImageResizer $resizer
    ): RedirectResponse {
        $authUser = Auth::user();
        $isSuperAdmin = Gate::allows('isSuperAdmin');
        $isResubmission = $request->boolean('is_resubmission', false);

        if (!$isSuperAdmin && (int) $instance->user_id !== (int) $authUser->id) {
            abort(403, 'You can only submit your own KPI tasks.');
        }

        if ($isResubmission && !$isSuperAdmin) {
            abort(403, 'Only Super Admin can resubmit overdue tasks.');
        }

        $instance->load(['template.group', 'assignment', 'todoList.status']);

        $allowClosedWindow = $isResubmission || $this->isOnDemandInstance($instance);
        if ($allowClosedWindow) {
            if ($this->isOnDemandInstance($instance) && !$isSuperAdmin) {
                $this->ensureSubmissionAllowed($instance, true);
            } elseif ($isResubmission) {
                if (!$instance->due_at || !Carbon::parse($instance->due_at)->lt(now())) {
                    throw ValidationException::withMessages([
                        'task' => 'This task is not overdue yet.',
                    ]);
                }
                $this->ensureSubmissionAllowed($instance, true);
            } else {
                $this->ensureSubmissionAllowed($instance, true);
            }
        } else {
            $this->ensureSubmissionAllowed($instance, false);
        }

        $template = $instance->template;
        $employeeRemark = trim((string) $request->input('employee_remark', ''));

        $photos = $request->file('photos', []);
        if (!is_array($photos)) {
            $photos = $photos ? [$photos] : [];
        }
        $photoTitles = $request->input('photo_titles', []);
        $photoRemarks = $request->input('photo_remarks', []);

        if ($template->requires_images) {
            $request->validate([
                'employee_remark' => ['nullable', 'string', 'max:2000'],
                'photos' => ['array', 'max:20'],
                'photos.*' => ['image', 'max:10240'],
            ]);

            $photoCount = count($photos);
            $requiredImageCount = $instance->required_image_count !== null
                ? (int) $instance->required_image_count
                : null;
            $minImages = $requiredImageCount ?? (int) ($template->min_images ?? 0);
            $maxImages = $requiredImageCount ?? ($template->max_images !== null ? (int) $template->max_images : null);

            if ($photoCount < $minImages) {
                throw ValidationException::withMessages([
                    'photos' => "Upload at least {$minImages} photo(s) for this task.",
                ]);
            }

            if ($maxImages !== null && $photoCount > $maxImages) {
                throw ValidationException::withMessages([
                    'photos' => "This task allows a maximum of {$maxImages} photo(s).",
                ]);
            }

            foreach ($photos as $index => $photo) {
                if (!$photo instanceof UploadedFile) {
                    continue;
                }

                if (!$this->isSupportedForResizing($photo)) {
                    throw ValidationException::withMessages([
                        "photos.{$index}" => $this->unsupportedImageMessage($photo),
                    ]);
                }

                $title = trim((string) ($photoTitles[$index] ?? ''));
                $remark = trim((string) ($photoRemarks[$index] ?? ''));

                if ($title === '') {
                    throw ValidationException::withMessages([
                        "photo_titles.{$index}" => 'Each photo needs an action title.',
                    ]);
                }

                if ($template->image_remark_required && $remark === '') {
                    throw ValidationException::withMessages([
                        "photo_remarks.{$index}" => 'Remark is required for each photo on this task.',
                    ]);
                }
            }
        } else {
            $request->validate([
                'employee_remark' => ['nullable', 'string', 'max:2000'],
            ]);
        }

        $storedPaths = [];

        try {
            foreach ($photos as $index => $photo) {
                if ($photo instanceof UploadedFile) {
                    $storedPaths[$index] = $resizer->store($photo, 900);
                }
            }

            DB::transaction(function () use ($instance, $storedPaths, $photos, $photoTitles, $photoRemarks, $employeeRemark): void {
                // Enforce single-submitter lock across all associated staff for the same Todo task
                if ($instance->todo_list_id !== null) {
                    $alreadySubmittedSibling = KpiTaskInstance::query()
                        ->where('todo_list_id', $instance->todo_list_id)
                        ->with('user:id,name')
                        ->lockForUpdate()
                        ->get()
                        ->first(fn (KpiTaskInstance $inst) => in_array(
                            $inst->status,
                            ['waiting_first_approval', 'waiting_final_approval', 'passed', 'failed_late', 'failed_missed'],
                            true
                        ));

                    if ($alreadySubmittedSibling) {
                        $byName = $alreadySubmittedSibling->user?->name ?? 'another staff member';
                        throw ValidationException::withMessages([
                            'task' => "This Todo task has already been submitted by {$byName}. Duplicate submission is not allowed.",
                        ]);
                    }
                } else {
                    $freshInstance = KpiTaskInstance::query()->whereKey($instance->id)->lockForUpdate()->firstOrFail();
                    if (!in_array($freshInstance->status, ['pending', 'rejected'], true)) {
                        throw ValidationException::withMessages([
                            'task' => 'This task has already been submitted.',
                        ]);
                    }
                }

                $submittedAt = now();
                $sequence = (int) $instance->submissions()->max('sequence') + 1;

                $submission = KpiTaskSubmission::create([
                    'task_instance_id' => $instance->id,
                    'submitted_by_user_id' => Auth::id(),
                    'submitted_at' => $submittedAt,
                    'is_late' => $instance->due_at ? $submittedAt->gt($instance->due_at) : false,
                    'sequence' => $sequence,
                    'status' => 'submitted',
                    'employee_remark' => $employeeRemark !== '' ? $employeeRemark : null,
                ]);

                foreach ($photos as $index => $photo) {
                    $path = $storedPaths[$index] ?? null;
                    if ($path === null) {
                        continue;
                    }

                    $submission->images()->create([
                        'image_path' => $path,
                        'title' => trim((string) ($photoTitles[$index] ?? '')) ?: null,
                        'remark' => trim((string) ($photoRemarks[$index] ?? '')) ?: null,
                        'sort_order' => $index + 1,
                    ]);
                }

                $firstApproverId = $instance->assignment?->first_approver_user_id;
                $finalApproverId = $instance->assignment?->final_approver_user_id;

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

                $instance->update([
                    'submitted_at' => $submittedAt,
                    'status' => 'waiting_first_approval',
                    'is_on_time' => $instance->due_at ? $submittedAt->lte($instance->due_at) : true,
                    'failure_reason' => null,
                ]);

                $this->createLinkedUserSubmissions($instance, $submission);
            });
        } catch (\Throwable $exception) {
            foreach ($storedPaths as $path) {
                Storage::disk('public')->delete($path);
            }

            throw $exception;
        }

        return redirect()->back()->with(
            'success',
            $isResubmission
                ? ($template->title ?? 'Task') . ' resubmitted for approval by Super Admin.'
                : ($template->title ?? 'Task') . ' submitted for approval.'
        );
    }

    protected function ensureSubmissionAllowed(KpiTaskInstance $instance, bool $allowClosedWindow): void
    {
        if (!$this->isTodoTaskClosed($instance)) {
            throw ValidationException::withMessages([
                'task' => 'Please close the related Todo task first before submitting this KPI instance.',
            ]);
        }

        if (!$instance->template) {
            throw ValidationException::withMessages([
                'task' => 'Task template is missing.',
            ]);
        }

        if ($instance->template->requires_table) {
            throw ValidationException::withMessages([
                'task' => 'This task requires table evidence and cannot be submitted yet.',
            ]);
        }

        if ($this->isFinalized($instance)) {
            throw ValidationException::withMessages([
                'task' => 'This task is already finalized.',
            ]);
        }

        if (!$allowClosedWindow && $this->submissionWindowClosed($instance)) {
            throw ValidationException::withMessages([
                'task' => 'The submission window for this task is already closed.',
            ]);
        }

        if (!in_array($instance->status, ['pending', 'rejected'], true)) {
            throw ValidationException::withMessages([
                'task' => 'This task is already waiting for approval.',
            ]);
        }
    }

    protected function createLinkedUserSubmissions(KpiTaskInstance $mainInstance, KpiTaskSubmission $mainSubmission): void
    {
        if ($mainInstance->todo_list_id === null) {
            return;
        }

        $mainSubmission->loadMissing('images');

        KpiTaskInstance::query()
            ->where('todo_list_id', $mainInstance->todo_list_id)
            ->whereKeyNot($mainInstance->id)
            ->with('assignment')
            ->lockForUpdate()
            ->get()
            ->each(function (KpiTaskInstance $linkedInstance) use ($mainSubmission): void {
                if ($this->isFinalized($linkedInstance) || !in_array($linkedInstance->status, ['pending', 'rejected'], true)) {
                    return;
                }

                $submittedAt = $mainSubmission->submitted_at;
                $sequence = (int) $linkedInstance->submissions()->max('sequence') + 1;
                $linkedSubmission = KpiTaskSubmission::create([
                    'task_instance_id' => $linkedInstance->id,
                    'submitted_by_user_id' => $mainSubmission->submitted_by_user_id,
                    'submitted_at' => $submittedAt,
                    'is_late' => $linkedInstance->due_at ? $submittedAt->gt($linkedInstance->due_at) : false,
                    'sequence' => $sequence,
                    'status' => 'submitted',
                    'employee_remark' => $mainSubmission->employee_remark,
                ]);

                foreach ($mainSubmission->images as $image) {
                    $linkedSubmission->images()->create([
                        'image_path' => $image->image_path,
                        'title' => $image->title,
                        'remark' => $image->remark,
                        'sort_order' => $image->sort_order,
                    ]);
                }

                $linkedFirstApproverId = $linkedInstance->assignment?->first_approver_user_id;
                $linkedFinalApproverId = $linkedInstance->assignment?->final_approver_user_id;

                $linkedSubmission->approvalSteps()->create([
                    'step_order' => 1,
                    'approver_user_id' => $linkedFirstApproverId,
                    'role_label' => 'First Approver',
                    'status' => 'pending',
                ]);

                if ($linkedFinalApproverId && (int) $linkedFinalApproverId !== (int) $linkedFirstApproverId) {
                    $linkedSubmission->approvalSteps()->create([
                        'step_order' => 2,
                        'approver_user_id' => $linkedFinalApproverId,
                        'role_label' => 'Final Approver',
                        'status' => 'pending',
                    ]);
                }

                $linkedInstance->update([
                    'submitted_at' => $submittedAt,
                    'status' => 'waiting_first_approval',
                    'is_on_time' => $linkedInstance->due_at ? $submittedAt->lte($linkedInstance->due_at) : true,
                    'failure_reason' => null,
                ]);
            });
    }

    protected function isTodoTaskClosed(KpiTaskInstance $instance, ?Collection $linkedTodosByInstanceId = null): bool
    {
        $todoTask = $instance->relationLoaded('todoList')
            ? $instance->todoList
            : ($instance->todo_list_id ? TodoList::with('status')->find($instance->todo_list_id) : null);

        if (!$todoTask && $instance->id && $this->isOnDemandInstance($instance)) {
            $todoTask = $linkedTodosByInstanceId
                ? $linkedTodosByInstanceId->get($instance->id)
                : TodoList::with('status')->where('kpi_task_instance_id', $instance->id)->first();
        }

        if (!$todoTask) {
            return true;
        }

        return $todoTask->isClosed();
    }

    protected function isOnDemandInstance(KpiTaskInstance $instance): bool
    {
        return in_array($instance->period_type, ['on_demand', 'todo_on_demand'], true);
    }

    protected function isFinalized(KpiTaskInstance $instance): bool
    {
        return in_array($instance->status, ['passed', 'failed_late', 'failed_missed', 'excluded'], true);
    }

    protected function submissionWindowClosed(KpiTaskInstance $instance): bool
    {
        $windowEnd = $this->submissionWindowEndsAt($instance);

        return $windowEnd ? now()->gt($windowEnd) : false;
    }

    protected function submissionWindowEndsAt(KpiTaskInstance $instance): ?Carbon
    {
        if ($this->isPreviousMonthInstance($instance)) {
            return now()->copy()->endOfMonth();
        }

        return match ($instance->period_type) {
            'daily' => $instance->task_date ? Carbon::parse($instance->task_date)->endOfDay() : null,
            default => $instance->period_end ? Carbon::parse($instance->period_end)->endOfDay() : null,
        };
    }

    protected function isPreviousMonthInstance(KpiTaskInstance $instance): bool
    {
        $anchor = match ($instance->period_type) {
            'daily' => $instance->task_date,
            default => $instance->period_end ?? $instance->period_start,
        };

        if (!$anchor) {
            return false;
        }

        $previousMonth = now()->copy()->subMonth()->startOfMonth();

        return Carbon::parse($anchor)->format('Y-m') === $previousMonth->format('Y-m');
    }

    protected function allowedMonthValues(): array
    {
        return [
            now()->format('Y-m'),
            now()->copy()->subMonth()->format('Y-m'),
        ];
    }

    protected function monthOptions(): array
    {
        $current = now()->startOfMonth();
        $previous = now()->copy()->subMonth()->startOfMonth();

        return [
            ['value' => $current->format('Y-m'), 'label' => $current->format('F Y')],
            ['value' => $previous->format('Y-m'), 'label' => $previous->format('F Y')],
        ];
    }

    protected function isSupportedForResizing(UploadedFile $photo): bool
    {
        $realPath = $photo->getRealPath();
        $binary = $realPath ? @file_get_contents($realPath) : false;

        if ($binary === false) {
            return false;
        }

        $info = @getimagesizefromstring($binary);

        if (!$info || !isset($info[2])) {
            return false;
        }

        return in_array((int) $info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true);
    }

    protected function unsupportedImageMessage(UploadedFile $photo): string
    {
        $extension = Str::lower((string) $photo->getClientOriginalExtension());

        if (in_array($extension, ['heic', 'heif'], true)) {
            return 'HEIC/HEIF photos are not supported yet. Please convert to JPG or PNG first.';
        }

        return 'This image format is not supported. Please use JPG, PNG, or WEBP.';
    }
}
