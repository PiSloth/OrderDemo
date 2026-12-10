<?php

namespace App\Http\Controllers\Todo;

use App\Http\Controllers\Controller;
use App\Models\Department;
use App\Models\OfficePosition;
use App\Models\TodoCategory;
use App\Models\TodoCreationRule;
use App\Models\TodoDueTime;
use App\Models\User;
use App\Services\Todo\TodoReferenceRouteRegistry;
use App\Services\Todo\TodoScopeResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Permission\Models\Role;

class TodoRuleController extends Controller
{
    public function __construct(
        protected TodoReferenceRouteRegistry $registry,
        protected TodoScopeResolver $scopeResolver,
    ) {}

    public function index(): Response
    {
        $rules = TodoCreationRule::with([
            'department:id,name',
            'category:id,name',
            'dueTime.category:id,name',
            'dueTime.priority:id,level',
            'targetStatus:id,name',
            'createdBy:id,name',
        ])
            ->orderByDesc('created_at')
            ->get()
            ->map(function (TodoCreationRule $rule) {
                $assigneeUsers = $this->scopeResolver->resolveUsers(
                    $rule->assignee_scope_type,
                    $rule->assignee_scope_ids
                );
                $approverUsers = $rule->approver_scope_type
                    ? $this->scopeResolver->resolveUsers($rule->approver_scope_type, $rule->approver_scope_ids)
                    : collect();

                return array_merge($rule->toArray(), [
                    'matched_assignee_count' => $assigneeUsers->count(),
                    'matched_assignee_names' => $assigneeUsers->pluck('name')->values()->all(),
                    'matched_approver_count' => $approverUsers->count(),
                    'matched_approver_names' => $approverUsers->pluck('name')->values()->all(),
                ]);
            });

        return Inertia::render('Todo/Rules', [
            'rules' => $rules,
            'modelsMetadata' => $this->registry->getSupportedModelsMetadata(),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'officePositions' => OfficePosition::orderBy('name')->get(['id', 'name']),
            'roles' => Role::orderBy('name')->get(['id', 'name']),
            'users' => User::query()
                ->where(fn ($q) => $q->whereNull('suspended')->orWhere('suspended', false))
                ->orderBy('name')
                ->get(['id', 'name', 'email', 'department_id', 'office_position_id']),
            'categories' => TodoCategory::orderBy('name')->get(['id', 'name', 'department_id']),
            'dueTimes' => TodoDueTime::with(['category:id,name', 'priority:id,level'])->get()->map(fn ($dt) => [
                'id' => $dt->id,
                'todo_category_id' => $dt->todo_category_id,
                'duration' => $dt->duration,
                'label' => ($dt->category?->name ?? 'General') . ' · ' . ($dt->priority?->level ?? 'Normal') . " ({$dt->duration}h)",
            ]),
        ]);
    }

    public function store(Request $request)
    {
        $validated = $this->validateRule($request);
        $validated['created_by_user_id'] = $request->user()?->id;

        $rule = TodoCreationRule::create($validated);

        if ($request->wantsJson()) {
            return response()->json(['rule' => $rule, 'message' => 'Todo rule created successfully.'], 201);
        }

        return redirect()->back()->with('message', 'Todo rule created successfully.');
    }

    public function update(Request $request, TodoCreationRule $rule)
    {
        $validated = $this->validateRule($request);
        $rule->update($validated);

        if ($request->wantsJson()) {
            return response()->json(['rule' => $rule->fresh(), 'message' => 'Todo rule updated successfully.']);
        }

        return redirect()->back()->with('message', 'Todo rule updated successfully.');
    }

    public function destroy(Request $request, TodoCreationRule $rule)
    {
        $rule->delete();

        if ($request->wantsJson()) {
            return response()->json(['message' => 'Todo rule deleted successfully.']);
        }

        return redirect()->back()->with('message', 'Todo rule deleted successfully.');
    }

    public function previewScope(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'scope_type' => ['required', Rule::in(['department', 'office_position', 'role', 'specific'])],
            'scope_ids' => ['required', 'array', 'min:1'],
        ]);

        $users = $this->scopeResolver->resolveUsers($validated['scope_type'], $validated['scope_ids']);

        return response()->json([
            'count' => $users->count(),
            'users' => $users->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    protected function validateRule(Request $request): array
    {
        $scopeTypes = [
            TodoCreationRule::SCOPE_DEPARTMENT,
            TodoCreationRule::SCOPE_OFFICE_POSITION,
            TodoCreationRule::SCOPE_ROLE,
            TodoCreationRule::SCOPE_SPECIFIC,
        ];

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'model_type' => ['required', 'string', 'max:150'],
            'trigger_type' => ['required', Rule::in(['created', 'state_change', 'manual', 'qty_variance'])],
            'trigger_pointer' => ['nullable', 'array'],
            'department_id' => ['nullable', 'exists:departments,id'],
            'todo_category_id' => ['nullable', 'exists:todo_categories,id'],
            'todo_due_time_id' => ['nullable', 'exists:todo_due_times,id'],
            'task_title_template' => ['nullable', 'string', 'max:255'],
            'assignee_scope_type' => ['required', Rule::in($scopeTypes)],
            'assignee_scope_ids' => ['required', 'array', 'min:1'],
            'approver_scope_type' => ['nullable', Rule::in($scopeTypes)],
            'approver_scope_ids' => ['nullable', 'array'],
            'completion_logic' => ['required', Rule::in(['and', 'or'])],
            'target_status_id' => ['nullable', 'integer', 'exists:statuses,id'],
            'editable_fields' => ['nullable', 'array'],
            'editable_fields.*' => ['string', 'max:60'],
            'allow_skip_approval' => ['boolean'],
            'is_active' => ['boolean'],
        ]);

        $validated['allow_skip_approval'] = (bool) ($validated['allow_skip_approval'] ?? false);
        $validated['is_active'] = (bool) ($validated['is_active'] ?? true);

        return $validated;
    }
}
