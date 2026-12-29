<?php

namespace App\Http\Controllers\Training;

use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\OfficePosition;
use App\Models\Training\Training;
use App\Models\Training\TrainingCategory;
use App\Models\Training\TrainingScope;
use App\Models\Training\TrainingTrigger;
use App\Models\User;
use App\Services\Training\TrainingAssignmentService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class TrainingController extends Controller
{
    public const CODE_REGEX = '/^TRN-[A-Z]{2,10}-(?!000)\d{3}$/';

    public function index(Request $request): Response
    {
        $search = trim((string) $request->input('search', ''));
        $categoryId = $request->input('category_id');
        $status = $request->input('status');

        $query = Training::query()
            ->with([
                'category',
                'scopes.department',
                'scopes.officePosition',
                'companyDocuments:id,title,department_id,company_document_type_id',
                'companyDocuments.department:id,name',
                'companyDocuments.type:id,name',
                'test',
            ])
            ->withCount(['assignments', 'sessions', 'companyDocuments']);

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('title', 'like', "%{$search}%")
                    ->orWhere('code', 'like', "%{$search}%");
            });
        }

        if ($categoryId) {
            $query->where('training_category_id', $categoryId);
        }

        if ($status) {
            $query->where('status', $status);
        }

        $perPage = (int) $request->input('per_page', 20);
        if ($perPage < 1 || $perPage > 100) {
            $perPage = 20;
        }

        $trainings = $query->orderBy('title')->paginate($perPage)->withQueryString();

        $categories = TrainingCategory::query()->orderBy('name')->get(['id', 'name']);
        $departments = Department::query()->orderBy('name')->get(['id', 'name']);
        $officePositions = OfficePosition::query()->orderBy('name')->get(['id', 'name']);
        $allDocuments = CompanyDocument::query()->orderBy('title')->get(['id', 'title', 'department_id', 'company_document_type_id']);

        // Data for PDF matrix report export
        $activeUsers = \App\Models\User::query()
            ->where('suspended', false)
            ->with([
                'department:id,name',
                'officePosition:id,name',
                'trainingAssignments.training:id,code,title,passing_score,retrain_interval,retrain_unit',
            ])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'office_position_id']);

        $allActiveTrainings = Training::query()
            ->where('status', 'active')
            ->with([
                'scopes.department:id,name',
                'scopes.officePosition:id,name',
                'category:id,name',
                'companyDocuments:id,title,department_id,company_document_type_id',
                'companyDocuments.department:id,name',
                'companyDocuments.type:id,name',
            ])
            ->get([
                'id',
                'code',
                'title',
                'description',
                'training_category_id',
                'passing_score',
                'retrain_interval',
                'retrain_unit',
                'duration_days',
                'status',
            ]);

        return Inertia::render('Training/Trainings/Index', [
            'trainings' => $trainings,
            'allActiveTrainings' => $allActiveTrainings,
            'activeUsers' => $activeUsers,
            'categories' => $categories,
            'departments' => $departments,
            'officePositions' => $officePositions,
            'allDocuments' => $allDocuments,
            'permissions' => [
                'can_view' => $request->user()?->can('training.catalog.view') ?? false,
                'can_create' => ($request->user()?->can('training.catalog.create') || $request->user()?->can('training.catalog.crate')) ?? false,
                'can_update' => $request->user()?->can('training.catalog.update') ?? false,
                'can_delete' => $request->user()?->can('training.catalog.delete') ?? false,
            ],
            'filters' => [
                'search' => $search !== '' ? $search : null,
                'category_id' => $categoryId ?: null,
                'status' => $status ?: null,
            ],
        ]);
    }

    private function catalogPermissions($user): array
    {
        return [
            'can_view' => $user?->can('training.catalog.view') ?? false,
            'can_create' => ($user?->can('training.catalog.create') || $user?->can('training.catalog.crate')) ?? false,
            'can_update' => $user?->can('training.catalog.update') ?? false,
            'can_delete' => $user?->can('training.catalog.delete') ?? false,
        ];
    }

    private function activeUsersList()
    {
        return User::query()
            ->where('suspended', false)
            ->with(['department:id,name', 'officePosition:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'office_position_id']);
    }

    public function create(Request $request): Response
    {
        return Inertia::render('Training/Trainings/Form', [
            'training' => null,
            'categories' => TrainingCategory::query()->orderBy('name')->get(['id', 'name']),
            'departments' => Department::query()->orderBy('name')->get(['id', 'name']),
            'officePositions' => OfficePosition::query()->orderBy('name')->get(['id', 'name']),
            'allDocuments' => CompanyDocument::query()
                ->with(['department:id,name', 'type:id,name'])
                ->orderBy('title')
                ->get(['id', 'title', 'department_id', 'company_document_type_id']),
            'activeUsers' => $this->activeUsersList(),
            'permissions' => $this->catalogPermissions($request->user()),
        ]);
    }

    public function edit(Request $request, Training $training): Response
    {
        $permissions = $this->catalogPermissions($request->user());
        abort_unless($permissions['can_view'] || $permissions['can_create'] || $permissions['can_update'], 403);

        $training->load([
            'category:id,name',
            'scopes.department:id,name',
            'scopes.officePosition:id,name',
            'companyDocuments:id,title,department_id,company_document_type_id',
            'companyDocuments.department:id,name',
            'companyDocuments.type:id,name',
            'graders:id,name,email,department_id,office_position_id',
            'graders.department:id,name',
            'graders.officePosition:id,name',
        ])->loadCount(['assignments', 'sessions', 'companyDocuments']);

        return Inertia::render('Training/Trainings/Form', [
            'training' => $training,
            'categories' => TrainingCategory::query()->orderBy('name')->get(['id', 'name']),
            'departments' => Department::query()->orderBy('name')->get(['id', 'name']),
            'officePositions' => OfficePosition::query()->orderBy('name')->get(['id', 'name']),
            'allDocuments' => CompanyDocument::query()
                ->with(['department:id,name', 'type:id,name'])
                ->orderBy('title')
                ->get(['id', 'title', 'department_id', 'company_document_type_id']),
            'activeUsers' => $this->activeUsersList(),
            'permissions' => $permissions,
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:50', 'regex:' . self::CODE_REGEX, 'unique:trainings,code'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'training_category_id' => ['nullable', 'integer', 'exists:training_categories,id'],
            'new_category_name' => ['nullable', 'string', 'max:100'],
            'retrain_interval' => ['required', 'numeric', 'min:0'],
            'retrain_unit' => ['required', 'string', 'in:day,month,year'],
            'duration_days' => ['nullable', 'integer', 'min:1'],
            'passing_score' => ['required', 'numeric', 'min:0', 'max:100'],
            'status' => ['required', 'string', 'in:active,draft,archived'],
            'scopes' => ['nullable', 'array'],
            'scopes.*.department_id' => ['required', 'integer', 'exists:departments,id'],
            'scopes.*.office_position_id' => ['nullable', 'integer', 'exists:office_positions,id'],
            'document_ids' => ['nullable', 'array'],
            'document_ids.*' => ['integer', 'exists:company_documents,id'],
            'grader_ids' => ['nullable', 'array'],
            'grader_ids.*' => ['integer', 'exists:users,id'],
        ], [
            'code.regex' => 'Training code must follow the format TRN-DEPT-001 (e.g. TRN-IT-001).',
            'code.unique' => 'This training code is already in use. Please enter a unique sequence.',
        ]);

        if (empty($validated['training_category_id']) && !empty($validated['new_category_name'])) {
            $cat = TrainingCategory::firstOrCreate(['name' => trim($validated['new_category_name'])]);
            $validated['training_category_id'] = $cat->id;
        }

        unset($validated['new_category_name']);

        $scopes = $validated['scopes'] ?? [];
        $documentIds = $validated['document_ids'] ?? [];
        $graderIds = $validated['grader_ids'] ?? [];
        unset($validated['scopes'], $validated['document_ids'], $validated['grader_ids']);

        $validated['created_by'] = $request->user()->id;
        $validated['updated_by'] = $request->user()->id;

        $training = Training::create($validated);

        // Sync scopes
        foreach ($scopes as $scope) {
            TrainingScope::firstOrCreate([
                'training_id' => $training->id,
                'department_id' => $scope['department_id'],
                'office_position_id' => !empty($scope['office_position_id']) ? $scope['office_position_id'] : null,
            ]);
        }

        // Sync linked company documents
        if (!empty($documentIds)) {
            $training->companyDocuments()->sync($documentIds);
        }

        // Sync assigned graders
        $training->graders()->sync($graderIds);

        return redirect()
            ->route('training.trainings.edit', $training)
            ->with('message', 'Training catalog created successfully.');
    }

    public function update(Request $request, Training $training): RedirectResponse
    {
        $permissions = $this->catalogPermissions($request->user());
        abort_unless($permissions['can_create'] || $permissions['can_update'], 403);

        $validated = $request->validate([
            'code' => ['required', 'string', 'max:50', 'regex:' . self::CODE_REGEX, 'unique:trainings,code,' . $training->id],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'training_category_id' => ['nullable', 'integer', 'exists:training_categories,id'],
            'new_category_name' => ['nullable', 'string', 'max:100'],
            'retrain_interval' => ['required', 'numeric', 'min:0'],
            'retrain_unit' => ['required', 'string', 'in:day,month,year'],
            'duration_days' => ['nullable', 'integer', 'min:1'],
            'passing_score' => ['required', 'numeric', 'min:0', 'max:100'],
            'status' => ['required', 'string', 'in:active,draft,archived'],
            'scopes' => ['nullable', 'array'],
            'scopes.*.department_id' => ['required', 'integer', 'exists:departments,id'],
            'scopes.*.office_position_id' => ['nullable', 'integer', 'exists:office_positions,id'],
            'document_ids' => ['nullable', 'array'],
            'document_ids.*' => ['integer', 'exists:company_documents,id'],
            'grader_ids' => ['nullable', 'array'],
            'grader_ids.*' => ['integer', 'exists:users,id'],
        ], [
            'code.regex' => 'Training code must follow the format TRN-DEPT-001 (e.g. TRN-IT-001).',
            'code.unique' => 'This training code is already in use. Please enter a unique sequence.',
        ]);

        if (empty($validated['training_category_id']) && !empty($validated['new_category_name'])) {
            $cat = TrainingCategory::firstOrCreate(['name' => trim($validated['new_category_name'])]);
            $validated['training_category_id'] = $cat->id;
        }

        unset($validated['new_category_name']);

        $scopes = $validated['scopes'] ?? [];
        $documentIds = $validated['document_ids'] ?? [];
        $graderIds = $validated['grader_ids'] ?? [];
        unset($validated['scopes'], $validated['document_ids'], $validated['grader_ids']);

        $validated['updated_by'] = $request->user()->id;

        $training->update($validated);

        // Sync scopes
        TrainingScope::where('training_id', $training->id)->delete();
        foreach ($scopes as $scope) {
            TrainingScope::firstOrCreate([
                'training_id' => $training->id,
                'department_id' => $scope['department_id'],
                'office_position_id' => !empty($scope['office_position_id']) ? $scope['office_position_id'] : null,
            ]);
        }

        // Sync linked company documents
        $training->companyDocuments()->sync($documentIds);

        // Sync assigned graders
        $training->graders()->sync($graderIds);

        return redirect()
            ->route('training.trainings.edit', $training)
            ->with('message', 'Training catalog updated successfully.');
    }

    public function destroy(Training $training): RedirectResponse
    {
        $training->delete();

        return redirect()
            ->route('training.trainings.index')
            ->with('message', 'Training catalog deleted successfully.');
    }

    public function triggerAssign(Request $request, Training $training, TrainingAssignmentService $assignmentService): RedirectResponse
    {
        $validated = $request->validate([
            'target_type' => ['nullable', 'string', 'in:scopes,departments,positions,employees'],
            'assignment_type' => ['nullable', 'string', 'in:FULL_TRAINING,TEST_ONLY'],
            'department_ids' => ['nullable', 'array'],
            'department_ids.*' => ['integer', 'exists:departments,id'],
            'office_position_ids' => ['nullable', 'array'],
            'office_position_ids.*' => ['integer', 'exists:office_positions,id'],
            'user_ids' => ['nullable', 'array'],
            'user_ids.*' => ['integer', 'exists:users,id'],
            'due_date' => ['nullable', 'date'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $targetType = $validated['target_type'] ?? 'scopes';
        $assignmentType = $validated['assignment_type'] ?? 'FULL_TRAINING';
        $dueDate = !empty($validated['due_date']) ? \Carbon\Carbon::parse($validated['due_date']) : null;
        $typePrefix = $assignmentType === 'TEST_ONLY' ? '[Question Test Only] ' : '';
        $reason = !empty($validated['reason']) ? $typePrefix . $validated['reason'] : match ($targetType) {
            'departments' => $typePrefix . 'Manual assignment to selected department(s)',
            'positions' => $typePrefix . 'Manual assignment to selected office position(s)',
            'employees' => $typePrefix . 'Manual assignment to specific employee(s)',
            default => $typePrefix . 'Manual assignment triggered by administrator',
        };

        $trigger = TrainingTrigger::create([
            'training_id' => $training->id,
            'trigger_type' => 'MANUAL',
            'reason' => $reason,
            'status' => 'ACTIVE',
            'created_by' => $request->user()->id,
        ]);

        $targetIds = match ($targetType) {
            'departments' => $validated['department_ids'] ?? [],
            'positions' => $validated['office_position_ids'] ?? [],
            'employees' => $validated['user_ids'] ?? [],
            default => [],
        };

        $count = $assignmentService->assignCustom(
            training: $training,
            trigger: $trigger,
            targetType: $targetType,
            targetIds: $targetIds,
            dueDate: $dueDate,
            assignmentType: $assignmentType
        );

        $label = $assignmentType === 'TEST_ONLY' ? 'Question test assigned' : 'Training assigned';
        return back()->with('message', "{$label} to {$count} employee(s).");
    }
}
