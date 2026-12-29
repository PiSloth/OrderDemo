<?php

namespace App\Http\Controllers\Training;

use App\Http\Controllers\Controller;
use App\Models\Training\Test;
use App\Models\Training\TestAttempt;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Models\Training\TestSection;
use App\Models\Training\Training;
use App\Services\Training\QuestionPersistenceService;
use App\Services\Training\TestEvaluationService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class TestController extends Controller
{
    public function builder(Request $request, Training $training): Response
    {
        $training->load([
            'category',
            'graders:id,name,email',
            'companyDocuments' => fn($q) => $q->with([
                'questions' => fn($qu) => $qu->with('options')->orderBy('sort_order'),
            ]),
        ]);

        $test = Test::query()
            ->where('training_id', $training->id)
            ->with(['sections', 'questions.options'])
            ->first();

        if (!$test) {
            $test = Test::create([
                'training_id' => $training->id,
                'title' => $training->title . ' - Knowledge Check',
                'description' => 'Assessment for ' . $training->title,
                'passing_score' => $training->passing_score,
                'attempt_limit' => 1,
                'status' => 'active',
            ]);
            $test->load(['sections', 'questions.options']);
        }

        $globalQuestions = TestQuestion::query()
            ->where('scope', 'global')
            ->with('options')
            ->orderBy('sort_order')
            ->get();

        $allDocuments = \App\Models\CompanyDocument::query()
            ->select(['id', 'title', 'company_document_type_id'])
            ->orderBy('title')
            ->get();

        $user = $request->user();

        return Inertia::render('Training/Tests/Builder', [
            'training' => $training,
            'test' => $test,
            'globalQuestions' => $globalQuestions,
            'allDocuments' => $allDocuments,
            'can' => [
                'test_question_create' => (bool) $user?->can('test-question.create'),
                'test_question_update' => (bool) $user?->can('test-question.update'),
                'test_question_delete' => (bool) $user?->can('test-question.delete'),
                'test_question_view' => (bool) $user?->can('test-question.view'),
            ],
        ]);
    }

    public function saveBuilder(
        Request $request,
        Test $test,
        QuestionPersistenceService $questionService
    ): RedirectResponse {
        $validated = $request->validate(array_merge([
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'passing_score' => ['required', 'numeric', 'min:0', 'max:100'],
            'attempt_limit' => ['required', 'integer', 'min:1'],
            'time_limit_minutes' => ['nullable', 'integer', 'min:1', 'max:600'],
            'status' => ['required', 'string', 'in:active,draft,inactive'],
            'sections' => ['nullable', 'array'],
            'sections.*.id' => ['nullable'],
            'sections.*.client_key' => ['nullable', 'string', 'max:100'],
            'sections.*.title' => ['required', 'string', 'max:255'],
            'sections.*.description' => ['nullable', 'string'],
            'sections.*.sort_order' => ['nullable', 'integer', 'min:0'],
            'questions' => ['required', 'array', 'min:1'],
        ], $questionService->validationRules('questions.*.')));

        // Type-specific validation before modifying the database
        $semanticError = $questionService->validateSemanticRules($validated['questions']);
        if ($semanticError !== null) {
            return back()->withErrors(['questions' => $semanticError]);
        }

        DB::transaction(function () use ($test, $validated, $request, $questionService) {
            $test->update([
                'title' => $validated['title'],
                'description' => $validated['description'] ?? null,
                'passing_score' => $validated['passing_score'],
                'attempt_limit' => $validated['attempt_limit'],
                'time_limit_minutes' => !empty($validated['time_limit_minutes']) ? (int) $validated['time_limit_minutes'] : null,
                'status' => $validated['status'],
            ]);

            // Sync exam sections and build mapping from client_key/old_id -> persisted id
            $sectionMapByKey = [];
            $sectionMapById = [];
            $keptSectionIds = [];

            foreach (($validated['sections'] ?? []) as $sIdx => $sData) {
                $sectionId = !empty($sData['id']) && is_numeric($sData['id']) ? (int) $sData['id'] : null;
                $section = $sectionId
                    ? TestSection::where('test_id', $test->id)->find($sectionId)
                    : null;

                if (!$section) {
                    $section = new TestSection(['test_id' => $test->id]);
                }

                $section->title = trim((string) $sData['title']);
                $section->description = isset($sData['description']) ? trim((string) $sData['description']) : null;
                $section->sort_order = $sIdx + 1;
                $section->save();

                $keptSectionIds[] = $section->id;
                $sectionMapById[$section->id] = $section->id;
                if (!empty($sData['client_key'])) {
                    $sectionMapByKey[(string) $sData['client_key']] = $section->id;
                }
            }

            if (empty($keptSectionIds)) {
                TestSection::where('test_id', $test->id)->delete();
            } else {
                TestSection::where('test_id', $test->id)->whereNotIn('id', $keptSectionIds)->delete();
            }

            $syncedPivotData = [];
            $catalogQuestionIdsKept = [];

            foreach ($validated['questions'] as $qIndex => $qData) {
                $questionId = !empty($qData['id']) && is_numeric($qData['id']) ? (int) $qData['id'] : null;
                $scope = $qData['scope'] ?? 'catalog';
                $existing = $questionId ? TestQuestion::find($questionId) : null;

                if ($scope === 'document' || $scope === 'global') {
                    $ownership = ['scope' => $scope];
                    if ($scope === 'document') {
                        $ownership['company_document_id'] = $qData['company_document_id'] ?? $existing?->company_document_id;
                        $ownership['test_id'] = null;
                    } else {
                        $ownership['company_document_id'] = null;
                    }

                    $question = $questionService->upsertQuestion(
                        $qData,
                        $request->user(),
                        $ownership,
                        $qIndex + 1,
                        $existing
                    );

                    if ($scope === 'document' && !empty($question->company_document_id)) {
                        $test->training->companyDocuments()->syncWithoutDetaching([$question->company_document_id]);
                    }
                } else {
                    $question = $questionService->upsertQuestion(
                        $qData,
                        $request->user(),
                        [
                            'scope' => 'catalog',
                            'training_id' => $test->training_id,
                            'test_id' => $test->id,
                            'company_document_id' => null,
                        ],
                        $qIndex + 1,
                        $existing
                    );

                    $catalogQuestionIdsKept[] = $question->id;
                }

                // Resolve section id from section_key or test_section_id
                $resolvedSectionId = null;
                if (!empty($qData['section_key']) && isset($sectionMapByKey[(string) $qData['section_key']])) {
                    $resolvedSectionId = $sectionMapByKey[(string) $qData['section_key']];
                } elseif (!empty($qData['test_section_id']) && isset($sectionMapById[(int) $qData['test_section_id']])) {
                    $resolvedSectionId = $sectionMapById[(int) $qData['test_section_id']];
                }

                $syncedPivotData[$question->id] = [
                    'marks' => $qData['marks'],
                    'sort_order' => $qIndex + 1,
                    'is_mandatory' => true,
                    'test_section_id' => $resolvedSectionId,
                ];
            }

            $test->questions()->sync($syncedPivotData);

            TestQuestion::where('test_id', $test->id)
                ->where('scope', 'catalog')
                ->whereNotIn('id', $catalogQuestionIdsKept)
                ->delete();
        });

        return back()->with('message', 'Test questions and options saved successfully.');
    }

    /**
     * List attempts awaiting manual grading (or recently graded) for catalogs
     * where the logged-in user is explicitly assigned as a grader.
     */
    public function gradingQueue(Request $request): Response
    {
        $user = $request->user();
        $status = strtoupper(trim((string) $request->input('status', 'PENDING')));
        if (!in_array($status, ['PENDING', 'COMPLETED', 'ALL'], true)) {
            $status = 'PENDING';
        }
        $search = trim((string) $request->input('search', ''));
        $trainingId = $request->input('training_id');

        $assignedTrainings = Training::query()
            ->whereHas('graders', fn($q) => $q->where('users.id', $user->id))
            ->orderBy('title')
            ->get(['id', 'code', 'title']);

        $assignedTrainingIds = $assignedTrainings->pluck('id');

        $baseScope = TestAttempt::query()
            ->whereNotNull('submitted_at')
            ->whereHas('test', fn($q) => $q->whereIn('training_id', $assignedTrainingIds));

        $pendingCount = (clone $baseScope)->where('grading_status', 'PENDING')->count();
        $gradedCount = (clone $baseScope)
            ->where('grading_status', 'COMPLETED')
            ->whereNotNull('graded_by')
            ->count();

        $query = (clone $baseScope)
            ->with([
                'user:id,name,email,department_id,office_position_id',
                'user.department:id,name',
                'user.officePosition:id,name',
                'test:id,training_id,title,passing_score',
                'test.training:id,code,title',
                'grader:id,name',
            ])
            ->withCount([
                'answers as pending_answers_count' => fn($q) => $q->where('grading_status', 'PENDING'),
                'answers as total_answers_count',
            ]);

        if ($status === 'PENDING') {
            $query->where('grading_status', 'PENDING');
        } elseif ($status === 'COMPLETED') {
            $query->where('grading_status', 'COMPLETED')->whereNotNull('graded_by');
        } else {
            $query->where(function ($q) {
                $q->where('grading_status', 'PENDING')
                    ->orWhere(fn($sub) => $sub->where('grading_status', 'COMPLETED')->whereNotNull('graded_by'));
            });
        }

        if ($trainingId) {
            $query->whereHas('test', fn($q) => $q->where('training_id', (int) $trainingId));
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->whereHas('user', fn($u) => $u->where('name', 'like', "%{$search}%")->orWhere('email', 'like', "%{$search}%"))
                    ->orWhereHas('test', fn($t) => $t->where('title', 'like', "%{$search}%"))
                    ->orWhereHas('test.training', fn($tr) => $tr->where('title', 'like', "%{$search}%")->orWhere('code', 'like', "%{$search}%"));
            });
        }

        $perPage = (int) $request->input('per_page', 20);
        if ($perPage < 1 || $perPage > 100) {
            $perPage = 20;
        }

        $attempts = $query->latest('submitted_at')->paginate($perPage)->withQueryString();

        return Inertia::render('Training/Tests/GradingQueue', [
            'attempts' => $attempts,
            'assignedTrainings' => $assignedTrainings,
            'counts' => [
                'pending' => $pendingCount,
                'graded' => $gradedCount,
            ],
            'filters' => [
                'status' => $status,
                'search' => $search !== '' ? $search : null,
                'training_id' => $trainingId ?: null,
            ],
        ]);
    }

    /**
     * Show A4 grading sheet for an attempt.
     * Authorization strictly checks per-catalog grader assignment (not Spatie permission).
     */
    public function showGradeAttempt(Request $request, TestAttempt $attempt): Response
    {
        $attempt->load([
            'test.training.graders:id,name,email',
            'test.sections',
            'test.questions.options',
            'user:id,name,email,department_id,office_position_id',
            'user.department:id,name',
            'user.officePosition:id,name',
            'assignment',
            'grader:id,name',
            'answers.selectedOption',
            'answers.question.options',
            'answers.grader:id,name',
        ]);

        abort_unless(
            $attempt->test?->training?->isGrader($request->user()),
            403,
            'You are not assigned as a grader for this training catalog.'
        );

        // Attach pivot max_marks, sort_order, and test_section_id onto each answer
        $pivotMap = [];
        foreach (($attempt->test?->questions ?? []) as $q) {
            $pivotMap[$q->id] = [
                'max_marks' => (float) ($q->pivot->marks ?? $q->marks ?? 1.0),
                'sort_order' => (int) ($q->pivot->sort_order ?? 0),
                'test_section_id' => $q->pivot->test_section_id,
            ];
        }

        $orderedAnswers = $attempt->answers->map(function ($ans) use ($pivotMap) {
            $meta = $pivotMap[$ans->test_question_id] ?? [
                'max_marks' => (float) ($ans->question?->marks ?? 1.0),
                'sort_order' => 9999,
                'test_section_id' => null,
            ];
            $ans->setAttribute('max_marks', $meta['max_marks']);
            $ans->setAttribute('sort_order', $meta['sort_order']);
            $ans->setAttribute('test_section_id', $meta['test_section_id']);
            return $ans;
        })->sortBy('sort_order')->values();

        $attempt->setRelation('answers', $orderedAnswers);

        return Inertia::render('Training/Tests/GradeAttempt', [
            'attempt' => $attempt,
            'test' => $attempt->test,
            'training' => $attempt->test->training,
            'sections' => $attempt->test->sections,
        ]);
    }

    /**
     * Save and finalize manual grading for an attempt.
     * Authorization strictly checks per-catalog grader assignment (not Spatie permission).
     */
    public function saveGradeAttempt(
        Request $request,
        TestAttempt $attempt,
        TestEvaluationService $evaluationService
    ): RedirectResponse {
        $attempt->load('test.training.graders:id');

        abort_unless(
            $attempt->test?->training?->isGrader($request->user()),
            403,
            'You are not assigned as a grader for this training catalog.'
        );

        $validated = $request->validate([
            'grades' => ['required', 'array'],
            'grades.*.answer_id' => ['required', 'integer', 'exists:test_answers,id'],
            'grades.*.marks_obtained' => ['required', 'numeric', 'min:0'],
            'grades.*.feedback' => ['nullable', 'string', 'max:2000'],
            'grader_notes' => ['nullable', 'string', 'max:2000'],
        ]);

        $pendingAnswerIds = $attempt->answers()
            ->where('grading_status', 'PENDING')
            ->pluck('id')
            ->map(fn($id) => (int) $id)
            ->all();

        $submittedAnswerIds = collect($validated['grades'])
            ->pluck('answer_id')
            ->map(fn($id) => (int) $id)
            ->unique()
            ->all();

        $missingPendingIds = array_values(array_diff($pendingAnswerIds, $submittedAnswerIds));
        if (!empty($missingPendingIds)) {
            $missingCount = count($missingPendingIds);
            return back()->withErrors([
                'grades' => "Please mark all pending questions before saving ({$missingCount} unmarked question(s) remaining).",
            ]);
        }

        $summary = $evaluationService->finalizeGrading(
            $attempt,
            $request->user(),
            $validated['grades'],
            $validated['grader_notes'] ?? null
        );

        $message = sprintf(
            'Grading finalized successfully. Final score: %s / %s (%s%%) — %s.',
            $summary['total_score'],
            $summary['max_score'],
            $summary['percentage'],
            $summary['result']
        );

        return redirect()
            ->route('training.attempts.grade', $attempt->id)
            ->with('message', $message);
    }
}
