<?php

namespace App\Services\Training;

use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

class QuestionPersistenceService
{
    /**
     * Canonical validation rules for all 6 question types.
     * Pass $prefix = '' for a single question payload or 'questions.*.' for bulk sync payloads.
     */
    public function validationRules(string $prefix = 'questions.*.'): array
    {
        return [
            "{$prefix}id" => ['nullable'],
            "{$prefix}scope" => ['nullable', 'string', 'in:document,catalog,global'],
            "{$prefix}company_document_id" => ['nullable', 'integer', 'exists:company_documents,id'],
            "{$prefix}document_section_reference" => ['nullable', 'string', 'max:255'],
            "{$prefix}section_key" => ['nullable', 'string', 'max:100'],
            "{$prefix}test_section_id" => ['nullable', 'integer'],
            "{$prefix}question" => ['required', 'string'],
            "{$prefix}question_type" => ['required', 'string', 'in:MULTIPLE_CHOICE,TRUE_FALSE,MULTI_SELECT,SHORT_ANSWER,FILL_IN_BLANKS,LONG_ANSWER'],
            "{$prefix}marks" => ['required', 'numeric', 'min:0.1'],
            "{$prefix}answer_config" => ['nullable', 'array'],
            "{$prefix}reference_answer" => ['nullable', 'string'],
            "{$prefix}requires_manual_grading" => ['nullable', 'boolean'],
            "{$prefix}options" => ['nullable', 'array'],
            "{$prefix}options.*.id" => ['nullable'],
            "{$prefix}options.*.answer" => ["required_with:{$prefix}options", 'string'],
            "{$prefix}options.*.is_correct" => ["required_with:{$prefix}options", 'boolean'],
        ];
    }

    /**
     * Type-specific semantic validation across a list of question payloads.
     * Returns null when valid, or an error message string when invalid.
     */
    public function validateSemanticRules(array $questions): ?string
    {
        foreach (array_values($questions) as $qIndex => $qData) {
            $qNum = $qIndex + 1;
            $qType = $qData['question_type'] ?? 'MULTIPLE_CHOICE';

            if (in_array($qType, TestQuestion::OBJECTIVE_TYPES, true)) {
                $options = $qData['options'] ?? [];
                if (!is_array($options) || count($options) < 2) {
                    return "Question #{$qNum} must have at least 2 options.";
                }
                $hasCorrect = collect($options)->contains(fn ($opt) => !empty($opt['is_correct']));
                if (!$hasCorrect) {
                    return 'Every question must have at least one marked correct answer.';
                }
            } elseif ($qType === 'FILL_IN_BLANKS') {
                $blanks = $qData['answer_config']['blanks'] ?? [];
                if (!is_array($blanks) || count($blanks) < 1) {
                    return "Question #{$qNum} (Fill in Blanks) must define at least 1 blank field.";
                }
                foreach ($blanks as $bIdx => $blank) {
                    if (!isset($blank['key']) || trim((string) $blank['key']) === '') {
                        return "Question #{$qNum} blank #" . ($bIdx + 1) . ' is missing a key.';
                    }
                }
            }
        }

        return null;
    }

    /**
     * Normalize answer_config and compute authoritative requires_manual_grading flag.
     *
     * @return array{answer_config: array|null, requires_manual_grading: bool}
     */
    public function normalizeAnswerConfig(string $questionType, mixed $rawConfig): array
    {
        $config = is_array($rawConfig) ? $rawConfig : [];

        if ($questionType === 'SHORT_ANSWER') {
            $accepted = array_values(array_filter(
                array_map(fn ($v) => trim((string) $v), $config['accepted_answers'] ?? []),
                fn ($v) => $v !== ''
            ));
            $allowPhoto = !empty($config['allow_photo_upload']);
            $requirePhoto = $allowPhoto && !empty($config['require_photo_upload']);
            $maxPhotos = max(1, min(5, (int) ($config['max_photos'] ?? 2)));
            $autoGrade = !$allowPhoto && !empty($config['auto_grade']) && !empty($accepted);

            return [
                'answer_config' => [
                    'input_type' => ($config['input_type'] ?? 'text') === 'number' ? 'number' : 'text',
                    'unit' => isset($config['unit']) ? trim((string) $config['unit']) : '',
                    'auto_grade' => $autoGrade,
                    'case_sensitive' => !empty($config['case_sensitive']),
                    'accepted_answers' => $accepted,
                    'is_required' => !empty($config['is_required']),
                    'min_length' => max(0, min(5000, (int) ($config['min_length'] ?? 0))),
                    'allow_photo_upload' => $allowPhoto,
                    'require_photo_upload' => $requirePhoto,
                    'max_photos' => $maxPhotos,
                ],
                'requires_manual_grading' => !$autoGrade,
            ];
        }

        if ($questionType === 'FILL_IN_BLANKS') {
            $blanks = [];
            foreach (($config['blanks'] ?? []) as $blank) {
                $blanks[] = [
                    'key' => trim((string) ($blank['key'] ?? '')),
                    'label' => isset($blank['label']) ? trim((string) $blank['label']) : '',
                    'input_type' => ($blank['input_type'] ?? 'text') === 'number' ? 'number' : 'text',
                    'unit' => isset($blank['unit']) ? trim((string) $blank['unit']) : '',
                    'expected_answer' => isset($blank['expected_answer']) ? trim((string) $blank['expected_answer']) : '',
                    'is_required' => !empty($blank['is_required']),
                    'min_length' => max(0, min(2000, (int) ($blank['min_length'] ?? 0))),
                ];
            }
            $requireWorking = !empty($config['require_working']);
            $allowPhoto = !empty($config['allow_photo_upload']);
            $requirePhoto = $allowPhoto && !empty($config['require_photo_upload']);
            $maxPhotos = max(1, min(5, (int) ($config['max_photos'] ?? 2)));
            $allBlanksHaveExpected = !empty($blanks) && collect($blanks)->every(fn ($b) => $b['expected_answer'] !== '');
            $autoGrade = !$requireWorking && !$allowPhoto && !empty($config['auto_grade']) && $allBlanksHaveExpected;

            return [
                'answer_config' => [
                    'blanks' => $blanks,
                    'require_working' => $requireWorking,
                    'working_required' => $requireWorking && !empty($config['working_required']),
                    'working_min_length' => $requireWorking ? max(0, min(5000, (int) ($config['working_min_length'] ?? 0))) : 0,
                    'auto_grade' => $autoGrade,
                    'case_sensitive' => !empty($config['case_sensitive']),
                    'allow_photo_upload' => $allowPhoto,
                    'require_photo_upload' => $requirePhoto,
                    'max_photos' => $maxPhotos,
                ],
                'requires_manual_grading' => !$autoGrade,
            ];
        }

        if ($questionType === 'LONG_ANSWER') {
            $allowPhoto = !empty($config['allow_photo_upload']);
            $requirePhoto = $allowPhoto && !empty($config['require_photo_upload']);
            $maxPhotos = max(1, min(5, (int) ($config['max_photos'] ?? 2)));

            return [
                'answer_config' => [
                    'placeholder' => isset($config['placeholder']) ? trim((string) $config['placeholder']) : '',
                    'is_required' => !empty($config['is_required']),
                    'min_length' => max(0, min(5000, (int) ($config['min_length'] ?? 0))),
                    'allow_photo_upload' => $allowPhoto,
                    'require_photo_upload' => $requirePhoto,
                    'max_photos' => $maxPhotos,
                ],
                'requires_manual_grading' => true,
            ];
        }

        return [
            'answer_config' => null,
            'requires_manual_grading' => false,
        ];
    }

    /**
     * Create or update a single TestQuestion and synchronize its options.
     */
    public function upsertQuestion(
        array $qData,
        User $actor,
        array $ownership,
        int $sortOrder,
        ?TestQuestion $existing = null
    ): TestQuestion {
        $qType = $qData['question_type'];
        $isObjective = in_array($qType, TestQuestion::OBJECTIVE_TYPES, true);
        $normalized = $this->normalizeAnswerConfig($qType, $qData['answer_config'] ?? null);

        $referenceAnswer = $isObjective
            ? null
            : (isset($qData['reference_answer']) && trim((string) $qData['reference_answer']) !== ''
                ? trim((string) $qData['reference_answer'])
                : null);

        $question = $existing ?? new TestQuestion(['created_by' => $actor->id]);

        foreach (['scope', 'company_document_id', 'word_document_id', 'test_id', 'training_id'] as $col) {
            if (array_key_exists($col, $ownership)) {
                $question->{$col} = $ownership[$col];
            }
        }

        $question->question = $qData['question'];
        $question->question_type = $qType;
        $question->answer_config = $normalized['answer_config'];
        $question->reference_answer = $referenceAnswer;
        $question->requires_manual_grading = $normalized['requires_manual_grading'];
        $question->marks = $qData['marks'];
        if (array_key_exists('document_section_reference', $qData)) {
            $question->document_section_reference = $qData['document_section_reference'] ?? null;
        }
        $question->sort_order = $sortOrder;
        $question->updated_by = $actor->id;
        $question->save();

        if ($isObjective) {
            $existingOptionIds = [];
            foreach (($qData['options'] ?? []) as $oIndex => $oData) {
                $optionId = !empty($oData['id']) && is_numeric($oData['id']) ? (int) $oData['id'] : null;

                $option = $optionId ? TestOption::find($optionId) : null;
                if (!$option || (int) $option->test_question_id !== (int) $question->id) {
                    $option = new TestOption(['test_question_id' => $question->id]);
                }

                $option->answer = $oData['answer'];
                $option->is_correct = (bool) $oData['is_correct'];
                $option->sort_order = $oIndex + 1;
                $option->save();

                $existingOptionIds[] = $option->id;
            }

            TestOption::where('test_question_id', $question->id)
                ->whereNotIn('id', $existingOptionIds)
                ->delete();
        } else {
            TestOption::where('test_question_id', $question->id)->delete();
        }

        return $question;
    }

    /**
     * Transactionally sync all document-owned questions for a CompanyDocument or CompanyWordDocument.
     */
    public function syncDocumentQuestions(
        CompanyDocument|CompanyWordDocument $owner,
        array $questions,
        User $actor
    ): Collection {
        $ownerColumn = $owner instanceof CompanyWordDocument ? 'word_document_id' : 'company_document_id';

        DB::transaction(function () use ($owner, $ownerColumn, $questions, $actor): void {
            $existingQuestionIds = [];

            foreach (array_values($questions) as $qIndex => $qData) {
                $questionId = !empty($qData['id']) && is_numeric($qData['id']) ? (int) $qData['id'] : null;
                $existing = $questionId ? TestQuestion::find($questionId) : null;

                if (!$existing || (int) $existing->{$ownerColumn} !== (int) $owner->id) {
                    $existing = null;
                }

                $question = $this->upsertQuestion(
                    $qData,
                    $actor,
                    [
                        $ownerColumn => $owner->id,
                        'scope' => 'document',
                    ],
                    $qIndex + 1,
                    $existing
                );

                $existingQuestionIds[] = $question->id;
            }

            $deleteQuery = TestQuestion::where($ownerColumn, $owner->id);
            if (!empty($existingQuestionIds)) {
                $deleteQuery->whereNotIn('id', $existingQuestionIds);
            }
            $deleteQuery->delete();
        });

        return $owner->questions()
            ->with(['options', 'creator:id,name', 'updater:id,name'])
            ->orderBy('sort_order')
            ->get();
    }
}
