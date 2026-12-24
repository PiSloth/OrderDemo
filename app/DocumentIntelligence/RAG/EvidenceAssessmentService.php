<?php

namespace App\DocumentIntelligence\RAG;

use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\RAG\DTOs\EvidenceAssessmentDTO;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;

class EvidenceAssessmentService
{
    public function __construct(
        protected RerankingService $rerankingService,
    ) {}

    /**
     * Stage 4 Evidence Sufficiency Gate.
     * Classifies reranked candidates into: sufficient | partially_sufficient | insufficient.
     *
     * @param  array{
     *   ranked: array<int, RetrievedChunkDTO>,
     *   llm_evidence_status: ?string,
     *   llm_missing_information: ?string,
     *   llm_reasoning: ?string,
     *   used_llm_judge: bool,
     *   judge_input_tokens: int,
     *   judge_output_tokens: int,
     *   judge_status?: string,
     *   judge_diagnostics?: array<string, mixed>
     * }  $rerankResult
     */
    public function assess(QueryAnalysisDTO $analysis, array $rerankResult): EvidenceAssessmentDTO
    {
        $ranked = $rerankResult['ranked'] ?? [];
        $usedLlmJudge = (bool) ($rerankResult['used_llm_judge'] ?? false);
        $llmStatus = $rerankResult['llm_evidence_status'] ?? null;
        $llmMissing = $rerankResult['llm_missing_information'] ?? null;
        $llmReasoning = (string) ($rerankResult['llm_reasoning'] ?? '');
        $judgeIn = (int) ($rerankResult['judge_input_tokens'] ?? 0);
        $judgeOut = (int) ($rerankResult['judge_output_tokens'] ?? 0);
        $judgeStatus = (string) ($rerankResult['judge_status'] ?? ($usedLlmJudge ? RerankingService::JUDGE_STATUS_SUCCESS : RerankingService::JUDGE_STATUS_SKIPPED));
        $judgeDiagnostics = is_array($rerankResult['judge_diagnostics'] ?? null) ? $rerankResult['judge_diagnostics'] : [];

        $rerankMinScore = (float) config('document_intelligence.rag.rerank_min_score', 0.55);
        $partialMinScore = (float) config('document_intelligence.rag.partial_min_score', 0.40);
        $maxFinalChunks = max(1, (int) config('document_intelligence.rag.max_final_chunks', 4));

        $accepted = [];
        $rejected = [];

        foreach ($ranked as $candidate) {
            $score = $candidate->effectiveScore();
            $subjectFlag = $candidate->directlyAddressesSubject;

            // Safe fallback: if a candidate was retained purely on semantic similarity with ZERO lexical/title overlap
            // (`directlyAddressesSubject === null`), NEVER treat it as validated evidence when the LLM Judge did not succeed.
            if ($subjectFlag === null) {
                $rejected[] = $this->formatRejectedCandidate(
                    $candidate,
                    'unverified_semantic_only_judge_' . $judgeStatus
                );
                continue;
            }

            if ($subjectFlag === false || $score < $partialMinScore) {
                $rejected[] = $this->formatRejectedCandidate(
                    $candidate,
                    $candidate->rejectReason ?? ($subjectFlag ? 'below_relevance_threshold' : 'does_not_address_subject')
                );
                continue;
            }

            if (count($accepted) < $maxFinalChunks) {
                $accepted[] = $candidate;
            } else {
                $rejected[] = $this->formatRejectedCandidate($candidate, 'exceeded_max_final_chunks');
            }
        }

        // Gate 1: No accepted chunks at all
        if ($accepted === []) {
            return new EvidenceAssessmentDTO(
                status: EvidenceAssessmentDTO::STATUS_INSUFFICIENT,
                acceptedChunks: [],
                rejectedCandidates: $rejected,
                missingInformation: $llmMissing ?? 'No relevant authorized company documentation directly addresses the requested subject.',
                reasoning: $llmReasoning !== '' ? $llmReasoning : 'All candidates rejected by relevance threshold or subject mismatch guard.',
                usedLlmJudge: $usedLlmJudge,
                judgeInputTokens: $judgeIn,
                judgeOutputTokens: $judgeOut,
                judgeStatus: $judgeStatus,
                judgeDiagnostics: $judgeDiagnostics,
            );
        }

        // Gate 2: LLM judge explicitly determined evidence is insufficient
        if ($usedLlmJudge && $llmStatus === EvidenceAssessmentDTO::STATUS_INSUFFICIENT) {
            foreach ($accepted as $chunk) {
                $rejected[] = $this->formatRejectedCandidate($chunk, 'llm_judge_insufficient_evidence');
            }

            return new EvidenceAssessmentDTO(
                status: EvidenceAssessmentDTO::STATUS_INSUFFICIENT,
                acceptedChunks: [],
                rejectedCandidates: $rejected,
                missingInformation: $llmMissing ?? 'Retrieved documents do not establish the requested procedure.',
                reasoning: $llmReasoning !== '' ? $llmReasoning : 'LLM evidence judge classified available chunks as insufficient.',
                usedLlmJudge: true,
                judgeInputTokens: $judgeIn,
                judgeOutputTokens: $judgeOut,
                judgeStatus: $judgeStatus,
                judgeDiagnostics: $judgeDiagnostics,
            );
        }

        // Re-index accepted chunks sequentially (1..N) for clean [SOURCE N] references
        $reindexed = [];
        foreach ($accepted as $i => $chunk) {
            $reindexed[] = $chunk->withSourceIndex($i + 1);
        }

        // Gate 3: Comparison queries require coverage of all compared subjects for full sufficiency
        if ($analysis->intent === QueryAnalysisDTO::INTENT_COMPARISON && count($analysis->comparisonSubjects) >= 2) {
            $coveredSubjects = [];
            $missingSubjects = [];

            foreach ($analysis->comparisonSubjects as $subject) {
                $found = false;
                foreach ($reindexed as $chunk) {
                    if ($this->rerankingService->chunkCoversSubject($chunk, $subject)) {
                        $found = true;
                        break;
                    }
                }
                if ($found) {
                    $coveredSubjects[] = $subject;
                } else {
                    $missingSubjects[] = $subject;
                }
            }

            if ($coveredSubjects === []) {
                foreach ($reindexed as $chunk) {
                    $rejected[] = $this->formatRejectedCandidate($chunk, 'comparison_subjects_uncovered');
                }

                return new EvidenceAssessmentDTO(
                    status: EvidenceAssessmentDTO::STATUS_INSUFFICIENT,
                    acceptedChunks: [],
                    rejectedCandidates: $rejected,
                    missingInformation: 'Neither subject in the comparison is documented in authorized sources.',
                    reasoning: 'None of the compared subjects matched accepted evidence.',
                    usedLlmJudge: $usedLlmJudge,
                    judgeInputTokens: $judgeIn,
                    judgeOutputTokens: $judgeOut,
                    judgeStatus: $judgeStatus,
                    judgeDiagnostics: $judgeDiagnostics,
                );
            }

            if ($missingSubjects !== []) {
                return new EvidenceAssessmentDTO(
                    status: EvidenceAssessmentDTO::STATUS_PARTIALLY_SUFFICIENT,
                    acceptedChunks: $reindexed,
                    rejectedCandidates: $rejected,
                    missingInformation: $llmMissing ?? ('Missing company documentation for: ' . implode(', ', $missingSubjects)),
                    reasoning: $llmReasoning !== '' ? $llmReasoning : 'Only part of the compared subjects is documented.',
                    usedLlmJudge: $usedLlmJudge,
                    judgeInputTokens: $judgeIn,
                    judgeOutputTokens: $judgeOut,
                    judgeStatus: $judgeStatus,
                    judgeDiagnostics: $judgeDiagnostics,
                );
            }
        }

        $topChunk = $reindexed[0];
        $topScore = $topChunk->effectiveScore();
        $topActionOk = $topChunk->directlyAddressesAction !== false;

        // Gate 4: Partially sufficient vs Sufficient
        if (($usedLlmJudge && $llmStatus === EvidenceAssessmentDTO::STATUS_PARTIALLY_SUFFICIENT)
            || $topScore < $rerankMinScore
            || ! $topActionOk
        ) {
            return new EvidenceAssessmentDTO(
                status: EvidenceAssessmentDTO::STATUS_PARTIALLY_SUFFICIENT,
                acceptedChunks: $reindexed,
                rejectedCandidates: $rejected,
                missingInformation: $llmMissing ?? 'Some aspects of the requested procedure are not explicitly covered in the available documentation.',
                reasoning: $llmReasoning !== '' ? $llmReasoning : 'Evidence meets partial relevance threshold but lacks complete procedural coverage.',
                usedLlmJudge: $usedLlmJudge,
                judgeInputTokens: $judgeIn,
                judgeOutputTokens: $judgeOut,
                judgeStatus: $judgeStatus,
                judgeDiagnostics: $judgeDiagnostics,
            );
        }

        return new EvidenceAssessmentDTO(
            status: EvidenceAssessmentDTO::STATUS_SUFFICIENT,
            acceptedChunks: $reindexed,
            rejectedCandidates: $rejected,
            missingInformation: null,
            reasoning: $llmReasoning !== '' ? $llmReasoning : 'Retrieved evidence directly addresses the requested subject and action.',
            usedLlmJudge: $usedLlmJudge,
            judgeInputTokens: $judgeIn,
            judgeOutputTokens: $judgeOut,
            judgeStatus: $judgeStatus,
            judgeDiagnostics: $judgeDiagnostics,
        );
    }

    /**
     * @return array<string, mixed>
     */
    protected function formatRejectedCandidate(RetrievedChunkDTO $candidate, string $reason): array
    {
        return [
            'document_uuid' => (string) ($candidate->document->uuid ?? ''),
            'document_title' => (string) ($candidate->document->title ?? ''),
            'chunk_id' => (int) ($candidate->chunk->id ?? 0),
            'retrieval_score' => round($candidate->score, 4),
            'rerank_score' => $candidate->rerankScore !== null ? round($candidate->rerankScore, 4) : null,
            'reject_reason' => $reason,
        ];
    }
}
