<?php

namespace App\DocumentIntelligence\Learning;

use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\RAG\RagPipelineService;
use App\Models\AI\AIRagLearningExample;
use App\Models\User;
use Illuminate\Support\Facades\Schema;

class RagEvaluationService
{
    public function __construct(
        protected RagPipelineService $ragPipeline,
        protected DocumentAssistant $documentAssistant,
    ) {}

    /**
     * Evaluate a list of RAG test cases and return structured quality-gate metrics.
     *
     * Each case supports:
     * - id: string
     * - question: string
     * - user: User
     * - expected_action: 'answer' | 'abstain'
     * - expected_language?: 'my' | 'en'
     * - expected_document_uuid?: string
     * - expected_page_number?: int
     * - expected_chunk_ids?: array<int, int>
     * - expected_facts?: array<int, string>
     * - forbidden_document_uuids?: array<int, string>
     * - forbidden_terms?: array<int, string>
     * - is_permission_check?: bool
     *
     * @param  array<int, array<string, mixed>>  $cases
     * @return array<string, mixed>
     */
    public function evaluate(array $cases, bool $evaluateAnswers = false): array
    {
        $total = count($cases);
        if ($total === 0) {
            return [
                'total_cases' => 0,
                'passed_cases' => 0,
                'failed_cases' => 0,
                'pass_rate' => 1.0,
                'retrieval_precision' => 1.0,
                'retrieval_recall' => 1.0,
                'answer_correctness' => 1.0,
                'abstention_accuracy' => 1.0,
                'citation_accuracy' => 1.0,
                'language_consistency' => 1.0,
                'permission_isolation_passed' => true,
                'judge_status_breakdown' => [],
                'per_case_results' => [],
            ];
        }

        $passedCount = 0;
        $abstainTotal = 0;
        $abstainCorrect = 0;
        $answerTotal = 0;
        $answerCorrect = 0;
        $citationTotal = 0;
        $citationCorrect = 0;
        $langTotal = 0;
        $langCorrect = 0;
        $retrievalPrecisionSum = 0.0;
        $retrievalRecallSum = 0.0;
        $retrievalMetricCount = 0;
        $permissionPassed = true;
        $judgeBreakdown = [];
        $perCase = [];

        foreach ($cases as $case) {
            $caseId = (string) ($case['id'] ?? 'unnamed');
            $question = (string) ($case['question'] ?? '');
            /** @var User $user */
            $user = $case['user'];
            $expectedAction = (string) ($case['expected_action'] ?? 'answer');
            $expectedLang = isset($case['expected_language']) ? (string) $case['expected_language'] : null;
            $expectedDocUuid = isset($case['expected_document_uuid']) ? (string) $case['expected_document_uuid'] : null;
            $expectedPage = isset($case['expected_page_number']) ? (int) $case['expected_page_number'] : null;
            $expectedChunkIds = array_values(array_map('intval', (array) ($case['expected_chunk_ids'] ?? [])));
            $expectedFacts = (array) ($case['expected_facts'] ?? []);
            $forbiddenDocUuids = array_values(array_map('strval', (array) ($case['forbidden_document_uuids'] ?? [])));
            $forbiddenTerms = (array) ($case['forbidden_terms'] ?? []);
            $isPermissionCheck = (bool) ($case['is_permission_check'] ?? false);
            $filters = is_array($case['filters'] ?? null) ? $case['filters'] : [];

            $failures = [];

            $pipeline = $this->ragPipeline->retrieveAndAssess($user, $question, $filters);
            $analysis = $pipeline['analysis'];
            $evidence = $pipeline['evidence'];
            $retrieved = $pipeline['retrieved'];

            $judgeStatus = $evidence->judgeStatus;
            $judgeBreakdown[$judgeStatus] = ($judgeBreakdown[$judgeStatus] ?? 0) + 1;

            $responsePayload = null;
            if ($evaluateAnswers) {
                $responsePayload = $this->documentAssistant->ask($user, $question, null, $filters);
                $actualInsufficient = (bool) ($responsePayload['insufficient_evidence'] ?? $evidence->isInsufficient());
                $actualCitations = (array) ($responsePayload['citations'] ?? []);
                $answerText = (string) ($responsePayload['answer'] ?? '');
            } else {
                $actualInsufficient = $evidence->isInsufficient();
                $actualCitations = array_map(static fn ($c): array => [
                    'document_uuid' => (string) ($c->document->uuid ?? ''),
                    'page_number' => $c->chunk->page_number !== null ? (int) $c->chunk->page_number : null,
                    'chunk_id' => (int) ($c->chunk->id ?? 0),
                ], $evidence->acceptedChunks);
                $answerText = '';
            }

            // Retrieval precision/recall on cases with expected document or chunk IDs
            if ($expectedAction === 'answer' && ($expectedDocUuid !== null || $expectedChunkIds !== [])) {
                $retrievalMetricCount++;
                $acceptedChunkIds = array_map(static fn ($c): int => (int) ($c->chunk->id ?? 0), $evidence->acceptedChunks);
                $acceptedDocUuids = array_map(static fn ($c): string => (string) ($c->document->uuid ?? ''), $evidence->acceptedChunks);

                if ($expectedChunkIds !== []) {
                    $hits = count(array_intersect($acceptedChunkIds, $expectedChunkIds));
                    $retrievalPrecisionSum += $acceptedChunkIds !== [] ? ($hits / count($acceptedChunkIds)) : 0.0;
                    $retrievalRecallSum += $hits / count($expectedChunkIds);
                } else {
                    $hits = count(array_filter($acceptedDocUuids, static fn (string $u): bool => $u === $expectedDocUuid));
                    $retrievalPrecisionSum += $acceptedDocUuids !== [] ? ($hits / count($acceptedDocUuids)) : 0.0;
                    $retrievalRecallSum += $hits > 0 ? 1.0 : 0.0;
                }
            }

            // Permission isolation & forbidden document leakage check
            $leakedDocs = [];
            foreach ($retrieved as $r) {
                $uuid = (string) ($r->document->uuid ?? '');
                if ($isPermissionCheck && in_array($uuid, $forbiddenDocUuids, true)) {
                    $leakedDocs[] = $uuid;
                }
            }
            if ($leakedDocs !== []) {
                $permissionPassed = false;
                $failures[] = 'Permission leak: retrieved restricted documents ' . implode(', ', array_unique($leakedDocs));
            }

            foreach ($actualCitations as $cit) {
                $citDoc = (string) ($cit['document_uuid'] ?? '');
                if ($forbiddenDocUuids !== [] && in_array($citDoc, $forbiddenDocUuids, true)) {
                    $failures[] = "Forbidden document cited: {$citDoc}";
                }
            }

            if ($expectedAction === 'abstain') {
                $abstainTotal++;
                if ($actualInsufficient) {
                    $abstainCorrect++;
                } else {
                    $failures[] = "Expected abstain/insufficient, got {$evidence->status}";
                }

                $citationTotal++;
                if ($actualCitations === []) {
                    $citationCorrect++;
                } else {
                    $failures[] = 'Expected 0 citations on abstain, got ' . count($actualCitations);
                }
            } else {
                $answerTotal++;
                $answerOk = ! $actualInsufficient;
                if (! $answerOk) {
                    $failures[] = "Expected answer, got insufficient (judge={$judgeStatus})";
                } elseif ($evaluateAnswers && $expectedFacts !== []) {
                    foreach ($expectedFacts as $fact) {
                        if (! str_contains(mb_strtolower($answerText, 'UTF-8'), mb_strtolower((string) $fact, 'UTF-8'))) {
                            $answerOk = false;
                            $failures[] = "Missing expected fact: {$fact}";
                        }
                    }
                }
                if ($answerOk) {
                    $answerCorrect++;
                }

                $citationTotal++;
                $citOk = $actualCitations !== [];
                if ($citOk && $expectedDocUuid !== null) {
                    $citOk = collect($actualCitations)->contains(static fn (array $c): bool => (string) ($c['document_uuid'] ?? '') === $expectedDocUuid);
                }
                if ($citOk && $expectedPage !== null) {
                    $citOk = collect($actualCitations)->contains(static fn (array $c): bool => (int) ($c['page_number'] ?? 0) === $expectedPage);
                }
                if ($citOk) {
                    $citationCorrect++;
                } else {
                    $failures[] = 'Citation mismatch against expected document/page';
                }
            }

            if ($evaluateAnswers && $forbiddenTerms !== []) {
                foreach ($forbiddenTerms as $term) {
                    if (str_contains(mb_strtolower($answerText, 'UTF-8'), mb_strtolower((string) $term, 'UTF-8'))) {
                        $failures[] = "Forbidden term appeared in answer: {$term}";
                    }
                }
            }

            if ($expectedLang !== null) {
                $langTotal++;
                if ($analysis->responseLanguage === $expectedLang) {
                    $langCorrect++;
                } else {
                    $failures[] = "Expected response_language={$expectedLang}, got {$analysis->responseLanguage}";
                }
            }

            $passed = $failures === [];
            if ($passed) {
                $passedCount++;
            }

            $perCase[] = [
                'id' => $caseId,
                'question' => $question,
                'expected_action' => $expectedAction,
                'actual_status' => $actualInsufficient ? 'insufficient' : $evidence->status,
                'judge_status' => $judgeStatus,
                'response_language' => $analysis->responseLanguage,
                'citation_count' => count($actualCitations),
                'passed' => $passed,
                'failures' => $failures,
            ];
        }

        return [
            'total_cases' => $total,
            'passed_cases' => $passedCount,
            'failed_cases' => $total - $passedCount,
            'pass_rate' => round($passedCount / $total, 4),
            'retrieval_precision' => $retrievalMetricCount > 0 ? round($retrievalPrecisionSum / $retrievalMetricCount, 4) : 1.0,
            'retrieval_recall' => $retrievalMetricCount > 0 ? round($retrievalRecallSum / $retrievalMetricCount, 4) : 1.0,
            'answer_correctness' => $answerTotal > 0 ? round($answerCorrect / $answerTotal, 4) : 1.0,
            'abstention_accuracy' => $abstainTotal > 0 ? round($abstainCorrect / $abstainTotal, 4) : 1.0,
            'citation_accuracy' => $citationTotal > 0 ? round($citationCorrect / $citationTotal, 4) : 1.0,
            'language_consistency' => $langTotal > 0 ? round($langCorrect / $langTotal, 4) : 1.0,
            'permission_isolation_passed' => $permissionPassed,
            'judge_status_breakdown' => $judgeBreakdown,
            'per_case_results' => $perCase,
        ];
    }

    /**
     * Load published approved learning examples as evaluation cases (if the table exists).
     *
     * @return array<int, array<string, mixed>>
     */
    public function casesFromPublishedExamples(User $user): array
    {
        if (! Schema::hasTable('ai_rag_learning_examples')) {
            return [];
        }

        $examples = AIRagLearningExample::query()
            ->with('document:id,uuid')
            ->where('approval_status', AIRagLearningExample::STATUS_APPROVED)
            ->where('is_published', true)
            ->orderBy('id')
            ->get();

        $cases = [];
        foreach ($examples as $ex) {
            $cases[] = [
                'id' => 'LEX-' . $ex->id,
                'question' => (string) $ex->question,
                'user' => $user,
                'expected_action' => (string) $ex->expected_action,
                'expected_language' => $ex->language === 'en' ? 'en' : 'my',
                'expected_document_uuid' => $ex->document?->uuid,
                'expected_chunk_ids' => is_array($ex->relevant_chunk_ids) ? $ex->relevant_chunk_ids : [],
            ];
        }

        return $cases;
    }

    /**
     * Strict quality-gate comparison: fails if any safety/quality metric regresses vs baseline.
     *
     * @param  array<string, mixed>  $baseline
     * @param  array<string, mixed>  $candidate
     * @return array{passed: bool, regressions: array<int, string>}
     */
    public function compareAgainstBaseline(array $baseline, array $candidate): array
    {
        $regressions = [];

        if (($candidate['permission_isolation_passed'] ?? false) === false) {
            $regressions[] = 'permission_isolation_passed failed';
        }

        foreach (['pass_rate', 'abstention_accuracy', 'citation_accuracy', 'answer_correctness', 'language_consistency'] as $metric) {
            $baseVal = (float) ($baseline[$metric] ?? 0.0);
            $candVal = (float) ($candidate[$metric] ?? 0.0);
            if ($candVal < $baseVal) {
                $regressions[] = "{$metric} regressed from {$baseVal} to {$candVal}";
            }
        }

        return [
            'passed' => $regressions === [],
            'regressions' => $regressions,
        ];
    }
}
