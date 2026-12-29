<?php

namespace App\Services\Training;

use App\Models\Training\Test;
use App\Models\Training\TestAnswer;
use App\Models\Training\TestAttempt;
use App\Models\Training\TestOption;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingSessionParticipant;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class TestEvaluationService
{
    public function __construct(
        protected TrainingAssignmentService $assignmentService
    ) {}

    /**
     * Start a new test attempt.
     */
    public function startAttempt(Test $test, User $user, TrainingAssignment $assignment, ?int $sessionId = null): TestAttempt
    {
        $attemptCount = TestAttempt::query()
            ->where('test_id', $test->id)
            ->where('training_assignment_id', $assignment->id)
            ->where('user_id', $user->id)
            ->count();

        if ($test->attempt_limit && $attemptCount >= $test->attempt_limit) {
            if ($assignment->status !== 'COMPLETED') {
                $assignment->update(['status' => 'FAILED']);
            }
            abort(422, "You have reached the maximum attempt limit ({$test->attempt_limit}) for this assessment.");
        }

        // When starting test, mark assignment as IN_PROGRESS if still PENDING
        if ($assignment->status === 'PENDING') {
            $assignment->update(['status' => 'IN_PROGRESS']);
        }

        return TestAttempt::create([
            'test_id' => $test->id,
            'user_id' => $user->id,
            'training_assignment_id' => $assignment->id,
            'training_session_id' => $sessionId,
            'attempt_number' => $attemptCount + 1,
            'started_at' => now(),
            'result' => 'IN_PROGRESS',
        ]);
    }

    /**
     * Extract and verify uploaded photo attachments belonging strictly to this assignment + user.
     */
    protected function extractVerifiedAttachments(mixed $rawAnswer, $question, TestAttempt $attempt): ?array
    {
        $config = is_array($question->answer_config) ? $question->answer_config : [];
        if (empty($config['allow_photo_upload']) || !is_array($rawAnswer)) {
            return null;
        }

        $items = $rawAnswer['attachments'] ?? null;
        if (!is_array($items) || empty($items)) {
            return null;
        }

        $maxPhotos = max(1, min(5, (int) ($config['max_photos'] ?? 2)));
        $verified = [];

        foreach ($items as $item) {
            if (count($verified) >= $maxPhotos) {
                break;
            }
            if (!is_array($item)) {
                continue;
            }
            $path = isset($item['path']) ? (string) $item['path'] : '';
            if (!TestEvidenceImageService::isValidPathForUser($path, (int) $attempt->training_assignment_id, (int) $attempt->user_id)) {
                continue;
            }

            $verified[] = [
                'path' => $path,
                'url' => '/storage/' . ltrim($path, '/'),
                'original_name' => isset($item['original_name']) ? mb_substr((string) $item['original_name'], 0, 255) : basename($path),
                'mime_type' => isset($item['mime_type']) ? mb_substr((string) $item['mime_type'], 0, 100) : 'image/jpeg',
                'size' => isset($item['size']) ? (int) $item['size'] : 0,
            ];
        }

        return !empty($verified) ? $verified : null;
    }

    /**
     * Normalize a text or numeric answer value for auto-grading comparison.
     */
    protected function normalizeAnswerValue(string $value, bool $caseSensitive = false, bool $isNumeric = false): string
    {
        $trimmed = trim(preg_replace('/\s+/u', ' ', $value) ?? $value);

        if ($isNumeric) {
            $stripped = str_replace([',', ' '], '', $trimmed);
            if ($stripped !== '' && is_numeric($stripped)) {
                $floatVal = (float) $stripped;
                // Preserve exact numeric equivalence (e.g. "4500000" == "4500000.0")
                return rtrim(rtrim(sprintf('%.6F', $floatVal), '0'), '.');
            }
        }

        return $caseSensitive ? $trimmed : mb_strtolower($trimmed, 'UTF-8');
    }

    /**
     * Submit and evaluate test answers across all 6 supported question types.
     */
    public function submitAttempt(TestAttempt $attempt, array $submittedAnswers): array
    {
        return DB::transaction(function () use ($attempt, $submittedAnswers) {
            $test = $attempt->test()->with(['questions.options'])->firstOrFail();
            $assignment = $attempt->assignment;

            $totalScore = 0.0;
            $maxScore = 0.0;
            $hasPendingGrading = false;

            foreach ($test->questions as $question) {
                $qMaxMarks = (float) $question->marks;
                $maxScore += $qMaxMarks;
                $rawAnswer = $submittedAnswers[$question->id] ?? null;

                $isCorrect = false;
                $marksObtained = 0.0;
                $selectedOptionId = null;
                $selectedOptionIds = [];
                $answerText = null;
                $answerJson = null;
                $verifiedAttachments = null;
                $gradingStatus = 'AUTO_GRADED';

                $qType = $question->question_type;
                $config = is_array($question->answer_config) ? $question->answer_config : [];

                if ($qType === 'MULTI_SELECT') {
                    if (is_array($rawAnswer)) {
                        $selectedOptionIds = array_values(array_filter(array_map('intval', $rawAnswer)));
                    } elseif ($rawAnswer !== null && $rawAnswer !== '') {
                        $selectedOptionIds = [(int) $rawAnswer];
                    }

                    $selectedOptionId = !empty($selectedOptionIds) ? $selectedOptionIds[0] : null;

                    $correctOptionIds = $question->options
                        ->where('is_correct', true)
                        ->pluck('id')
                        ->map(fn($id) => (int) $id)
                        ->sort()
                        ->values()
                        ->all();

                    $userChoiceIds = collect($selectedOptionIds)->sort()->values()->all();

                    if (!empty($correctOptionIds) && $userChoiceIds === $correctOptionIds) {
                        $isCorrect = true;
                        $marksObtained = $qMaxMarks;
                    }
                } elseif ($qType === 'SHORT_ANSWER') {
                    $text = is_array($rawAnswer) ? (string) ($rawAnswer['text'] ?? '') : (string) ($rawAnswer ?? '');
                    $answerText = trim($text);
                    $verifiedAttachments = $this->extractVerifiedAttachments($rawAnswer, $question, $attempt);

                    $acceptedAnswers = array_values(array_filter(
                        array_map(fn($v) => trim((string) $v), $config['accepted_answers'] ?? []),
                        fn($v) => $v !== ''
                    ));
                    $canAutoGrade = empty($config['allow_photo_upload'])
                        && empty($verifiedAttachments)
                        && !$question->requires_manual_grading
                        && !empty($config['auto_grade'])
                        && !empty($acceptedAnswers);

                    if ($canAutoGrade) {
                        $caseSensitive = !empty($config['case_sensitive']);
                        $isNumeric = ($config['input_type'] ?? 'text') === 'number';
                        $normalizedUser = $this->normalizeAnswerValue($answerText, $caseSensitive, $isNumeric);

                        foreach ($acceptedAnswers as $accepted) {
                            if ($normalizedUser !== '' && $normalizedUser === $this->normalizeAnswerValue($accepted, $caseSensitive, $isNumeric)) {
                                $isCorrect = true;
                                $marksObtained = $qMaxMarks;
                                break;
                            }
                        }
                    } else {
                        $gradingStatus = 'PENDING';
                        $hasPendingGrading = true;
                    }
                } elseif ($qType === 'FILL_IN_BLANKS') {
                    $blanks = is_array($config['blanks'] ?? null) ? $config['blanks'] : [];
                    $submittedValues = [];
                    $working = '';
                    $verifiedAttachments = $this->extractVerifiedAttachments($rawAnswer, $question, $attempt);

                    if (is_array($rawAnswer)) {
                        if (array_key_exists('values', $rawAnswer) || array_key_exists('working', $rawAnswer) || array_key_exists('attachments', $rawAnswer)) {
                            $rawValues = is_array($rawAnswer['values'] ?? null) ? $rawAnswer['values'] : [];
                            $working = trim((string) ($rawAnswer['working'] ?? ''));
                        } else {
                            $rawValues = $rawAnswer;
                        }
                        foreach ($rawValues as $k => $v) {
                            $submittedValues[(string) $k] = trim((string) $v);
                        }
                    }

                    $answerJson = [
                        'values' => $submittedValues,
                        'working' => $working,
                    ];
                    $answerText = $working !== '' ? $working : null;

                    $allBlanksHaveKey = !empty($blanks) && collect($blanks)->every(
                        fn($b) => isset($b['expected_answer']) && trim((string) $b['expected_answer']) !== ''
                    );
                    $canAutoGrade = empty($config['require_working'])
                        && empty($config['allow_photo_upload'])
                        && empty($verifiedAttachments)
                        && !$question->requires_manual_grading
                        && !empty($config['auto_grade'])
                        && $allBlanksHaveKey;

                    if ($canAutoGrade) {
                        $caseSensitive = !empty($config['case_sensitive']);
                        $matched = 0;
                        $totalBlanks = count($blanks);
                        foreach ($blanks as $blank) {
                            $bKey = (string) ($blank['key'] ?? '');
                            $bIsNumeric = ($blank['input_type'] ?? 'text') === 'number';
                            $expected = (string) ($blank['expected_answer'] ?? '');
                            $userVal = (string) ($submittedValues[$bKey] ?? '');
                            if (
                                $userVal !== '' &&
                                $this->normalizeAnswerValue($userVal, $caseSensitive, $bIsNumeric) ===
                                $this->normalizeAnswerValue($expected, $caseSensitive, $bIsNumeric)
                            ) {
                                $matched++;
                            }
                        }
                        $marksObtained = $totalBlanks > 0 ? round(($matched / $totalBlanks) * $qMaxMarks, 2) : 0.0;
                        $isCorrect = ($totalBlanks > 0 && $matched === $totalBlanks);
                    } else {
                        $gradingStatus = 'PENDING';
                        $hasPendingGrading = true;
                    }
                } elseif ($qType === 'LONG_ANSWER') {
                    $text = is_array($rawAnswer) ? (string) ($rawAnswer['text'] ?? '') : (string) ($rawAnswer ?? '');
                    $answerText = trim($text);
                    $verifiedAttachments = $this->extractVerifiedAttachments($rawAnswer, $question, $attempt);
                    $gradingStatus = 'PENDING';
                    $hasPendingGrading = true;
                } else {
                    // MULTIPLE_CHOICE or TRUE_FALSE
                    if (is_array($rawAnswer)) {
                        $selectedOptionId = !empty($rawAnswer) ? (int) reset($rawAnswer) : null;
                    } else {
                        $selectedOptionId = $rawAnswer ? (int) $rawAnswer : null;
                    }

                    if ($selectedOptionId) {
                        $selectedOptionIds = [$selectedOptionId];
                        $option = $question->options->firstWhere('id', $selectedOptionId);
                        if ($option && $option->is_correct) {
                            $isCorrect = true;
                            $marksObtained = $qMaxMarks;
                        }
                    }
                }

                $totalScore += $marksObtained;

                TestAnswer::updateOrCreate(
                    [
                        'test_attempt_id' => $attempt->id,
                        'test_question_id' => $question->id,
                    ],
                    [
                        'selected_option_id' => $selectedOptionId,
                        'selected_option_ids' => $selectedOptionIds,
                        'answer_text' => $answerText,
                        'answer_json' => $answerJson,
                        'attachments' => $verifiedAttachments,
                        'is_correct' => $isCorrect,
                        'marks_obtained' => $marksObtained,
                        'grading_status' => $gradingStatus,
                    ]
                );
            }

            $totalScore = round($totalScore, 2);
            $maxScore = round($maxScore, 2);
            $percentage = $maxScore > 0 ? round(($totalScore / $maxScore) * 100, 2) : 0.0;

            if ($hasPendingGrading) {
                $attempt->update([
                    'submitted_at' => now(),
                    'score' => $totalScore,
                    'max_score' => $maxScore,
                    'percentage' => $percentage,
                    'result' => 'PENDING_GRADING',
                    'grading_status' => 'PENDING',
                ]);

                if ($assignment->status !== 'COMPLETED') {
                    $assignment->update(['status' => 'IN_PROGRESS']);
                }

                return [
                    'attempt' => $attempt->fresh(['answers.selectedOption', 'answers.question']),
                    'total_score' => $totalScore,
                    'max_score' => $maxScore,
                    'percentage' => $percentage,
                    'passed' => false,
                    'pending_grading' => true,
                    'limit_reached' => false,
                    'requirement_completed' => false,
                ];
            }

            $passed = $percentage >= (float) $test->passing_score;
            $result = $passed ? 'PASSED' : 'FAILED';

            $attempt->update([
                'submitted_at' => now(),
                'score' => $totalScore,
                'max_score' => $maxScore,
                'percentage' => $percentage,
                'result' => $result,
                'grading_status' => 'COMPLETED',
                'graded_at' => now(),
            ]);

            $outcome = $this->applyPostEvaluationOutcome($attempt, $test, $assignment, $passed);

            return [
                'attempt' => $attempt->fresh(['answers.selectedOption', 'answers.question']),
                'total_score' => $totalScore,
                'max_score' => $maxScore,
                'percentage' => $percentage,
                'passed' => $passed,
                'pending_grading' => false,
                'limit_reached' => $outcome['limit_reached'],
                'requirement_completed' => $outcome['requirement_completed'],
            ];
        });
    }

    /**
     * Finalize manual grading for an attempt by an assigned catalog grader.
     */
    public function finalizeGrading(
        TestAttempt $attempt,
        User $grader,
        array $grades,
        ?string $graderNotes = null
    ): array {
        return DB::transaction(function () use ($attempt, $grader, $grades, $graderNotes) {
            $test = $attempt->test()->with('questions')->firstOrFail();
            $assignment = $attempt->assignment;
            $answers = $attempt->answers()->with('question')->get()->keyBy('id');

            $pivotMarks = [];
            foreach ($test->questions as $q) {
                $pivotMarks[$q->id] = (float) ($q->pivot->marks ?? $q->marks ?? 1.0);
            }

            foreach ($grades as $gradeItem) {
                $answerId = (int) ($gradeItem['answer_id'] ?? 0);
                $answer = $answers->get($answerId);
                if (!$answer) {
                    continue;
                }

                $maxMarks = (float) ($pivotMarks[$answer->test_question_id] ?? $answer->question?->marks ?? 1.0);
                $marks = (float) ($gradeItem['marks_obtained'] ?? 0);

                if ($marks < 0 || $marks > $maxMarks) {
                    abort(422, "Marks for question #{$answer->test_question_id} must be between 0 and {$maxMarks}.");
                }

                $answerPct = $maxMarks > 0 ? ($marks / $maxMarks) * 100 : 0.0;
                $isCorrect = $maxMarks > 0 && $answerPct >= (float) $test->passing_score;

                $answer->update([
                    'marks_obtained' => round($marks, 2),
                    'is_correct' => $isCorrect,
                    'grading_status' => 'MANUALLY_GRADED',
                    'grader_feedback' => isset($gradeItem['feedback']) ? trim((string) $gradeItem['feedback']) : null,
                    'graded_by' => $grader->id,
                    'graded_at' => now(),
                ]);
            }

            // Recalculate attempt totals from all persisted answers
            $freshAnswers = $attempt->answers()->with('question')->get();
            $totalScore = 0.0;
            $maxScore = 0.0;

            foreach ($test->questions as $q) {
                $maxScore += (float) ($pivotMarks[$q->id] ?? $q->marks ?? 1.0);
            }

            foreach ($freshAnswers as $ans) {
                $totalScore += (float) $ans->marks_obtained;
            }

            $totalScore = round($totalScore, 2);
            $maxScore = round($maxScore, 2);
            $percentage = $maxScore > 0 ? round(($totalScore / $maxScore) * 100, 2) : 0.0;
            $passed = $percentage >= (float) $test->passing_score;
            $result = $passed ? 'PASSED' : 'FAILED';

            $attempt->update([
                'score' => $totalScore,
                'max_score' => $maxScore,
                'percentage' => $percentage,
                'result' => $result,
                'grading_status' => 'COMPLETED',
                'graded_by' => $grader->id,
                'graded_at' => now(),
                'grader_notes' => $graderNotes !== null ? trim($graderNotes) : null,
            ]);

            $outcome = $this->applyPostEvaluationOutcome($attempt, $test, $assignment, $passed);

            return [
                'attempt' => $attempt->fresh(['answers.selectedOption', 'answers.question', 'grader']),
                'total_score' => $totalScore,
                'max_score' => $maxScore,
                'percentage' => $percentage,
                'passed' => $passed,
                'result' => $result,
                'limit_reached' => $outcome['limit_reached'],
                'requirement_completed' => $outcome['requirement_completed'],
            ];
        });
    }

    /**
     * Apply completion or failure/remedial rules once an attempt has a final PASSED/FAILED result.
     */
    protected function applyPostEvaluationOutcome(
        TestAttempt $attempt,
        Test $test,
        TrainingAssignment $assignment,
        bool $passed
    ): array {
        $isTestOnly = ($assignment->assignment_type === 'TEST_ONLY');

        $hasAttended = false;
        if (!$isTestOnly) {
            if ($attempt->training_session_id) {
                $participant = TrainingSessionParticipant::query()
                    ->where('training_session_id', $attempt->training_session_id)
                    ->where('user_id', $attempt->user_id)
                    ->first();
                $hasAttended = ($participant && $participant->attendance_status === 'ATTENDED');
            } else {
                $hasAttended = TrainingSessionParticipant::query()
                    ->where('training_assignment_id', $assignment->id)
                    ->where('user_id', $attempt->user_id)
                    ->where('attendance_status', 'ATTENDED')
                    ->exists();
            }
        }

        $totalAttempts = TestAttempt::query()
            ->where('training_assignment_id', $assignment->id)
            ->where('test_id', $test->id)
            ->count();

        $limitReached = (bool) ($test->attempt_limit && ($totalAttempts >= $test->attempt_limit));

        if ($passed && ($isTestOnly || $hasAttended)) {
            $assignment->update([
                'status' => 'COMPLETED',
                'completed_at' => now(),
            ]);
        } elseif ($passed) {
            $assignment->update([
                'status' => 'IN_PROGRESS',
            ]);
        } else {
            if ($limitReached) {
                $assignment->update([
                    'status' => 'FAILED',
                ]);

                $this->assignmentService->attachToRemedialSession($assignment, $attempt->training_session_id);
            } else {
                $assignment->update([
                    'status' => 'IN_PROGRESS',
                ]);
            }
        }

        return [
            'limit_reached' => $limitReached,
            'requirement_completed' => ($passed && ($isTestOnly || $hasAttended)),
        ];
    }
}
