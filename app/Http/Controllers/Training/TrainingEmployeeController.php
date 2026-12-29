<?php

namespace App\Http\Controllers\Training;

use App\Http\Controllers\Controller;
use App\Models\Training\Test;
use App\Models\Training\TestAttempt;
use App\Models\Training\TrainingAssignment;
use App\Services\Training\TestEvaluationService;
use App\Services\Training\TestEvidenceImageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class TrainingEmployeeController extends Controller
{
    public function myTrainings(Request $request): Response
    {
        $user = $request->user();

        // Auto-heal status for any existing assignments that reached attempt limit and failed
        $activeAssignments = TrainingAssignment::query()
            ->where('user_id', $user->id)
            ->whereIn('status', ['PENDING', 'IN_PROGRESS'])
            ->with(['training.test', 'testAttempts'])
            ->get();

        foreach ($activeAssignments as $assign) {
            $test = $assign->training?->test;
            if ($test && $test->attempt_limit) {
                $attempts = $assign->testAttempts->where('test_id', $test->id);
                $hasPassed = $attempts->contains('result', 'PASSED');
                $hasPendingGrading = $attempts->contains('result', 'PENDING_GRADING');
                if (!$hasPassed && !$hasPendingGrading && $attempts->count() >= $test->attempt_limit) {
                    $assign->update(['status' => 'FAILED']);
                }
            }
        }

        $assignments = TrainingAssignment::query()
            ->where('user_id', $user->id)
            ->with([
                'training.category',
                'training.test.questions',
                'trigger',
                'sessionParticipants.session.trainer',
                'sessionParticipants.session.approver',
                'sessionParticipants.session.place.branch:id,name',
                'sessionParticipants.session.place.location:id,name',
                'testAttempts' => fn($q) => $q->with('answers')->latest(),
            ])
            ->orderByRaw("FIELD(status, 'PENDING', 'IN_PROGRESS', 'OVERDUE', 'FAILED', 'COMPLETED', 'EXPIRED')")
            ->orderBy('due_date')
            ->get();

        $user->loadMissing(['department:id,name', 'officePosition:id,name']);

        // Compute Self Skill & Competency Dashboard grouped by unique training catalog
        // BEFORE sanitizing expired scores on individual assignment attempts.
        $bucketMeta = [
            'mastery' => ['label' => 'Mastery (90%+)', 'color' => '#D97706'],
            'proficient' => ['label' => 'Proficient (80–89%)', 'color' => '#059669'],
            'competent' => ['label' => 'Competent (Passed)', 'color' => '#0284C7'],
            'pending' => ['label' => 'In Progress / Pending', 'color' => '#7C3AED'],
            'needs_retraining' => ['label' => 'Needs Retraining', 'color' => '#E11D48'],
        ];
        $levelCounts = array_fill_keys(array_keys($bucketMeta), 0);
        $categoryMap = [];
        $competencies = [];

        $groupedByTraining = $assignments->filter(fn ($a) => $a->training !== null)->groupBy('training_id');

        foreach ($groupedByTraining as $trainingId => $group) {
            // Prefer latest COMPLETED / passed assignment, else latest assignment
            $primary = $group->first(function ($a) {
                return $a->status === 'COMPLETED' || $a->testAttempts->contains('result', 'PASSED');
            }) ?? $group->sortByDesc('id')->first();

            $training = $primary->training;
            $categoryName = $training->category?->name ?? 'General';
            $passedAttempt = $primary->testAttempts->firstWhere('result', 'PASSED');
            $latestAttempt = $primary->testAttempts->first();

            $isExpired = $passedAttempt ? $passedAttempt->isSelfResultExpired() : false;
            $expiresAt = $passedAttempt ? $passedAttempt->selfResultExpiresAt()?->toIso8601String() : null;
            $isCertified = $passedAttempt !== null || $primary->status === 'COMPLETED';

            $rawPct = $passedAttempt
                ? (float) $passedAttempt->percentage
                : ($latestAttempt && $latestAttempt->result !== 'PENDING_GRADING' && $latestAttempt->percentage !== null
                    ? (float) $latestAttempt->percentage
                    : null);

            if ($isCertified) {
                if ($rawPct !== null && $rawPct >= 90.0) {
                    $levelKey = 'mastery';
                } elseif ($rawPct !== null && $rawPct >= 80.0) {
                    $levelKey = 'proficient';
                } else {
                    $levelKey = 'competent';
                }
            } elseif (in_array($primary->status, ['FAILED', 'OVERDUE'], true)) {
                $levelKey = 'needs_retraining';
            } else {
                $levelKey = 'pending';
            }

            $levelCounts[$levelKey]++;

            if (!isset($categoryMap[$categoryName])) {
                $categoryMap[$categoryName] = [
                    'category' => $categoryName,
                    'total' => 0,
                    'certified' => 0,
                    'pending' => 0,
                    'rate' => 0,
                ];
            }
            $categoryMap[$categoryName]['total']++;
            if ($isCertified) {
                $categoryMap[$categoryName]['certified']++;
            } else {
                $categoryMap[$categoryName]['pending']++;
            }

            $exposedScore = null;
            if (!$isExpired && $rawPct !== null && ($isCertified || ($latestAttempt && $latestAttempt->result !== 'PENDING_GRADING'))) {
                $exposedScore = round($rawPct, 1);
            }

            $competencies[] = [
                'assignment_id' => $primary->id,
                'training_id' => (int) $trainingId,
                'test_id' => $training->test?->id,
                'code' => $training->code,
                'title' => $training->title,
                'category' => $categoryName,
                'level_key' => $levelKey,
                'level_label' => $bucketMeta[$levelKey]['label'],
                'level_color' => $bucketMeta[$levelKey]['color'],
                'is_certified' => $isCertified,
                'assignment_status' => $primary->status,
                'completed_at' => $primary->completed_at ? $primary->completed_at->toDateString() : null,
                'due_date' => $primary->due_date ? (string) $primary->due_date : null,
                'self_result_expired' => $isExpired,
                'self_result_expires_at' => $expiresAt,
                'score' => $exposedScore,
            ];
        }

        $categoryBreakdown = collect($categoryMap)
            ->map(function ($row) {
                $row['rate'] = $row['total'] > 0 ? (int) round(($row['certified'] / $row['total']) * 100) : 0;
                return $row;
            })
            ->sortBy([['total', 'desc'], ['category', 'asc']])
            ->values()
            ->all();

        $levelDistribution = collect($bucketMeta)
            ->map(fn ($meta, $key) => [
                'key' => $key,
                'label' => $meta['label'],
                'count' => $levelCounts[$key],
                'color' => $meta['color'],
            ])
            ->values()
            ->all();

        $totalSkills = count($competencies);
        $certifiedSkills = collect($competencies)->where('is_certified', true)->count();
        $masterySkills = $levelCounts['mastery'];
        $pendingTasks = $assignments->filter(
            fn ($a) => !in_array($a->status, ['COMPLETED', 'EXPIRED'], true)
        )->count();
        $completionRate = $totalSkills > 0 ? (int) round(($certifiedSkills / $totalSkills) * 100) : 0;

        if ($totalSkills === 0) {
            $overallLevel = 'No Skills Assigned';
            $overallDescription = 'You currently have no assigned training competencies.';
            $overallTone = 'slate';
        } elseif ($masterySkills === $totalSkills) {
            $overallLevel = 'Mastery (Star Performer)';
            $overallDescription = 'All assigned competencies are certified at 90% or above.';
            $overallTone = 'amber';
        } elseif ($certifiedSkills === $totalSkills && ($levelCounts['mastery'] + $levelCounts['proficient']) === $totalSkills) {
            $overallLevel = 'Proficient Practitioner';
            $overallDescription = 'All assigned competencies are certified with strong proficiency.';
            $overallTone = 'emerald';
        } elseif ($certifiedSkills >= ($totalSkills / 2)) {
            $overallLevel = 'Competent Contributor';
            $overallDescription = 'Half or more of your competencies are certified. Complete pending tasks to level up.';
            $overallTone = 'sky';
        } elseif ($levelCounts['needs_retraining'] > 0) {
            $overallLevel = 'Needs Retraining';
            $overallDescription = 'One or more assigned assessments require attention or remedial retraining.';
            $overallTone = 'rose';
        } else {
            $overallLevel = 'Developing';
            $overallDescription = 'Complete your pending assessments to build your verified skill profile.';
            $overallTone = 'violet';
        }

        // Sanitize expired self-result scores/answers on the assignments prop
        foreach ($assignments as $assign) {
            $passedAttempt = $assign->testAttempts->firstWhere('result', 'PASSED');
            $isExpired = $passedAttempt ? $passedAttempt->isSelfResultExpired() : false;
            $expiresAt = $passedAttempt ? $passedAttempt->selfResultExpiresAt()?->toIso8601String() : null;

            $assign->setAttribute('self_result_expired', $isExpired);
            $assign->setAttribute('self_result_expires_at', $expiresAt);

            if ($isExpired) {
                $assign->testAttempts->each(function ($attempt) {
                    $attempt->setAttribute('score', null);
                    $attempt->setAttribute('max_score', null);
                    $attempt->setAttribute('percentage', null);
                    $attempt->setAttribute('grader_notes', null);
                    $attempt->setRelation('answers', collect());
                });
            }
        }

        return Inertia::render('Training/Employee/MyTrainings', [
            'assignments' => $assignments,
            'employeeProfile' => [
                'name' => $user->name,
                'department' => $user->department?->name ?? 'Unassigned Department',
                'office_position' => $user->officePosition?->name ?? 'Staff Member',
            ],
            'skillDashboard' => [
                'summary' => [
                    'total_skills' => $totalSkills,
                    'certified_skills' => $certifiedSkills,
                    'mastery_skills' => $masterySkills,
                    'pending_tasks' => $pendingTasks,
                    'completion_rate' => $completionRate,
                    'overall_level' => $overallLevel,
                    'overall_description' => $overallDescription,
                    'overall_tone' => $overallTone,
                ],
                'level_distribution' => $levelDistribution,
                'category_breakdown' => $categoryBreakdown,
                'competencies' => $competencies,
            ],
        ]);
    }

    public function takeTest(Request $request, TrainingAssignment $assignment, Test $test): Response
    {
        $canViewAnyAttempt = $request->user()->can('training.attempt.view') || $request->user()->can('training.catalog.view');
        abort_if($assignment->user_id !== $request->user()->id && !$canViewAnyAttempt, 403, 'Unauthorized');

        // Check if session is approved before unlocking test for FULL_TRAINING
        if ($assignment->assignment_type === 'FULL_TRAINING' && !$canViewAnyAttempt) {
            $latestParticipant = $assignment->sessionParticipants()->latest('id')->with('session')->first();
            if ($latestParticipant) {
                if ($latestParticipant->attendance_status === 'ABSENT') {
                    abort(403, 'You were marked absent for this training session. Please attend the rescheduled session before taking the assessment.');
                }
                $session = $latestParticipant->session;
                $isApproved = ($session && ($session->approved_at !== null || in_array($session->status, ['APPROVED', 'COMPLETED'])));
                if (!$isApproved) {
                    abort(403, 'This assessment is locked until the trainer finishes and approves the training session.');
                }
            }
        }

        $assignment->load(['training.category', 'sessionParticipants.session', 'user.department', 'user.officePosition']);

        // Load test sections, questions and options (without secret answer keys)
        $test->load([
            'sections',
            'questions' => function ($q) {
                $q->orderBy('test_has_questions.sort_order')->with(['options' => function ($opt) {
                    $opt->select(['id', 'test_question_id', 'answer', 'sort_order'])->orderBy('sort_order');
                }]);
            },
        ]);

        $sanitizeQuestionForEmployee = function ($question) {
            $question->reference_answer = null;
            if (is_array($question->answer_config)) {
                $config = $question->answer_config;
                unset($config['accepted_answers']);
                if (isset($config['blanks']) && is_array($config['blanks'])) {
                    $config['blanks'] = array_map(function ($blank) {
                        if (is_array($blank)) {
                            unset($blank['expected_answer']);
                        }
                        return $blank;
                    }, $config['blanks']);
                }
                $question->answer_config = $config;
            }
            return $question;
        };

        // Preserve section order while shuffling questions within each section;
        // unsectioned tests shuffle all questions together (preserving random card order).
        if ($test->sections->isNotEmpty()) {
            $orderedQuestions = collect();
            foreach ($test->sections as $section) {
                $sectionQuestions = $test->questions
                    ->filter(fn($q) => (int) ($q->pivot->test_section_id ?? 0) === (int) $section->id)
                    ->shuffle()
                    ->values();
                $orderedQuestions = $orderedQuestions->concat($sectionQuestions);
            }
            $unsectioned = $test->questions
                ->filter(fn($q) => empty($q->pivot->test_section_id))
                ->shuffle()
                ->values();
            $shuffledQuestions = $orderedQuestions->concat($unsectioned)->values();
        } else {
            $shuffledQuestions = $test->questions->shuffle()->values();
        }

        foreach ($shuffledQuestions as $question) {
            $sanitizeQuestionForEmployee($question);
            if (in_array($question->question_type, ['MULTIPLE_CHOICE', 'MULTI_SELECT'], true)) {
                $question->setRelation('options', $question->options->shuffle()->values());
            }
        }

        $test->setRelation('questions', $shuffledQuestions);

        // Load evaluated attempts with questions and their answers (strip rubric/expected keys for employees)
        $previousAttempts = TestAttempt::query()
            ->where('training_assignment_id', $assignment->id)
            ->where('test_id', $test->id)
            ->with([
                'user.department',
                'user.officePosition',
                'grader:id,name',
                'session.trainer',
                'answers.selectedOption',
                'answers.question.options',
            ])
            ->latest()
            ->get();

        foreach ($previousAttempts as $att) {
            foreach ($att->answers as $ans) {
                if ($ans->question) {
                    $sanitizeQuestionForEmployee($ans->question);
                }
            }
        }

        $isSelfView = ($assignment->user_id === $request->user()->id);
        $passedAttempt = $previousAttempts->firstWhere('result', 'PASSED');
        if ($isSelfView && $passedAttempt && $passedAttempt->isSelfResultExpired()) {
            abort(403, 'Result viewing period has expired. Passed assessment results can only be viewed within 2 days after grading is finalized.');
        }

        return Inertia::render('Training/Employee/TakeTest', [
            'assignment' => $assignment,
            'test' => $test,
            'previousAttempts' => $previousAttempts,
            'canViewAttempts' => $canViewAnyAttempt,
            'selfResultExpiresAt' => ($isSelfView && $passedAttempt)
                ? $passedAttempt->selfResultExpiresAt()?->toIso8601String()
                : null,
        ]);
    }

    protected function assertCanSubmitAssignment(Request $request, TrainingAssignment $assignment): void
    {
        abort_if($assignment->user_id !== $request->user()->id, 403, 'Unauthorized');

        if ($assignment->assignment_type === 'FULL_TRAINING') {
            $latestParticipant = $assignment->sessionParticipants()->latest('id')->with('session')->first();
            if ($latestParticipant) {
                if ($latestParticipant->attendance_status === 'ABSENT') {
                    abort(403, 'You were marked absent for this training session. Please attend the rescheduled session before taking the assessment.');
                }
                $session = $latestParticipant->session;
                $isApproved = ($session && ($session->approved_at !== null || in_array($session->status, ['APPROVED', 'COMPLETED'])));
                if (!$isApproved) {
                    abort(403, 'This assessment is locked until the trainer finishes and approves the training session.');
                }
            }
        }
    }

    public function uploadEvidence(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        TestEvidenceImageService $imageService
    ): JsonResponse {
        $this->assertCanSubmitAssignment($request, $assignment);

        $request->validate([
            'photo' => ['required', 'file', 'image', 'mimes:jpeg,jpg,png,webp,gif', 'max:20480'],
            'question_id' => ['nullable', 'integer'],
        ]);

        $meta = $imageService->store(
            $request->file('photo'),
            $assignment->id,
            $request->user()->id,
            1600
        );

        return response()->json($meta, 201);
    }

    public function deleteEvidence(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        TestEvidenceImageService $imageService
    ): JsonResponse {
        $this->assertCanSubmitAssignment($request, $assignment);

        $validated = $request->validate([
            'path' => ['required', 'string', 'max:500'],
        ]);

        abort_unless(
            TestEvidenceImageService::isValidPathForUser($validated['path'], $assignment->id, $request->user()->id),
            403,
            'Unauthorized photo path.'
        );

        $imageService->delete($validated['path'], $assignment->id, $request->user()->id);

        return response()->json(['deleted' => true]);
    }

    protected function meaningfulTextLength(string $value): int
    {
        $trimmed = trim($value);
        if ($trimmed === '') {
            return 0;
        }
        $cleaned = preg_replace('/[-_.\s,;:!?\'"()\[\]{}\/\\\\]/u', '', $trimmed);
        if ($cleaned === null || $cleaned === '') {
            return 0;
        }
        return mb_strlen($cleaned, 'UTF-8');
    }

    protected function validateSubmittedAnswerRules(Test $test, array $submittedAnswers, TrainingAssignment $assignment, int $userId): ?string
    {
        $test->loadMissing(['questions' => fn($q) => $q->orderBy('test_has_questions.sort_order')]);

        foreach ($test->questions as $idx => $question) {
            $qNum = $idx + 1;
            $qType = $question->question_type;
            $cfg = is_array($question->answer_config) ? $question->answer_config : [];
            $rawAnswer = $submittedAnswers[$question->id] ?? null;

            if (!in_array($qType, ['SHORT_ANSWER', 'FILL_IN_BLANKS', 'LONG_ANSWER'], true)) {
                continue;
            }

            $allowPhoto = !empty($cfg['allow_photo_upload']);
            $requirePhoto = $allowPhoto && !empty($cfg['require_photo_upload']);
            $verifiedPhotoCount = 0;

            if ($allowPhoto && is_array($rawAnswer) && is_array($rawAnswer['attachments'] ?? null)) {
                foreach ($rawAnswer['attachments'] as $item) {
                    if (!is_array($item)) {
                        continue;
                    }
                    $path = isset($item['path']) ? (string) $item['path'] : '';
                    if (TestEvidenceImageService::isValidPathForUser($path, $assignment->id, $userId)) {
                        $verifiedPhotoCount++;
                    }
                }
            }
            $hasPhoto = $verifiedPhotoCount > 0;

            if ($requirePhoto && !$hasPhoto) {
                return "Question #{$qNum}: Please upload at least one photo evidence.";
            }

            if ($qType === 'SHORT_ANSWER' || $qType === 'LONG_ANSWER') {
                $isRequired = !empty($cfg['is_required']);
                $minLength = max(0, (int) ($cfg['min_length'] ?? 0));
                $rawText = is_array($rawAnswer) ? (string) ($rawAnswer['text'] ?? '') : (string) ($rawAnswer ?? '');
                $trimmed = trim($rawText);
                $meaningful = $this->meaningfulTextLength($rawText);
                $satisfiedByPhoto = $allowPhoto && $hasPhoto && $minLength === 0;

                if ($isRequired && !$satisfiedByPhoto && $meaningful === 0) {
                    return $trimmed !== ''
                        ? "Question #{$qNum}: Please enter a valid answer (placeholders like \"-\" or \"...\" are not accepted)."
                        : "Question #{$qNum}: This answer is required.";
                }

                if ($minLength > 0) {
                    if ($isRequired && $meaningful < $minLength) {
                        return ($trimmed !== '' && $meaningful === 0)
                            ? "Question #{$qNum}: Please enter at least {$minLength} characters (placeholders like \"-\" are not accepted)."
                            : "Question #{$qNum}: Please enter at least {$minLength} characters (currently {$meaningful}).";
                    }
                    if (!$isRequired && $trimmed !== '' && $meaningful < $minLength) {
                        return $meaningful === 0
                            ? "Question #{$qNum}: Please enter at least {$minLength} characters (placeholders like \"-\" are not accepted)."
                            : "Question #{$qNum}: Please enter at least {$minLength} characters (currently {$meaningful}).";
                    }
                }
            } elseif ($qType === 'FILL_IN_BLANKS') {
                $blanks = is_array($cfg['blanks'] ?? null) ? $cfg['blanks'] : [];
                $submittedValues = [];
                $working = '';

                if (is_array($rawAnswer)) {
                    if (array_key_exists('values', $rawAnswer) || array_key_exists('working', $rawAnswer) || array_key_exists('attachments', $rawAnswer)) {
                        $rawValues = is_array($rawAnswer['values'] ?? null) ? $rawAnswer['values'] : [];
                        $working = (string) ($rawAnswer['working'] ?? '');
                    } else {
                        $rawValues = $rawAnswer;
                    }
                    foreach ($rawValues as $k => $v) {
                        $submittedValues[(string) $k] = (string) $v;
                    }
                }

                foreach ($blanks as $bIdx => $blank) {
                    $bKey = (string) ($blank['key'] ?? '');
                    $label = !empty($blank['label']) ? '"' . trim((string) $blank['label']) . '"' : 'Blank #' . ($bIdx + 1);
                    $bRequired = !empty($blank['is_required']);
                    $bMin = max(0, (int) ($blank['min_length'] ?? 0));
                    $rawVal = (string) ($submittedValues[$bKey] ?? '');
                    $trimmedVal = trim($rawVal);
                    $meaningful = $this->meaningfulTextLength($rawVal);
                    $satisfiedByPhoto = $allowPhoto && $hasPhoto && $bMin === 0;

                    if ($bRequired && !$satisfiedByPhoto && $meaningful === 0) {
                        return $trimmedVal !== ''
                            ? "Question #{$qNum} ({$label}): Please enter a valid answer (placeholders like \"-\" are not accepted)."
                            : "Question #{$qNum} ({$label}): This field is required.";
                    }

                    if ($bMin > 0) {
                        if ($bRequired && $meaningful < $bMin) {
                            return ($trimmedVal !== '' && $meaningful === 0)
                                ? "Question #{$qNum} ({$label}): Requires at least {$bMin} characters (placeholders like \"-\" are not accepted)."
                                : "Question #{$qNum} ({$label}): Requires at least {$bMin} characters (currently {$meaningful}).";
                        }
                        if (!$bRequired && $trimmedVal !== '' && $meaningful < $bMin) {
                            return $meaningful === 0
                                ? "Question #{$qNum} ({$label}): Requires at least {$bMin} characters (placeholders like \"-\" are not accepted)."
                                : "Question #{$qNum} ({$label}): Requires at least {$bMin} characters (currently {$meaningful}).";
                        }
                    }
                }

                if (!empty($cfg['require_working'])) {
                    $workingRequired = !empty($cfg['working_required']);
                    $workingMin = max(0, (int) ($cfg['working_min_length'] ?? 0));
                    $trimmedWorking = trim($working);
                    $meaningfulWorking = $this->meaningfulTextLength($working);
                    $satisfiedWorkingByPhoto = $allowPhoto && $hasPhoto && $workingMin === 0;

                    if ($workingRequired && !$satisfiedWorkingByPhoto && $meaningfulWorking === 0) {
                        return $trimmedWorking !== ''
                            ? "Question #{$qNum}: Please show your working / steps (placeholders like \"-\" are not accepted)."
                            : "Question #{$qNum}: Step-by-step working is required.";
                    }

                    if ($workingMin > 0) {
                        if ($workingRequired && $meaningfulWorking < $workingMin) {
                            return ($trimmedWorking !== '' && $meaningfulWorking === 0)
                                ? "Question #{$qNum}: Step-by-step working requires at least {$workingMin} characters (placeholders like \"-\" are not accepted)."
                                : "Question #{$qNum}: Step-by-step working requires at least {$workingMin} characters (currently {$meaningfulWorking}).";
                        }
                        if (!$workingRequired && $trimmedWorking !== '' && $meaningfulWorking < $workingMin) {
                            return $meaningfulWorking === 0
                                ? "Question #{$qNum}: Step-by-step working requires at least {$workingMin} characters (placeholders like \"-\" are not accepted)."
                                : "Question #{$qNum}: Step-by-step working requires at least {$workingMin} characters (currently {$meaningfulWorking}).";
                        }
                    }
                }
            }
        }

        return null;
    }

    public function submitTest(
        Request $request,
        TrainingAssignment $assignment,
        Test $test,
        TestEvaluationService $evaluationService
    ): RedirectResponse {
        $this->assertCanSubmitAssignment($request, $assignment);

        $validated = $request->validate([
            'answers' => ['required', 'array'],
            'training_session_id' => ['nullable', 'integer', 'exists:training_sessions,id'],
            'auto_submitted' => ['nullable', 'boolean'],
        ]);

        if (!$request->boolean('auto_submitted')) {
            $ruleError = $this->validateSubmittedAnswerRules(
                $test,
                $validated['answers'],
                $assignment,
                $request->user()->id
            );
            if ($ruleError !== null) {
                return back()->withErrors(['answers' => $ruleError]);
            }
        }

        $attempt = $evaluationService->startAttempt(
            test: $test,
            user: $request->user(),
            assignment: $assignment,
            sessionId: $validated['training_session_id'] ?? null
        );

        $result = $evaluationService->submitAttempt($attempt, $validated['answers']);

        if (!empty($result['pending_grading'])) {
            $message = 'Test submitted! Your auto-graded answers are recorded and written answers are awaiting review by an assigned grader.';
        } else {
            $message = $result['passed']
                ? ($result['requirement_completed']
                    ? 'Congratulations! You passed the test and completed the training requirement.'
                    : 'You passed the test! Training requirement will be completed upon attendance verification.')
                : (!empty($result['limit_reached'])
                    ? 'Test submitted. You did not achieve the required passing score and have reached the maximum attempt limit.'
                    : 'Test submitted. Unfortunately, you did not achieve the required passing score. You may retake the test.');
        }

        return redirect()
            ->route('training.employee.take-test', ['assignment' => $assignment->id, 'test' => $test->id])
            ->with('message', $message);
    }
}
