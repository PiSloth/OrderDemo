<?php

namespace App\Http\Controllers\Training;

use App\Http\Controllers\Controller;
use App\Models\Training\Test;
use App\Models\Training\TestAttempt;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Models\Training\TestSection;
use App\Models\Training\Training;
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

    public function saveBuilder(Request $request, Test $test): RedirectResponse
    {
        $validated = $request->validate([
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
            'questions.*.id' => ['nullable'],
            'questions.*.scope' => ['nullable', 'string', 'in:document,catalog,global'],
            'questions.*.company_document_id' => ['nullable', 'integer', 'exists:company_documents,id'],
            'questions.*.document_section_reference' => ['nullable', 'string', 'max:255'],
            'questions.*.section_key' => ['nullable', 'string', 'max:100'],
            'questions.*.test_section_id' => ['nullable', 'integer'],
            'questions.*.question' => ['required', 'string'],
            'questions.*.question_type' => ['required', 'string', 'in:MULTIPLE_CHOICE,TRUE_FALSE,MULTI_SELECT,SHORT_ANSWER,FILL_IN_BLANKS,LONG_ANSWER'],
            'questions.*.marks' => ['required', 'numeric', 'min:0.1'],
            'questions.*.answer_config' => ['nullable', 'array'],
            'questions.*.reference_answer' => ['nullable', 'string'],
            'questions.*.requires_manual_grading' => ['nullable', 'boolean'],
            'questions.*.options' => ['nullable', 'array'],
            'questions.*.options.*.id' => ['nullable'],
            'questions.*.options.*.answer' => ['required_with:questions.*.options', 'string'],
            'questions.*.options.*.is_correct' => ['required_with:questions.*.options', 'boolean'],
        ]);

        // Type-specific validation before modifying the database
        foreach ($validated['questions'] as $qIndex => $qData) {
            $qNum = $qIndex + 1;
            $qType = $qData['question_type'];

            if (in_array($qType, TestQuestion::OBJECTIVE_TYPES, true)) {
                $options = $qData['options'] ?? [];
                if (count($options) < 2) {
                    return back()->withErrors(['questions' => "Question #{$qNum} must have at least 2 options."]);
                }
                $hasCorrect = collect($options)->contains(fn($opt) => !empty($opt['is_correct']));
                if (!$hasCorrect) {
                    return back()->withErrors(['questions' => 'Every question must have at least one marked correct answer.']);
                }
            } elseif ($qType === 'FILL_IN_BLANKS') {
                $blanks = $qData['answer_config']['blanks'] ?? [];
                if (!is_array($blanks) || count($blanks) < 1) {
                    return back()->withErrors(['questions' => "Question #{$qNum} (Fill in Blanks) must define at least 1 blank field."]);
                }
                foreach ($blanks as $bIdx => $blank) {
                    if (!isset($blank['key']) || trim((string) $blank['key']) === '') {
                        return back()->withErrors(['questions' => "Question #{$qNum} blank #" . ($bIdx + 1) . ' is missing a key.']);
                    }
                }
            }
        }

        DB::transaction(function () use ($test, $validated, $request) {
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
                $qType = $qData['question_type'];
                $isObjective = in_array($qType, TestQuestion::OBJECTIVE_TYPES, true);

                // Normalize answer_config & compute requires_manual_grading authoritatively
                $rawConfig = is_array($qData['answer_config'] ?? null) ? $qData['answer_config'] : [];
                $normalizedConfig = null;
                $requiresManual = false;

                if ($qType === 'SHORT_ANSWER') {
                    $accepted = array_values(array_filter(
                        array_map(fn($v) => trim((string) $v), $rawConfig['accepted_answers'] ?? []),
                        fn($v) => $v !== ''
                    ));
                    $allowPhoto = !empty($rawConfig['allow_photo_upload']);
                    $requirePhoto = $allowPhoto && !empty($rawConfig['require_photo_upload']);
                    $maxPhotos = max(1, min(5, (int) ($rawConfig['max_photos'] ?? 2)));
                    $autoGrade = !$allowPhoto && !empty($rawConfig['auto_grade']) && !empty($accepted);
                    $normalizedConfig = [
                        'input_type' => ($rawConfig['input_type'] ?? 'text') === 'number' ? 'number' : 'text',
                        'unit' => isset($rawConfig['unit']) ? trim((string) $rawConfig['unit']) : '',
                        'auto_grade' => $autoGrade,
                        'case_sensitive' => !empty($rawConfig['case_sensitive']),
                        'accepted_answers' => $accepted,
                        'is_required' => !empty($rawConfig['is_required']),
                        'min_length' => max(0, min(5000, (int) ($rawConfig['min_length'] ?? 0))),
                        'allow_photo_upload' => $allowPhoto,
                        'require_photo_upload' => $requirePhoto,
                        'max_photos' => $maxPhotos,
                    ];
                    $requiresManual = !$autoGrade;
                } elseif ($qType === 'FILL_IN_BLANKS') {
                    $blanks = [];
                    foreach (($rawConfig['blanks'] ?? []) as $blank) {
                        $blanks[] = [
                            'key' => trim((string) $blank['key']),
                            'label' => isset($blank['label']) ? trim((string) $blank['label']) : '',
                            'input_type' => ($blank['input_type'] ?? 'text') === 'number' ? 'number' : 'text',
                            'unit' => isset($blank['unit']) ? trim((string) $blank['unit']) : '',
                            'expected_answer' => isset($blank['expected_answer']) ? trim((string) $blank['expected_answer']) : '',
                            'is_required' => !empty($blank['is_required']),
                            'min_length' => max(0, min(2000, (int) ($blank['min_length'] ?? 0))),
                        ];
                    }
                    $requireWorking = !empty($rawConfig['require_working']);
                    $allowPhoto = !empty($rawConfig['allow_photo_upload']);
                    $requirePhoto = $allowPhoto && !empty($rawConfig['require_photo_upload']);
                    $maxPhotos = max(1, min(5, (int) ($rawConfig['max_photos'] ?? 2)));
                    $allBlanksHaveExpected = !empty($blanks) && collect($blanks)->every(fn($b) => $b['expected_answer'] !== '');
                    $autoGrade = !$requireWorking && !$allowPhoto && !empty($rawConfig['auto_grade']) && $allBlanksHaveExpected;
                    $normalizedConfig = [
                        'blanks' => $blanks,
                        'require_working' => $requireWorking,
                        'working_required' => $requireWorking && !empty($rawConfig['working_required']),
                        'working_min_length' => $requireWorking ? max(0, min(5000, (int) ($rawConfig['working_min_length'] ?? 0))) : 0,
                        'auto_grade' => $autoGrade,
                        'case_sensitive' => !empty($rawConfig['case_sensitive']),
                        'allow_photo_upload' => $allowPhoto,
                        'require_photo_upload' => $requirePhoto,
                        'max_photos' => $maxPhotos,
                    ];
                    $requiresManual = !$autoGrade;
                } elseif ($qType === 'LONG_ANSWER') {
                    $allowPhoto = !empty($rawConfig['allow_photo_upload']);
                    $requirePhoto = $allowPhoto && !empty($rawConfig['require_photo_upload']);
                    $maxPhotos = max(1, min(5, (int) ($rawConfig['max_photos'] ?? 2)));
                    $normalizedConfig = [
                        'placeholder' => isset($rawConfig['placeholder']) ? trim((string) $rawConfig['placeholder']) : '',
                        'is_required' => !empty($rawConfig['is_required']),
                        'min_length' => max(0, min(5000, (int) ($rawConfig['min_length'] ?? 0))),
                        'allow_photo_upload' => $allowPhoto,
                        'require_photo_upload' => $requirePhoto,
                        'max_photos' => $maxPhotos,
                    ];
                    $requiresManual = true;
                }

                $referenceAnswer = $isObjective
                    ? null
                    : (isset($qData['reference_answer']) && trim((string) $qData['reference_answer']) !== ''
                        ? trim((string) $qData['reference_answer'])
                        : null);

                $question = $questionId ? TestQuestion::find($questionId) : null;

                if ($scope === 'document' || $scope === 'global') {
                    if (!$question) {
                        $question = new TestQuestion([
                            'company_document_id' => $qData['company_document_id'] ?? null,
                            'scope' => $scope,
                            'created_by' => $request->user()->id,
                        ]);
                    } else {
                        $question->scope = $scope;
                        $question->company_document_id = ($scope === 'document') ? ($qData['company_document_id'] ?? $question->company_document_id) : null;
                        if ($scope === 'document') {
                            $question->test_id = null;
                        }
                    }
                    $question->question = $qData['question'];
                    $question->question_type = $qType;
                    $question->answer_config = $normalizedConfig;
                    $question->reference_answer = $referenceAnswer;
                    $question->requires_manual_grading = $requiresManual;
                    $question->marks = $qData['marks'];
                    $question->document_section_reference = $qData['document_section_reference'] ?? null;
                    $question->updated_by = $request->user()->id;
                    $question->save();

                    if ($scope === 'document' && !empty($question->company_document_id)) {
                        $test->training->companyDocuments()->syncWithoutDetaching([$question->company_document_id]);
                    }
                } else {
                    if (!$question) {
                        $question = new TestQuestion([
                            'test_id' => $test->id,
                            'training_id' => $test->training_id,
                            'scope' => 'catalog',
                            'created_by' => $request->user()->id,
                        ]);
                    } else {
                        $question->scope = 'catalog';
                        $question->training_id = $test->training_id;
                        $question->test_id = $test->id;
                        $question->company_document_id = null;
                    }

                    $question->question = $qData['question'];
                    $question->question_type = $qType;
                    $question->answer_config = $normalizedConfig;
                    $question->reference_answer = $referenceAnswer;
                    $question->requires_manual_grading = $requiresManual;
                    $question->marks = $qData['marks'];
                    $question->sort_order = $qIndex + 1;
                    $question->updated_by = $request->user()->id;
                    $question->save();

                    $catalogQuestionIdsKept[] = $question->id;
                }

                // Options synchronization (objective types only)
                if ($isObjective) {
                    $existingOptionIds = [];
                    foreach (($qData['options'] ?? []) as $oIndex => $oData) {
                        $optionId = !empty($oData['id']) && is_numeric($oData['id']) ? (int) $oData['id'] : null;

                        $option = $optionId ? TestOption::find($optionId) : null;
                        if (!$option || $option->test_question_id !== $question->id) {
                            $option = new TestOption(['test_question_id' => $question->id]);
                        }

                        $option->answer = $oData['answer'];
                        $option->is_correct = (bool) $oData['is_correct'];
                        $option->sort_order = $oIndex + 1;
                        $option->save();

                        $existingOptionIds[] = $option->id;
                    }

                    TestOption::where('test_question_id', $question->id)->whereNotIn('id', $existingOptionIds)->delete();
                } else {
                    TestOption::where('test_question_id', $question->id)->delete();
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
