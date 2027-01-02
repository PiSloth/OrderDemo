<?php

namespace App\Services\Training;

use App\Models\Training\Test;
use App\Models\Training\TestAttempt;
use App\Models\Training\TrainingAssignment;
use App\Models\User;
use Illuminate\Support\Collection;

class EmployeeTestTakingService
{
    public function assertCanViewTest(User $user, TrainingAssignment $assignment): bool
    {
        $canViewAnyAttempt = $user->can('training.attempt.view') || $user->can('training.catalog.view');
        abort_if($assignment->user_id !== $user->id && !$canViewAnyAttempt, 403, 'Unauthorized');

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

        return $canViewAnyAttempt;
    }

    public function assertCanSubmitAssignment(User $user, TrainingAssignment $assignment): void
    {
        abort_if($assignment->user_id !== $user->id, 403, 'Unauthorized');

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

    public function sanitizeQuestionForEmployee($question)
    {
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
    }

    public function loadSanitizedAttempts(TrainingAssignment $assignment, Test $test): Collection
    {
        $attempts = TestAttempt::query()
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

        foreach ($attempts as $att) {
            foreach ($att->answers as $ans) {
                if ($ans->question) {
                    $this->sanitizeQuestionForEmployee($ans->question);
                }
            }
        }

        return $attempts;
    }

    public function buildTakeTestPayload(User $user, TrainingAssignment $assignment, Test $test): array
    {
        $canViewAnyAttempt = $this->assertCanViewTest($user, $assignment);

        $assignment->load(['training.category', 'sessionParticipants.session', 'user.department', 'user.officePosition']);

        $test->load([
            'sections',
            'questions' => function ($q) {
                $q->orderBy('test_has_questions.sort_order')->with(['options' => function ($opt) {
                    $opt->select(['id', 'test_question_id', 'answer', 'sort_order'])->orderBy('sort_order');
                }]);
            },
        ]);

        // Preserve section order while shuffling questions within each section;
        // unsectioned tests shuffle all questions together.
        if ($test->sections->isNotEmpty()) {
            $orderedQuestions = collect();
            foreach ($test->sections as $section) {
                $sectionQuestions = $test->questions
                    ->filter(fn ($q) => (int) ($q->pivot->test_section_id ?? 0) === (int) $section->id)
                    ->shuffle()
                    ->values();
                $orderedQuestions = $orderedQuestions->concat($sectionQuestions);
            }
            $unsectioned = $test->questions
                ->filter(fn ($q) => empty($q->pivot->test_section_id))
                ->shuffle()
                ->values();
            $shuffledQuestions = $orderedQuestions->concat($unsectioned)->values();
        } else {
            $shuffledQuestions = $test->questions->shuffle()->values();
        }

        foreach ($shuffledQuestions as $question) {
            $this->sanitizeQuestionForEmployee($question);
            if (in_array($question->question_type, ['MULTIPLE_CHOICE', 'MULTI_SELECT'], true)) {
                $question->setRelation('options', $question->options->shuffle()->values());
            }
        }

        $test->setRelation('questions', $shuffledQuestions);

        $previousAttempts = $this->loadSanitizedAttempts($assignment, $test);

        $isSelfView = ($assignment->user_id === $user->id);
        $passedAttempt = $previousAttempts->firstWhere('result', 'PASSED');
        if ($isSelfView && $passedAttempt && $passedAttempt->isSelfResultExpired()) {
            abort(403, 'Result viewing period has expired. Passed assessment results can only be viewed within 2 days after grading is finalized.');
        }

        return [
            'assignment' => $assignment,
            'test' => $test,
            'previousAttempts' => $previousAttempts,
            'canViewAttempts' => $canViewAnyAttempt,
            'selfResultExpiresAt' => ($isSelfView && $passedAttempt)
                ? $passedAttempt->selfResultExpiresAt()?->toIso8601String()
                : null,
        ];
    }

    public function meaningfulTextLength(string $value): int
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

    public function validateSubmittedAnswerRules(Test $test, array $submittedAnswers, TrainingAssignment $assignment, int $userId): ?string
    {
        $test->loadMissing(['questions' => fn ($q) => $q->orderBy('test_has_questions.sort_order')]);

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

    public function buildSubmitMessage(array $result): string
    {
        if (!empty($result['pending_grading'])) {
            return 'Test submitted! Your auto-graded answers are recorded and written answers are awaiting review by an assigned grader.';
        }

        if (!empty($result['passed'])) {
            return !empty($result['requirement_completed'])
                ? 'Congratulations! You passed the test and completed the training requirement.'
                : 'You passed the test! Training requirement will be completed upon attendance verification.';
        }

        return !empty($result['limit_reached'])
            ? 'Test submitted. You did not achieve the required passing score and have reached the maximum attempt limit.'
            : 'Test submitted. Unfortunately, you did not achieve the required passing score. You may retake the test.';
    }
}
