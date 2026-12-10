<?php

namespace App\Http\Controllers\Todo;

use App\Helpers\WorkingHoursHelper;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\TaskComment;
use App\Models\TodoCategory;
use App\Models\TodoDueTime;
use App\Models\TodoList;
use App\Models\TodoPriority;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\Kpi\KpiTaskSubmissionImage;
use App\Models\TaskNotification;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Todo\TodoDashboardService;
use App\Services\Todo\TodoTaskService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;

class TodoListController extends Controller
{
    public function dashboard(Request $request): Response
    {
        $user = Auth::user();

        $withRelations = [
            'assignedUser.department',
            'assignedUser.officePosition',
            'createdByUser.department',
            'createdByUser.branch',
            'createdByUser.officePosition',
            'requestedByBranch',
            'department',
            'status',
            'dueTime.category',
            'dueTime.priority',
            'comments.user.department',
            'closedByUser.department',
            'kpiTaskInstance.user',
            'kpiTaskInstances.user.department',
            'kpiTaskInstances.template',
            'kpiTaskInstances.group',
            'references',
            'creationRule',
        ];

        $routeRegistry = app(\App\Services\Todo\TodoReferenceRouteRegistry::class);

        // Active tasks
        $todoLists = TodoList::with($withRelations)
            ->whereNull('deleted_at')
            ->orderBy('created_at', 'desc')
            ->get()
            ->each(function (TodoList $t) use ($routeRegistry) {
                $t->setAttribute('reference_detail_url', $routeRegistry->resolveDetailUrl($t));
            });

        // Archived tasks
        $archivedTasks = TodoList::onlyTrashed()
            ->with($withRelations)
            ->orderBy('deleted_at', 'desc')
            ->get()
            ->each(function (TodoList $t) use ($routeRegistry) {
                $t->setAttribute('reference_detail_url', $routeRegistry->resolveDetailUrl($t));
            });

        // Master datasets
        $dueTimes = TodoDueTime::with(['category', 'priority', 'kpiGroup', 'kpiTemplate'])->get();
        $statuses = TodoStatus::all();
        $branches = Branch::orderBy('name')->get();
        $departments = Department::orderBy('name')->get();

        $itAdminDepartments = $departments->filter(function ($dept) {
            $name = strtolower($dept->name);
            return str_contains($name, 'it') || str_contains($name, 'admin');
        })->values();

        if ($itAdminDepartments->isEmpty()) {
            $itAdminDepartments = $departments;
        }

        $users = User::query()
            ->where('suspended', false)
            ->with(['officePosition:id,name', 'department:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'branch_id', 'office_position_id']);

        $formattedDueTimes = $dueTimes->map(function ($dueTime) {
            return [
                'id' => $dueTime->id,
                'name' => ($dueTime->category ? $dueTime->category->name : 'N/A') . ' (' . ($dueTime->priority ? $dueTime->priority->level : 'N/A') . ') - ' . $dueTime->duration . ' Hours',
                'duration' => $dueTime->duration,
                'department_id' => $dueTime->category?->department_id,
            ];
        });

        // Top Performers Leaderboard
        $closedTasks = TodoList::with(['closedByUser.department'])
            ->whereNotNull('closed_by_user_id')
            ->get();

        $performersMap = [];
        foreach ($closedTasks as $cTask) {
            $cUser = $cTask->closedByUser;
            if (!$cUser) continue;
            $uId = $cUser->id;
            if (!isset($performersMap[$uId])) {
                $performersMap[$uId] = [
                    'id' => $uId,
                    'name' => $cUser->name,
                    'email' => $cUser->email,
                    'department' => $cUser->department?->name ?? 'General',
                    'completed_count' => 0,
                ];
            }
            $performersMap[$uId]['completed_count']++;
        }

        $topPerformers = array_values($performersMap);
        usort($topPerformers, fn($a, $b) => $b['completed_count'] - $a['completed_count']);

        $filterMonth = $request->query('filterMonth', '');
        $filterDepartmentId = $request->query('filterDepartmentId', '');

        // Extract available months with tasks for month filtering
        $monthCounts = [];
        foreach ($todoLists as $task) {
            $dateVal = $task->due_date ?? $task->created_at;
            if ($dateVal) {
                $mKey = Carbon::parse($dateVal)->format('Y-m');
                $monthCounts[$mKey] = ($monthCounts[$mKey] ?? 0) + 1;
            }
        }
        krsort($monthCounts);
        $monthsWithTasks = [];
        foreach ($monthCounts as $mKey => $count) {
            try {
                $mDate = Carbon::parse($mKey . '-01')->startOfMonth();
                $monthsWithTasks[] = [
                    'value' => $mKey,
                    'label' => $mDate->format('F Y'),
                    'count' => $count,
                ];
            } catch (\Throwable $e) {
                continue;
            }
        }

        return Inertia::render('Todo/Dashboard', [
            'todoLists' => $todoLists,
            'archivedTasks' => $archivedTasks,
            'dueTimes' => $dueTimes,
            'formattedDueTimes' => $formattedDueTimes,
            'statuses' => $statuses,
            'branches' => $branches,
            'departments' => $departments,
            'categories' => TodoCategory::orderBy('name')->get(),
            'priorities' => TodoPriority::orderBy('rank')->get(),
            'itAdminDepartments' => $itAdminDepartments,
            'users' => $users,
            'userBranchId' => $user->branch_id ?? null,
            'topPerformers' => $topPerformers,
            'monthsWithTasks' => $monthsWithTasks,
            'filters' => [
                'filterMonth' => $filterMonth,
                'filterDepartmentId' => $filterDepartmentId,
            ],
        ]);
    }

    public function index(Request $request): Response
    {
        $user = Auth::user();

        // Filters & options
        $filterBranchId = $request->query('filterBranchId', '');
        $filterDepartmentId = $request->query('filterDepartmentId', '');
        $selectedStatusIds = $request->query('selectedStatusIds');
        if (is_string($selectedStatusIds)) {
            $selectedStatusIds = array_filter(explode(',', $selectedStatusIds));
        } elseif (!is_array($selectedStatusIds)) {
            $selectedStatusIds = [];
        }
        $selectedStatusIds = array_map('intval', $selectedStatusIds);

        $sortBy = $request->query('sortBy', 'due_date');
        $selectedMonth = $request->query('selectedMonth', now()->format('Y-m'));
        $viewMode = $request->query('viewMode', 'calendar'); // 'list' or 'calendar'
        $viewStyle = $request->query('viewStyle', 'card'); // 'card' or 'table'

        $dueTimes = TodoDueTime::with(['category', 'priority'])->get();
        $statuses = TodoStatus::all();
        $branches = Branch::orderBy('name')->get();
        $departments = Department::orderBy('name')->get();

        // Filter departments containing 'IT' or 'Admin' in their name for task assignment selection
        $itAdminDepartments = $departments->filter(function ($dept) {
            $name = strtolower($dept->name);
            return str_contains($name, 'it') || str_contains($name, 'admin');
        })->values();

        if ($itAdminDepartments->isEmpty()) {
            $itAdminDepartments = $departments;
        }

        $users = User::query()
            ->where('suspended', false)
            ->with(['officePosition:id,name', 'department:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'branch_id', 'office_position_id']);

        // Build active tasks query
        $activeQuery = TodoList::query()
            ->with([
                'dueTime.category',
                'dueTime.priority',
                'status',
                'assignedUser.department',
                'assignedUser.officePosition',
                'createdByUser.department',
                'createdByUser.branch',
                'createdByUser.officePosition',
                'department',
                'requestedByBranch',
                'comments.user.department',
                'kpiTaskInstance.user',
                'kpiTaskInstances.user.department',
                'kpiTaskInstances.template',
                'kpiTaskInstances.group',
                'references',
                'creationRule',
            ]);

        if ($filterBranchId) {
            $activeQuery->where('requested_by_branch_id', $filterBranchId);
        }
        if ($filterDepartmentId) {
            $activeQuery->where('requested_by_department_id', $filterDepartmentId);
        }
        if (!empty($selectedStatusIds)) {
            $activeQuery->whereIn('todo_status_id', $selectedStatusIds);
        }

        switch ($sortBy) {
            case 'created_at':
                $activeQuery->orderBy('created_at', 'desc');
                break;
            case 'priority':
                $activeQuery->join('todo_due_times', 'todo_lists.todo_due_time_id', '=', 'todo_due_times.id')
                    ->join('todo_priorities', 'todo_due_times.todo_priority_id', '=', 'todo_priorities.id')
                    ->orderBy('todo_priorities.rank', 'asc')
                    ->select('todo_lists.*');
                break;
            case 'due_date':
            default:
                $activeQuery->orderBy('due_date', 'asc');
                break;
        }

        $routeRegistry = app(\App\Services\Todo\TodoReferenceRouteRegistry::class);

        $todoLists = $activeQuery->get()->each(function (TodoList $t) use ($routeRegistry) {
            $t->setAttribute('reference_detail_url', $routeRegistry->resolveDetailUrl($t));
        });

        // Archived tasks
        $archivedTasks = TodoList::onlyTrashed()
            ->with([
                'dueTime.category',
                'dueTime.priority',
                'status',
                'assignedUser.department',
                'assignedUser.officePosition',
                'createdByUser.department',
                'createdByUser.branch',
                'createdByUser.officePosition',
                'department',
                'requestedByBranch',
                'comments.user.department',
            ])
            ->get();

        // Calendar tasks for selectedMonth
        try {
            $monthDate = Carbon::parse($selectedMonth . '-01')->startOfMonth();
        } catch (\Throwable $e) {
            $selectedMonth = now()->format('Y-m');
            $monthDate = now()->startOfMonth();
        }

        $startDate = $monthDate->copy()->startOfMonth()->startOfDay();
        $endDate = $monthDate->copy()->endOfMonth()->endOfDay();

        $calendarQuery = TodoList::query()
            ->with([
                'dueTime.category',
                'dueTime.priority',
                'status',
                'assignedUser.department',
                'assignedUser.officePosition',
                'createdByUser.department',
                'createdByUser.branch',
                'createdByUser.officePosition',
                'department',
                'requestedByBranch',
                'comments.user.department',
            ])
            ->whereDate('due_date', '>=', $startDate->toDateString())
            ->whereDate('due_date', '<=', $endDate->toDateString())
            ->whereNull('deleted_at');

        if ($filterBranchId) {
            $calendarQuery->where('requested_by_branch_id', $filterBranchId);
        }
        if ($filterDepartmentId) {
            $calendarQuery->where('requested_by_department_id', $filterDepartmentId);
        }
        if (!empty($selectedStatusIds)) {
            $calendarQuery->whereIn('todo_status_id', $selectedStatusIds);
        }

        $rawCalendarTasks = $calendarQuery->get();

        $calendarTasks = [];
        foreach ($rawCalendarTasks as $task) {
            if (!$task->due_date) {
                continue;
            }
            $dateKey = Carbon::parse($task->due_date)->format('Y-m-d');
            $categoryId = (int) ($task->dueTime?->category?->id ?? 0);
            $categoryName = $task->dueTime?->category?->name ?? 'Uncategorized';

            if (!isset($calendarTasks[$dateKey])) {
                $calendarTasks[$dateKey] = [];
            }

            if (!isset($calendarTasks[$dateKey][$categoryId])) {
                $calendarTasks[$dateKey][$categoryId] = [
                    'categoryId' => $categoryId,
                    'name' => $categoryName,
                    'count' => 0,
                    'tasks' => [],
                ];
            }

            $calendarTasks[$dateKey][$categoryId]['count']++;
            $calendarTasks[$dateKey][$categoryId]['tasks'][] = $task;
        }

        // Months with tasks for month switcher
        $unsuccessfulQuery = TodoList::whereNull('deleted_at');
        if ($filterBranchId) {
            $unsuccessfulQuery->where('requested_by_branch_id', $filterBranchId);
        }
        if ($filterDepartmentId) {
            $unsuccessfulQuery->where('requested_by_department_id', $filterDepartmentId);
        }
        if (!empty($selectedStatusIds)) {
            $unsuccessfulQuery->whereIn('todo_status_id', $selectedStatusIds);
        }

        $monthCounts = [];
        foreach ($unsuccessfulQuery->get() as $task) {
            if (!$task->due_date) {
                continue;
            }
            $mKey = Carbon::parse($task->due_date)->format('Y-m');
            if (!isset($monthCounts[$mKey])) {
                $monthCounts[$mKey] = 0;
            }
            $monthCounts[$mKey]++;
        }
        krsort($monthCounts);

        $monthsWithTasks = [];
        foreach ($monthCounts as $mKey => $count) {
            try {
                $mDate = Carbon::parse($mKey . '-01')->startOfMonth();
                $monthsWithTasks[] = [
                    'value' => $mKey,
                    'label' => $mDate->format('F Y'),
                    'count' => $count,
                ];
            } catch (\Throwable $e) {
                continue;
            }
        }

        // Formatted due times options for select dropdown
        $formattedDueTimes = $dueTimes->map(fn($dt) => [
            'id' => $dt->id,
            'name' => ($dt->category->name ?? 'N/A') . ' - ' . ($dt->priority->level ?? 'N/A') . ' (' . $dt->duration . 'h)',
            'duration' => $dt->duration,
            'department_id' => $dt->category?->department_id,
        ])->values()->all();

        return Inertia::render('Todo/TaskList', [
            'todoLists' => $todoLists,
            'archivedTasks' => $archivedTasks,
            'dueTimes' => $dueTimes,
            'formattedDueTimes' => $formattedDueTimes,
            'statuses' => $statuses,
            'branches' => $branches,
            'departments' => $departments,
            'categories' => TodoCategory::orderBy('name')->get(),
            'itAdminDepartments' => $itAdminDepartments,
            'users' => $users,
            'calendarTasks' => $calendarTasks,
            'monthsWithTasks' => $monthsWithTasks,
            'userBranchId' => $user?->branch_id,
            'userDepartmentId' => $user?->department_id,
            'filters' => [
                'filterBranchId' => $filterBranchId,
                'filterDepartmentId' => $filterDepartmentId,
                'selectedStatusIds' => $selectedStatusIds,
                'sortBy' => $sortBy,
                'selectedMonth' => $selectedMonth,
                'viewMode' => $viewMode,
                'viewStyle' => $viewStyle,
            ],
        ]);
    }

    public function options(): \Illuminate\Http\JsonResponse
    {
        $dueTimes = TodoDueTime::with(['category', 'priority'])->get();
        $branches = Branch::orderBy('name')->get();
        $departments = Department::orderBy('name')->get();
        $categories = TodoCategory::all();
        $users = User::query()
            ->where('suspended', false)
            ->with(['officePosition:id,name', 'department:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'branch_id', 'office_position_id']);

        $itAdminDepartments = $departments->filter(function ($dept) {
            $name = strtolower($dept->name);
            return str_contains($name, 'it') || str_contains($name, 'admin');
        })->values();

        if ($itAdminDepartments->isEmpty()) {
            $itAdminDepartments = $departments;
        }

        return response()->json([
            'dueTimes' => $dueTimes,
            'branches' => $branches,
            'departments' => $departments,
            'categories' => $categories,
            'users' => $users,
            'itAdminDepartments' => $itAdminDepartments,
        ]);
    }

    public function mobileDashboard(Request $request, TodoDashboardService $dashboardService): JsonResponse
    {
        $scope = $request->query('scope') === 'department' ? 'department' : 'personal';

        return response()->json(
            $dashboardService->getDashboardPayload($request->user(), null, $scope)
        );
    }

    public function store(
        Request $request,
        \App\Services\Todo\TodoTaskService $taskService,
        TodoDashboardService $dashboardService
    ) {
        $isMobileApi = $request->is('api/v1/mobile/*');

        $validated = $request->validate([
            'selectedDueTimeId' => ['nullable', 'exists:todo_due_times,id'],
            'todo_due_time_id' => ['nullable', 'exists:todo_due_times,id'],
            'task' => ['required', 'string', 'max:1000'],
            'description' => ['nullable', 'string', 'max:2000'],
            'todo_priority_id' => ['nullable', 'integer', 'exists:todo_priorities,id'],
            'estimated_minutes' => ['nullable', 'integer', 'min:0', 'max:525600'],
            'assignedUserId' => ['nullable', 'exists:users,id'],
            'assigned_user_id' => ['nullable', 'exists:users,id'],
            'requestedByBranchId' => ['nullable', 'exists:branches,id'],
            'requested_by_branch_id' => ['nullable', 'exists:branches,id'],
            'requestedByDepartmentId' => ['nullable', 'exists:departments,id'],
            'requested_by_department_id' => ['nullable', 'exists:departments,id'],
            'dueDate' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            'reference_type' => ['nullable', 'string', 'max:255'],
            'reference_id' => ['nullable'],
            'module' => ['nullable', 'string', 'max:100'],
            'reason' => ['nullable', 'string', 'max:2000'],
            'action_type' => ['nullable', 'string', 'max:100'],
        ]);

        return DB::transaction(function () use ($validated, $request, $taskService, $dashboardService, $isMobileApi) {
            $user = $request->user() ?? Auth::user();
            $tz = config('app.timezone', 'Asia/Yangon');

            $dueTimeId = $validated['selectedDueTimeId'] ?? $validated['todo_due_time_id'] ?? null;
            if (!$dueTimeId && !empty($validated['todo_priority_id'])) {
                $dueTimeId = TodoDueTime::where('todo_priority_id', $validated['todo_priority_id'])->value('id');
            }

            $branchId = $validated['requestedByBranchId'] ?? $validated['requested_by_branch_id'] ?? $user?->branch_id;
            $departmentId = $validated['requestedByDepartmentId']
                ?? $validated['requested_by_department_id']
                ?? $request->input('departmentId')
                ?? $user?->department_id;
            $assignedUserId = $validated['assignedUserId']
                ?? $validated['assigned_user_id']
                ?? ($isMobileApi ? $user?->id : null);

            $hasExplicitDueDateKey = array_key_exists('due_date', $validated) || array_key_exists('dueDate', $validated);
            $rawDueDate = $validated['dueDate'] ?? $validated['due_date'] ?? null;
            $hasManualDueDate = !empty($rawDueDate);
            $dueDate = $hasManualDueDate
                ? Carbon::parse($rawDueDate, $tz)->format('Y-m-d H:i:s')
                : null;

            // Prevent rapid duplicate task submission within 5 seconds
            $duplicateCheck = TodoList::where('created_by_user_id', $user?->id)
                ->where('task', trim($validated['task']))
                ->where('created_at', '>=', now()->subSeconds(5))
                ->first();

            if ($duplicateCheck) {
                if ($isMobileApi) {
                    $duplicateCheck->load([
                        'status',
                        'priority',
                        'dueTime.category',
                        'dueTime.priority',
                        'assignedUser',
                        'createdByUser',
                        'department',
                        'requestedByBranch',
                    ]);
                    $duplicateCheck->loadCount('comments');
                    $now = now()->timezone($tz);

                    return response()->json([
                        'message' => 'Task already created recently.',
                        'task' => $dashboardService->formatTask(
                            $duplicateCheck,
                            $now,
                            $now->copy()->startOfDay(),
                            $now->copy()->endOfDay(),
                            $tz
                        ),
                    ], 200);
                }

                if ($request->wantsJson()) {
                    return response()->json([
                        'success' => true,
                        'message' => 'Task already created recently.',
                        'task' => $duplicateCheck->load([
                            'dueTime.category',
                            'dueTime.priority',
                            'status',
                            'assignedUser.department',
                            'assignedUser.officePosition',
                            'createdByUser.department',
                            'createdByUser.branch',
                            'createdByUser.officePosition',
                            'requestedByBranch',
                            'department',
                            'kpiTaskInstance',
                            'kpiTaskInstances.user',
                        ]),
                    ]);
                }
                return redirect()->back()->with('message', 'Task already created recently.');
            }

            if (!$dueTimeId) {
                $defaultDueTime = TodoDueTime::first();
                $dueTimeId = $defaultDueTime?->id;
            }

            if (!$branchId) {
                $defaultBranch = Branch::first();
                $branchId = $defaultBranch?->id;
            }

            $task = $taskService->createTask([
                'selected_due_time_id' => $dueTimeId,
                'todo_due_time_id' => $dueTimeId,
                'task' => trim($validated['task']),
                'assigned_user_id' => $assignedUserId,
                'requested_by_branch_id' => $branchId,
                'requested_by_department_id' => $departmentId,
                'due_date' => $dueDate,
            ], $user);

            // Apply optional Smart Dashboard fields
            $extraUpdates = [];
            if (array_key_exists('description', $validated)) {
                $extraUpdates['description'] = $validated['description'];
            }
            if (array_key_exists('todo_priority_id', $validated)) {
                $extraUpdates['todo_priority_id'] = $validated['todo_priority_id'];
            }
            if (array_key_exists('estimated_minutes', $validated)) {
                $extraUpdates['estimated_minutes'] = $validated['estimated_minutes'];
            }
            if ($hasExplicitDueDateKey && $rawDueDate === null) {
                $extraUpdates['due_date'] = null;
            }
            if (!empty($extraUpdates)) {
                $task->update($extraUpdates);
            }

            $refType = $request->input('reference_type') ?? ($validated['reference_type'] ?? null);
            $refId = $request->input('reference_id') ?? ($validated['reference_id'] ?? null);
            if ($refType && $refId) {
                app(\App\Services\Todo\TodoReferenceService::class)->linkTaskToReference(
                    $task,
                    $refType,
                    $refId,
                    $request->input('reason') ?? ($validated['reason'] ?? $task->task),
                    $request->input('module') ?? ($validated['module'] ?? null),
                    $request->input('action_type') ?? ($validated['action_type'] ?? 'remediation'),
                    $request->input('metadata')
                );
            }

            // Generate On-Demand KPI Instance if configured on the due time
            $dueTime = TodoDueTime::find($task->todo_due_time_id);
            if ($dueTime && $dueTime->generate_kpi_instance && $dueTime->kpi_group_id) {
                $targetUserIds = [];
                if (!empty($dueTime->kpi_assigned_user_ids) && is_array($dueTime->kpi_assigned_user_ids)) {
                    $targetUserIds = array_filter(array_map('intval', $dueTime->kpi_assigned_user_ids));
                } elseif ($dueTime->kpi_assigned_user_id) {
                    $targetUserIds = [(int) $dueTime->kpi_assigned_user_id];
                } elseif ($task->assigned_user_id) {
                    $targetUserIds = [(int) $task->assigned_user_id];
                }

                $uniqueTargetUserIds = array_unique($targetUserIds);

                // Manual due date skips office-hours SLA calculation; Auto SLA calculates via WorkingHoursHelper
                $dueDateObj = $hasManualDueDate
                    ? Carbon::parse($dueDate, $tz)
                    : ($task->due_date
                        ? Carbon::parse($task->due_date, $tz)
                        : WorkingHoursHelper::calculateDueDate($dueTime->duration ?? 24, null, $uniqueTargetUserIds));

                $firstInstanceId = null;

                foreach ($uniqueTargetUserIds as $targetUserId) {
                    // If a responsible person has a holiday (active holiday or pending/approved request), skip creating instance for him
                    if (WorkingHoursHelper::isUserOnHoliday((int) $targetUserId, $dueDateObj)) {
                        Log::info("Skipping KPI Instance creation for user {$targetUserId} on date {$dueDateObj->toDateString()} due to holiday/request.");
                        continue;
                    }

                    // Create or find task assignment for this user & template to ensure task_assignment_id is linked with approver
                    $approverUserId = $dueTime->kpi_approver_user_id ?: $task->created_by_user_id;

                    $assignment = null;
                    if ($dueTime->kpi_task_template_id) {
                        $assignment = \App\Models\Kpi\KpiTaskAssignment::firstOrCreate(
                            [
                                'task_template_id' => $dueTime->kpi_task_template_id,
                                'user_id' => $targetUserId,
                            ],
                            [
                                'first_approver_user_id' => $approverUserId,
                                'final_approver_user_id' => null,
                                'assignment_source' => 'todo_on_demand',
                                'is_active' => true,
                            ]
                        );

                        // Update approver if specified on due time and different; keep single-step approval (no duplicate final approver)
                        if ($dueTime->kpi_approver_user_id) {
                            $needsUpdate = (int) $assignment->first_approver_user_id !== (int) $dueTime->kpi_approver_user_id
                                || (
                                    $assignment->final_approver_user_id !== null
                                    && (
                                        $assignment->assignment_source === 'todo_on_demand'
                                        || (int) $assignment->final_approver_user_id === (int) $dueTime->kpi_approver_user_id
                                    )
                                );

                            if ($needsUpdate) {
                                $assignment->update([
                                    'first_approver_user_id' => $dueTime->kpi_approver_user_id,
                                    'final_approver_user_id' => null,
                                ]);
                            }
                        }
                    }

                    $periodStart = \Carbon\Carbon::now()->toDateString();
                    $periodEnd = $dueDateObj->toDateString();

                    $existingCount = \App\Models\Kpi\KpiTaskInstance::where('task_assignment_id', $assignment?->id)
                        ->where('period_type', 'todo_on_demand')
                        ->whereDate('period_start', $periodStart)
                        ->whereDate('period_end', $periodEnd)
                        ->count();

                    $periodIndex = $existingCount + 1;

                    $kpiInstance = \App\Models\Kpi\KpiTaskInstance::create([
                        'task_assignment_id' => $assignment?->id,
                        'task_template_id' => $dueTime->kpi_task_template_id,
                        'kpi_group_id' => $dueTime->kpi_group_id,
                        'user_id' => $targetUserId,
                        'task_date' => $dueDateObj->toDateString(),
                        'due_at' => $dueDateObj,
                        'status' => 'pending',
                        'is_on_time' => true,
                        'period_type' => 'todo_on_demand',
                        'period_start' => $periodStart,
                        'period_end' => $periodEnd,
                        'period_index' => $periodIndex,
                        'todo_list_id' => $task->id,
                    ]);

                    if (!$firstInstanceId) {
                        $firstInstanceId = $kpiInstance->id;
                    }
                }

                if ($firstInstanceId) {
                    $task->update([
                        'kpi_task_instance_id' => $firstInstanceId,
                        'due_date' => $dueDateObj->format('Y-m-d H:i:s'),
                    ]);
                }
            }

            $createdInstances = \App\Models\Kpi\KpiTaskInstance::with('user')->where('todo_list_id', $task->id)->get();
            $createdCount = $createdInstances->count();

            if ($createdCount > 0) {
                $userNames = $createdInstances->map(fn($i) => $i->user?->name ?? "User #{$i->user_id}")->join(', ');
                $flashMsg = "Todo Task created successfully with {$createdCount} connected KPI Task Instance(s) for {$userNames}.";
            } elseif (isset($dueTime) && $dueTime && $dueTime->generate_kpi_instance) {
                $flashMsg = "Todo Task created. KPI Instance generation skipped (user on holiday or missing KPI settings).";
            } else {
                $flashMsg = "Todo Task created successfully.";
            }

            if ($isMobileApi) {
                $task->load([
                    'status',
                    'priority',
                    'dueTime.category',
                    'dueTime.priority',
                    'assignedUser',
                    'createdByUser',
                    'department',
                    'requestedByBranch',
                ]);
                $task->loadCount('comments');
                $now = now()->timezone($tz);

                return response()->json([
                    'message' => $flashMsg,
                    'task' => $dashboardService->formatTask(
                        $task,
                        $now,
                        $now->copy()->startOfDay(),
                        $now->copy()->endOfDay(),
                        $tz
                    ),
                ], 201);
            }

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => true,
                    'message' => $flashMsg,
                    'task' => $task->load([
                        'dueTime.category',
                        'dueTime.priority',
                        'status',
                        'assignedUser.department',
                        'assignedUser.officePosition',
                        'createdByUser.department',
                        'createdByUser.branch',
                        'createdByUser.officePosition',
                        'requestedByBranch',
                        'department',
                        'kpiTaskInstance',
                        'kpiTaskInstances.user',
                    ]),
                ]);
            }

            return redirect()->back()->with('message', $flashMsg);
        });
    }

    /**
     * One-click complete / reopen (supports undo) with strict TodoListPolicy authorization.
     */
    public function toggleComplete(
        Request $request,
        TodoList $todo,
        TodoDashboardService $dashboardService
    ): JsonResponse {
        $this->authorize('complete', $todo);

        $user = $request->user();
        $isCurrentlyClosed = $todo->closed_at !== null || $todo->isClosed();

        if ($isCurrentlyClosed) {
            $openStatus = TodoStatus::where('status', 'like', '%new%')
                ->orWhere('status', 'like', '%open%')
                ->orWhere('status', 'like', '%progress%')
                ->first();

            $todo->update([
                'closed_at' => null,
                'closed_by_user_id' => null,
                'todo_status_id' => $openStatus ? $openStatus->id : $todo->todo_status_id,
            ]);
        } else {
            $completedStatus = TodoStatus::where('status', 'like', '%complete%')
                ->orWhere('status', 'like', '%done%')
                ->orWhere('status', 'like', '%success%')
                ->first();

            $todo->update([
                'closed_at' => now(),
                'closed_by_user_id' => $user->id,
                'todo_status_id' => $completedStatus ? $completedStatus->id : $todo->todo_status_id,
            ]);

            app(TodoTaskService::class)->notifyDepartmentOnTaskClosed($todo, $user);
        }

        $todo->refresh()->load([
            'status',
            'priority',
            'dueTime.category',
            'dueTime.priority',
            'dueTime.kpiTemplate',
            'kpiTaskInstance.template',
            'kpiTaskInstances.template',
            'assignedUser',
            'createdByUser',
            'department',
            'requestedByBranch',
            'comments' => fn ($q) => $q
                ->where('comment_type', 'action_step')
                ->where('action_status', 'pending'),
        ]);
        $todo->loadCount('comments');

        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);

        return response()->json([
            'message' => $isCurrentlyClosed ? 'Task reopened.' : 'Task completed.',
            'task' => $dashboardService->formatTask(
                $todo,
                $now,
                $now->copy()->startOfDay(),
                $now->copy()->endOfDay(),
                $tz,
                $user
            ),
        ]);
    }

    /**
     * Mobile close-task flow:
     * - Checks KPI template evidence requirements (photo + remark).
     * - Auto-submits uploaded evidence photos + note to the linked KPI Task Instance.
     * - Follows web closeTask workflow: sends a pending close request (Status: Success)
     *   with note to the task requester, or closes directly if self-requested / SuperUser.
     */
    public function mobileCloseTask(
        Request $request,
        TodoList $todo,
        TodoDashboardService $dashboardService
    ): JsonResponse {
        $this->authorize('complete', $todo);

        $user = $request->user();

        $todo->load([
            'status',
            'priority',
            'dueTime.category',
            'dueTime.priority',
            'dueTime.kpiTemplate',
            'kpiTaskInstance.template',
            'kpiTaskInstances.template',
            'assignedUser',
            'createdByUser',
            'department',
            'requestedByBranch',
        ]);

        if ($todo->closed_at !== null || $todo->isClosed()) {
            return response()->json([
                'message' => 'Task is already closed.',
            ], 422);
        }

        $validated = $request->validate([
            'note' => ['nullable', 'string', 'max:2000'],
            'status' => ['nullable', 'string', 'max:50'],
            'images' => ['nullable', 'array'],
            'images.*' => ['image', 'mimes:jpeg,png,jpg,webp', 'max:10240'],
        ]);

        $note = trim((string) ($validated['note'] ?? ''));

        // Resolve linked KPI task instance & template requirements
        $kpiInstance = $todo->kpiTaskInstances->firstWhere('user_id', $user->id)
            ?? $todo->kpiTaskInstance
            ?? $todo->kpiTaskInstances->first();

        $kpiTemplate = $kpiInstance?->template ?? $todo->dueTime?->kpiTemplate;
        $requiresImages = (bool) ($kpiTemplate?->requires_images ?? false);
        $requiredImageCount = $requiresImages
            ? max(1, (int) ($kpiInstance?->required_image_count ?? $kpiTemplate?->min_images ?? 1))
            : 0;
        $imageRemarkRequired = (bool) ($kpiTemplate?->image_remark_required ?? false);

        $uploadedFiles = $request->hasFile('images') ? $request->file('images') : [];

        if ($requiresImages && count($uploadedFiles) < $requiredImageCount) {
            throw ValidationException::withMessages([
                'images' => ["At least {$requiredImageCount} evidence photo(s) are required for the linked KPI task."],
            ]);
        }

        if ($imageRemarkRequired && $note === '') {
            throw ValidationException::withMessages([
                'note' => ['Please enter a note/remark before closing this task.'],
            ]);
        }

        return DB::transaction(function () use (
            $todo,
            $user,
            $note,
            $kpiInstance,
            $kpiTemplate,
            $uploadedFiles,
            $dashboardService
        ) {
            $now = now();
            $kpiSubmitted = false;
            $kpiSubmissionId = null;

            // 1. Auto-submit to linked KPI Task Instance if present and not already approved
            if ($kpiInstance && $kpiInstance->status !== 'approved') {
                $isLate = $kpiInstance->due_at && $now->isAfter($kpiInstance->due_at);

                $submission = KpiTaskSubmission::create([
                    'task_instance_id' => $kpiInstance->id,
                    'submitted_by_user_id' => $user->id,
                    'submitted_at' => $now,
                    'status' => 'submitted',
                    'employee_remark' => $note !== '' ? $note : null,
                    'is_late' => $isLate,
                ]);

                foreach ($uploadedFiles as $idx => $file) {
                    $path = $file->store('kpi_submissions/' . date('Y/m'), 'public');

                    KpiTaskSubmissionImage::create([
                        'task_submission_id' => $submission->id,
                        'image_path' => $path,
                        'title' => $file->getClientOriginalName(),
                        'sort_order' => $idx + 1,
                    ]);
                }

                $kpiInstance->loadMissing('assignment');
                $firstApproverId = $kpiInstance->assignment?->first_approver_user_id
                    ?: $todo->dueTime?->kpi_approver_user_id
                    ?: $todo->created_by_user_id;
                $finalApproverId = $kpiInstance->assignment?->final_approver_user_id;

                if (\Illuminate\Support\Facades\Schema::hasTable('kpi_task_approval_steps') && $firstApproverId) {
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

                $kpiInstance->update([
                    'submitted_at' => $now,
                    'status' => $firstApproverId ? 'waiting_first_approval' : 'pending_approval',
                    'is_on_time' => !$isLate,
                ]);

                $kpiTitle = $kpiTemplate?->title ?? $todo->task;
                TaskNotification::create([
                    'user_id' => $user->id,
                    'type' => 'task_submitted',
                    'title' => 'KPI Task Auto-Submitted',
                    'message' => "Evidence for '{$kpiTitle}' was automatically submitted for approval.",
                    'todo_list_id' => $todo->id,
                    'data' => [
                        'task_instance_id' => $kpiInstance->id,
                        'submission_id' => $submission->id,
                    ],
                ]);

                $kpiSubmitted = true;
                $kpiSubmissionId = $submission->id;
            }

            // 2. Web-aligned Close Task workflow (Status: Success)
            $successStatus = TodoStatus::where('status', 'like', '%success%')->first()
                ?: TodoStatus::where('status', 'like', '%complete%')
                    ->orWhere('status', 'like', '%done%')
                    ->first()
                ?: $this->resolveClosingStatus($todo);

            $pendingStatusComment = TaskComment::where('todo_list_id', $todo->id)
                ->where('comment_type', 'action_step')
                ->where('action_status', 'pending')
                ->where('action_data->type', 'status_change')
                ->latest()
                ->first();

            $isSelfRequested = (int) $todo->created_by_user_id === (int) $user->id;
            $isSuperUser = method_exists($user, 'isSuperUser') && $user->isSuperUser();

            $closed = false;
            $closeRequestSubmitted = false;
            $message = 'Task closed successfully.';

            if ($pendingStatusComment) {
                if ($pendingStatusComment->canUserRespond((int) $user->id)) {
                    $pendingStatusComment->update(['action_status' => 'accepted']);

                    $todo->update([
                        'todo_status_id' => $successStatus ? $successStatus->id : $todo->todo_status_id,
                        'closed_by_user_id' => $user->id,
                        'closed_at' => $now,
                    ]);

                    $notifiedIds = app(TodoTaskService::class)->notifyOnTaskInteraction(
                        $todo,
                        $user,
                        'action_accepted',
                        'Task Closure Approved',
                        "{$user->name} approved the request and closed task \"{$todo->task}\".",
                        $pendingStatusComment->id
                    );

                    app(TodoTaskService::class)->notifyDepartmentOnTaskClosed(
                        $todo,
                        $user,
                        $notifiedIds,
                        $pendingStatusComment->id
                    );

                    $closed = true;
                    $message = 'Closure request approved and task closed.';
                } else {
                    return response()->json([
                        'message' => 'A closure request is already pending approval from the requester.',
                    ], 422);
                }
            } elseif ($isSelfRequested || $isSuperUser) {
                $todo->update([
                    'todo_status_id' => $successStatus ? $successStatus->id : $todo->todo_status_id,
                    'closed_by_user_id' => $user->id,
                    'closed_at' => $now,
                ]);

                if ($note !== '') {
                    TaskComment::create([
                        'todo_list_id' => $todo->id,
                        'user_id' => $user->id,
                        'comment' => $note,
                        'comment_type' => 'normal',
                    ]);
                }

                app(TodoTaskService::class)->notifyDepartmentOnTaskClosed($todo, $user);

                $closed = true;
                $message = $kpiSubmitted
                    ? 'Task closed as Success and KPI evidence submitted.'
                    : 'Task closed as Success.';
            } else {
                // Resolver requesting closure from task requester (matches web closeTask flow)
                $statusName = $successStatus?->status ?? 'Success';
                $commentText = $note !== ''
                    ? $note
                    : "Requested to close task (Target Status: \"{$statusName}\")";

                $comment = TaskComment::create([
                    'todo_list_id' => $todo->id,
                    'user_id' => $user->id,
                    'comment' => $commentText,
                    'comment_type' => 'action_step',
                    'action_status' => 'pending',
                    'action_data' => [
                        'type' => 'status_change',
                        'original_status_id' => $todo->todo_status_id,
                        'new_status_id' => $successStatus?->id,
                        'new_status_name' => $statusName,
                        'is_close_request' => true,
                        'reason' => $note !== '' ? $note : 'Resolver requested task closure for requester approval.',
                        'kpi_submission_id' => $kpiSubmissionId,
                    ],
                ]);

                $this->createNotificationsForComment($comment, $todo);

                $closeRequestSubmitted = true;
                $message = $kpiSubmitted
                    ? 'Close request sent to requester and KPI evidence auto-submitted.'
                    : 'Close request sent to task requester for approval.';
            }

            $todo->refresh()->load([
                'status',
                'priority',
                'dueTime.category',
                'dueTime.priority',
                'dueTime.kpiTemplate',
                'kpiTaskInstance.template',
                'kpiTaskInstances.template',
                'assignedUser',
                'createdByUser',
                'department',
                'requestedByBranch',
                'comments' => fn ($q) => $q
                    ->where('comment_type', 'action_step')
                    ->where('action_status', 'pending'),
            ]);
            $todo->loadCount('comments');

            $tz = config('app.timezone', 'Asia/Yangon');
            $tzNow = now()->timezone($tz);

            return response()->json([
                'message' => $message,
                'closed' => $closed,
                'close_request_submitted' => $closeRequestSubmitted,
                'kpi_submitted' => $kpiSubmitted,
                'task' => $dashboardService->formatTask(
                    $todo,
                    $tzNow,
                    $tzNow->copy()->startOfDay(),
                    $tzNow->copy()->endOfDay(),
                    $tz,
                    $user
                ),
            ]);
        });
    }

    public function closeTask(Request $request, $id)
    {
        $task = TodoList::with(['createdByUser', 'assignedUser', 'status', 'creationRule', 'references'])->findOrFail($id);

        if ($task->isClosed()) {
            return $request->wantsJson()
                ? response()->json(['message' => 'Task is already closed.'])
                : redirect()->back()->with('message', 'Task is already closed.');
        }

        $user = Auth::user();
        if (!$user) {
            return $request->wantsJson()
                ? response()->json(['message' => 'Authentication required.'], 401)
                : redirect()->back()->with('error', 'Authentication required.');
        }

        // Delegate rule-linked Todo tasks to TodoRuleCompletionService
        if ($task->todo_creation_rule_id) {
            $result = app(\App\Services\Todo\TodoRuleCompletionService::class)->submitClose($task, $user, [
                'remark' => $request->input('remark'),
                'skip_approval' => $request->has('skip_approval') ? $request->boolean('skip_approval') : null,
                'proposed_changes' => $request->input('proposed_changes', []),
                'generate_shortfall_order' => $request->has('generate_shortfall_order')
                    ? $request->boolean('generate_shortfall_order')
                    : null,
                'shortfall_schedule_mode' => $request->input('shortfall_schedule_mode', 'now'),
                'shortfall_scheduled_date' => $request->input('shortfall_scheduled_date'),
                'approver_user_id' => $request->input('approver_user_id'),
            ]);

            $msg = $result['mode'] === 'closed'
                ? 'Task closed successfully.'
                : 'Close approval request sent to designated approver.';

            return $request->wantsJson()
                ? response()->json(array_merge(['message' => $msg], $result))
                : redirect()->back()->with('message', $msg);
        }

        $pendingStatusComment = TaskComment::where('todo_list_id', $task->id)
            ->where('comment_type', 'action_step')
            ->where('action_status', 'pending')
            ->where('action_data->type', 'status_change')
            ->latest()
            ->first();

        $isSuperUser = method_exists($user, 'isSuperUser') && $user->isSuperUser();

        // 1. If a closure / status change request is already pending:
        if ($pendingStatusComment) {
            if ($pendingStatusComment->canUserRespond((int) $user->id)) {
                $pendingStatusComment->update(['action_status' => 'accepted']);

                $newStatusId = $pendingStatusComment->action_data['new_status_id'] ?? null;
                $status = $newStatusId ? TodoStatus::find($newStatusId) : null;

                $dueDate = $task->due_date ? Carbon::parse($task->due_date) : null;
                if ($dueDate && $pendingStatusComment->created_at > $dueDate) {
                    $status = TodoStatus::where('status', 'like', '%fail%')->first() ?: $status;
                }

                if (!$status) {
                    $status = $this->resolveClosingStatus($task);
                }

                $task->update([
                    'todo_status_id' => $status ? $status->id : $task->todo_status_id,
                    'closed_by_user_id' => $user->id,
                    'closed_at' => now(),
                ]);

                $notifiedIds = app(TodoTaskService::class)->notifyOnTaskInteraction(
                    $task,
                    $user,
                    'action_accepted',
                    'Task Closure Approved',
                    "{$user->name} approved the request and closed task \"{$task->task}\".",
                    $pendingStatusComment->id
                );

                app(TodoTaskService::class)->notifyDepartmentOnTaskClosed(
                    $task,
                    $user,
                    $notifiedIds,
                    $pendingStatusComment->id
                );

                return redirect()->back()->with('message', 'Closure request approved and task closed successfully. Status: ' . ($status ? $status->status : 'Closed'));
            }

            return redirect()->back()->with('error', 'A closure / status change request is already pending. Waiting for approval from the requester\'s department.');
        }

        // 2. No pending request exists yet:
        // If current user is the resolver (and not a non-assigned SuperUser overriding), submit a closure request for requester approval
        $isAssignedResolver = $task->assigned_user_id && (int) $task->assigned_user_id === (int) $user->id;
        if ($isAssignedResolver || (!$isSuperUser && $task->isResolver($user))) {
            $targetStatus = $this->resolveClosingStatus($task);

            $comment = TaskComment::create([
                'todo_list_id' => $task->id,
                'user_id' => $user->id,
                'comment' => 'Requested to close task (Target Status: "' . ($targetStatus ? $targetStatus->status : 'Completed') . '")',
                'comment_type' => 'action_step',
                'action_status' => 'pending',
                'action_data' => [
                    'type' => 'status_change',
                    'original_status_id' => $task->todo_status_id,
                    'new_status_id' => $targetStatus?->id,
                    'new_status_name' => $targetStatus?->status ?? 'Completed',
                    'is_close_request' => true,
                    'reason' => 'Resolver requested task closure for requester approval.',
                ],
            ]);

            $this->createNotificationsForComment($comment, $task);

            return redirect()->back()->with('message', 'Task closure request submitted! Waiting for approval from the requester\'s department.');
        }

        // SuperUser administrative override when no request is pending
        if ($isSuperUser) {
            $status = $this->resolveClosingStatus($task);

            $task->update([
                'todo_status_id' => $status ? $status->id : $task->todo_status_id,
                'closed_by_user_id' => $user->id,
                'closed_at' => now(),
            ]);

            app(TodoTaskService::class)->notifyDepartmentOnTaskClosed($task, $user);

            return redirect()->back()->with('message', 'Task closed by Super User override. Status: ' . ($status ? $status->status : 'Updated'));
        }

        return redirect()->back()->with('error', 'To close this task, the assigned resolver must first submit a closure request, and the requester\'s department must approve it.');
    }

    protected function resolveClosingStatus(TodoList $task, $referenceTime = null): ?TodoStatus
    {
        $checkTime = $referenceTime ? Carbon::parse($referenceTime) : now();
        $dueDate = $task->due_date ? Carbon::parse($task->due_date) : null;

        if ($dueDate && $checkTime->greaterThan($dueDate)) {
            return TodoStatus::where('status', 'like', '%fail%')->first()
                ?: TodoStatus::where('status', 'like', '%success%')
                    ->orWhere('status', 'like', '%complete%')
                    ->orWhere('status', 'like', '%done%')
                    ->first()
                ?: TodoStatus::first();
        }

        return TodoStatus::where('status', 'like', '%success%')
            ->orWhere('status', 'like', '%complete%')
            ->orWhere('status', 'like', '%done%')
            ->first() ?: TodoStatus::first();
    }

    protected function isClosingStatus(?TodoStatus $status, array $actionData = []): bool
    {
        if (!empty($actionData['is_close_request'])) {
            return true;
        }

        $name = strtolower((string) ($status?->status ?? $actionData['new_status_name'] ?? ''));
        if ($name === '') {
            return false;
        }

        foreach (['complete', 'success', 'done', 'finish', 'close', 'fail'] as $keyword) {
            if (str_contains($name, $keyword)) {
                return true;
            }
        }

        return false;
    }

    public function archiveTask($id)
    {
        $task = TodoList::findOrFail($id);
        if ($task->todo_status_id) {
            $task->delete();
            return redirect()->back()->with('message', 'Task archived successfully');
        }

        return redirect()->back()->with('error', 'Cannot archive open tasks without status');
    }

    public function restoreTask($id)
    {
        $task = TodoList::withTrashed()->findOrFail($id);
        $task->restore();

        return redirect()->back()->with('message', 'Task restored from archive successfully');
    }

    public function mobileComments(Request $request, TodoList $todo): JsonResponse
    {
        $this->authorize('view', $todo);

        $user = $request->user();
        $tz = config('app.timezone', 'Asia/Yangon');

        $comments = $todo->comments()
            ->with('user:id,name')
            ->orderBy('created_at', 'asc')
            ->get()
            ->map(fn (TaskComment $c) => $this->formatCommentForMobile($c, $user?->id, $tz))
            ->values();

        return response()->json([
            'comments' => $comments,
        ]);
    }

    protected function formatCommentForMobile(TaskComment $comment, ?int $viewerId, string $tz): array
    {
        return [
            'id' => $comment->id,
            'comment' => $comment->comment,
            'comment_type' => $comment->comment_type ?? 'normal',
            'action_status' => $comment->action_status,
            'action_data' => $comment->action_data,
            'user_id' => $comment->user_id,
            'user_name' => $comment->user?->name ?? 'User',
            'is_mine' => $viewerId !== null && (int) $comment->user_id === $viewerId,
            'created_at' => $comment->created_at?->timezone($tz)->toIso8601String(),
            'created_at_label' => $comment->created_at
                ? $comment->created_at->timezone($tz)->format('M j, g:i A')
                : '',
        ];
    }

    public function storeComment(Request $request, $id)
    {
        $isJson = $request->wantsJson() || $request->is('api/v1/mobile/*');

        $request->validate([
            'comment' => ['required', 'string', 'max:2000'],
            'parent_id' => ['nullable', 'exists:task_comments,id'],
            'comment_type' => ['nullable', 'string'],
            'action_status' => ['nullable', 'string'],
            'action_data' => ['nullable', 'array'],
        ]);

        $task = TodoList::withTrashed()->with(['createdByUser', 'assignedUser'])->findOrFail($id);
        $user = $request->user() ?? Auth::user();

        if ($isJson) {
            $this->authorize('view', $task);
        }

        $commentType = $request->input('comment_type', 'normal');
        $actionStatus = $commentType === 'action_step' ? 'pending' : null;
        $actionData = $request->input('action_data');

        // Only the resolver (assigned user / resolver department) or SuperUser can initiate structured action step requests
        if ($commentType === 'action_step' && isset($actionData['type'])) {
            if (!$task->isResolver($user)) {
                $msg = 'Only the assigned resolver (or a member of the resolver\'s department) can submit an action step request.';
                return $isJson
                    ? response()->json(['message' => $msg], 403)
                    : redirect()->back()->with('error', $msg);
            }

            if ($actionData['type'] === 'due_date_change' && $task->due_date && Carbon::parse($task->due_date)->isPast()) {
                $msg = 'Due date change requests are not allowed because this task is already overdue.';
                return $isJson
                    ? response()->json(['message' => $msg], 422)
                    : redirect()->back()->with('error', $msg);
            }

            $pendingSameType = TaskComment::where('todo_list_id', $task->id)
                ->where('comment_type', 'action_step')
                ->where('action_status', 'pending')
                ->where('action_data->type', $actionData['type'])
                ->exists();

            if ($pendingSameType) {
                $readableType = str_replace('_', ' ', $actionData['type']);
                $msg = "A {$readableType} request is already pending for this task. Please wait for it to be resolved before submitting another.";
                return $isJson
                    ? response()->json(['message' => $msg], 422)
                    : redirect()->back()->with('error', $msg);
            }
        }

        $comment = TaskComment::create([
            'todo_list_id' => $task->id,
            'user_id' => $user?->id ?? Auth::id(),
            'comment' => $request->input('comment'),
            'comment_type' => $commentType,
            'action_status' => $actionStatus,
            'action_data' => $actionData,
            'parent_id' => $request->input('parent_id') ?: null,
        ]);

        $this->createNotificationsForComment($comment, $task);

        if ($isJson) {
            $comment->load('user:id,name');
            $tz = config('app.timezone', 'Asia/Yangon');
            $isDueDateRequest = $commentType === 'action_step'
                && (($actionData['type'] ?? null) === 'due_date_change');

            return response()->json([
                'message' => $isDueDateRequest
                    ? 'Due date change request sent to requester.'
                    : 'Comment added successfully.',
                'comment' => $this->formatCommentForMobile($comment, $user?->id, $tz),
            ], 201);
        }

        return redirect()->back()->with('message', 'Comment added successfully');
    }

    public function respondActionStep(Request $request, $commentId)
    {
        $isJson = $request->wantsJson() || $request->is('api/v1/mobile/*');

        $request->validate([
            'action' => ['required', 'string', 'in:accept,reject,counter_offer'],
            'proposed_date' => ['nullable', 'date'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $fallback = url()->previous(route('todo.dashboard'));
        $actor = $request->user() ?? Auth::user();
        $actorId = $actor ? (int) $actor->id : (int) Auth::id();

        $comment = TaskComment::find($commentId);
        if (!$comment) {
            return $isJson
                ? response()->json(['message' => 'Action step comment not found.'], 404)
                : redirect($fallback)->with('error', 'Action step comment not found.');
        }

        $task = TodoList::with(['createdByUser', 'assignedUser', 'status'])->find($comment->todo_list_id);
        if (!$task) {
            return $isJson
                ? response()->json(['message' => 'Associated task not found.'], 404)
                : redirect($fallback)->with('error', 'Associated task not found.');
        }

        $action = $request->input('action');

        if (!$comment->isActionStep() || !$comment->isPendingAction()) {
            return $isJson
                ? response()->json(['message' => 'This action step is no longer pending.'], 422)
                : redirect($fallback)->with('error', 'This action step is no longer pending.');
        }

        if (!$comment->canUserRespond($actorId)) {
            $msg = 'You do not have permission to respond to this request. Only the requester or members of the requester\'s department can approve or reject.';
            return $isJson
                ? response()->json(['message' => $msg], 403)
                : redirect($fallback)->with('error', $msg);
        }

        if ($action === 'accept') {
            // Delegate rule-linked close approval to TodoRuleCompletionService
            if ($task->todo_creation_rule_id && $comment->isStatusChangeRequest()) {
                $result = app(\App\Services\Todo\TodoRuleCompletionService::class)->approveClose($comment, $actor, [
                    'remark' => $request->input('reason') ?? $request->input('remark'),
                    'recreate_diff_after_weeks' => $request->boolean('recreate_diff_after_weeks', false),
                    'schedule_days' => (int) $request->input('schedule_days', 14),
                ]);

                $msg = !empty($result['scheduled_order_id'])
                    ? "Approved and scheduled reorder #{$result['scheduled_order_id']} for diff qty."
                    : 'Request approved and task closed successfully.';

                return $isJson
                    ? response()->json(array_merge(['message' => $msg], $result))
                    : redirect($fallback)->with('message', $msg);
            }
            $comment->update(['action_status' => 'accepted']);
            $taskClosedByAction = false;

            if (isset($comment->action_data['type'])) {
                $type = $comment->action_data['type'];
                if ($type === 'due_date_change' && !empty($comment->action_data['new_due_date'])) {
                    $task->update(['due_date' => $comment->action_data['new_due_date']]);
                } elseif ($type === 'status_change') {
                    $newStatusId = $comment->action_data['new_status_id'] ?? null;
                    $newStatus = $newStatusId ? TodoStatus::find($newStatusId) : null;

                    if ($this->isClosingStatus($newStatus, $comment->action_data ?? [])) {
                        $finalStatus = $newStatus;
                        if ($task->due_date && $comment->created_at > $task->due_date) {
                            $failedStatus = TodoStatus::where('status', 'like', '%fail%')->first();
                            if ($failedStatus) {
                                $finalStatus = $failedStatus;
                            }
                        }
                        if (!$finalStatus) {
                            $finalStatus = $this->resolveClosingStatus($task, $comment->created_at);
                        }

                        $task->update([
                            'todo_status_id' => $finalStatus ? $finalStatus->id : ($newStatusId ?: $task->todo_status_id),
                            'closed_by_user_id' => $actorId,
                            'closed_at' => now(),
                        ]);
                        $taskClosedByAction = true;
                    } elseif ($newStatusId) {
                        $task->update(['todo_status_id' => $newStatusId]);
                    }
                } elseif ($type === 'resolver_change' && !empty($comment->action_data['new_assigned_user_id'])) {
                    $task->update(['assigned_user_id' => $comment->action_data['new_assigned_user_id']]);
                }
            }

            $approverName = $actor?->name ?? 'A requester';
            $notifiedIds = app(TodoTaskService::class)->notifyOnTaskInteraction(
                $task,
                $actor,
                'action_accepted',
                'Action Step Accepted',
                "{$approverName} accepted the action step request on \"{$task->task}\".",
                $comment->id
            );

            if ($taskClosedByAction) {
                app(TodoTaskService::class)->notifyDepartmentOnTaskClosed(
                    $task,
                    $actor,
                    $notifiedIds,
                    $comment->id
                );
            }

            $msg = 'Action step request accepted successfully.';
            return $isJson
                ? response()->json(['message' => $msg, 'action_status' => 'accepted'])
                : redirect($fallback)->with('message', $msg);
        } elseif ($action === 'reject') {
            $comment->update(['action_status' => 'rejected']);

            $rejectorName = $actor?->name ?? 'A requester';
            app(TodoTaskService::class)->notifyOnTaskInteraction(
                $task,
                $actor,
                'action_rejected',
                'Action Step Rejected',
                "{$rejectorName} rejected the action step request on \"{$task->task}\".",
                $comment->id
            );

            $msg = 'Action step request rejected.';
            return $isJson
                ? response()->json(['message' => $msg, 'action_status' => 'rejected'])
                : redirect($fallback)->with('message', $msg);
        } elseif ($action === 'counter_offer') {
            $proposedDate = $request->input('proposed_date');
            $reason = $request->input('reason');

            $actionData = $comment->action_data ?? [];
            $actionData['negotiation_status'] = 'negotiating';
            $actionData['proposed_dates'][] = [
                'date' => $proposedDate,
                'reason' => $reason,
                'proposed_by' => $actorId,
                'at' => now()->toDateTimeString(),
            ];
            $actionData['new_due_date'] = $proposedDate;

            $comment->update([
                'action_data' => $actionData,
            ]);

            $msg = 'Counter-offer proposed successfully.';
            return $isJson
                ? response()->json(['message' => $msg, 'action_status' => 'pending'])
                : redirect($fallback)->with('message', $msg);
        }

        return $isJson
            ? response()->json(['message' => 'Done.'])
            : redirect($fallback);
    }

    public function destroyComment($commentId)
    {
        $fallback = url()->previous(route('todo.dashboard'));

        $comment = TaskComment::find($commentId);
        if (!$comment) {
            return redirect($fallback)->with('message', 'Comment deleted or not found.');
        }

        $user = Auth::user();

        if ($user && ($user->isSuperUser() || $user->id === $comment->user_id)) {
            // Clean up any child replies first
            TaskComment::where('parent_id', $comment->id)->delete();
            $comment->delete();
            return redirect($fallback)->with('message', 'Comment deleted successfully.');
        }

        return redirect($fallback)->with('error', 'You do not have permission to delete this comment.');
    }

    protected function createNotificationsForComment(TaskComment $comment, TodoList $task): void
    {
        $sender = Auth::user();
        $senderName = $sender ? $sender->name : 'Someone';
        $isActionStep = $comment->isActionStep();

        if ($isActionStep) {
            $actionType = $comment->action_data['type'] ?? 'request';
            $label = match ($actionType) {
                'status_change' => 'Close Request Pending',
                'due_date_change' => 'Due Date Change Request',
                'resolver_change' => 'Resolver Change Request',
                default => 'Pending Request',
            };
            $title = "{$label}: #{$task->id}";
            $message = "{$senderName}: " . \Illuminate\Support\Str::limit((string) $comment->comment, 120);
            $type = 'action_step';
        } else {
            $title = "New comment on task #{$task->id}";
            $message = "{$senderName} commented: " . \Illuminate\Support\Str::limit((string) $comment->comment, 80);
            $type = 'comment';
        }

        app(TodoTaskService::class)->notifyOnTaskInteraction(
            $task,
            $sender,
            $type,
            $title,
            $message,
            $comment->id,
            $isActionStep ? ($comment->action_data ?? []) : [],
            $isActionStep
        );
    }
}
