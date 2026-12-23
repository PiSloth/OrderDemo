<?php

namespace App\DocumentIntelligence\RAG;

use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\RAG\DTOs\EvidenceAssessmentDTO;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\DocumentIntelligence\Retrieval\HybridSearchService;
use App\Models\User;

class RagPipelineService
{
    public function __construct(
        protected QueryUnderstandingService $queryUnderstanding,
        protected VectorSearchInterface $searchService,
        protected RerankingService $rerankingService,
        protected EvidenceAssessmentService $evidenceAssessment,
        protected LanguagePolicyService $languagePolicy,
    ) {}

    /**
     * Execute Stages 1–4 of the controlled RAG pipeline:
     * 1. Query Understanding
     * 2. Permission-Scoped Hybrid Retrieval
     * 3. Relevance Reranking (Deterministic + Optional Structured LLM Judge)
     * 4. Evidence Sufficiency Assessment
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *   analysis: QueryAnalysisDTO,
     *   retrieved: array<int, RetrievedChunkDTO>,
     *   evidence: EvidenceAssessmentDTO
     * }
     */
    public function retrieveAndAssess(
        User $user,
        string $query,
        array $filters = [],
        ?int $candidatePoolSize = null
    ): array {
        $analysis = $this->queryUnderstanding->analyze($query);
        $poolSize = $candidatePoolSize ?? (int) config('document_intelligence.retrieval.candidate_pool_size', 12);

        if ($this->searchService instanceof HybridSearchService) {
            $retrieved = $this->searchService->searchWithAnalysis($user, $analysis, $filters, $poolSize);
        } else {
            $retrieved = $this->searchService->search($user, $analysis->originalQuery, $filters, $poolSize);
        }

        $rerankResult = $this->rerankingService->rank($user, $analysis, $retrieved);
        $evidence = $this->evidenceAssessment->assess($analysis, $rerankResult);

        return [
            'analysis' => $analysis,
            'retrieved' => $retrieved,
            'evidence' => $evidence,
        ];
    }

    /**
     * Build the strict grounded generation system prompt (Stage 5) shared across RAG entry points.
     */
    public function buildGroundedSystemPrompt(
        QueryAnalysisDTO $analysis,
        EvidenceAssessmentDTO $evidence
    ): string {
        $languagePolicyBlock = $this->languagePolicy->systemPromptInstruction(
            responseLanguage: $analysis->responseLanguage,
            detectedLanguage: $analysis->detectedLanguage,
            explicitOverride: $analysis->explicitLanguageOverride,
        );

        $partialGuidance = '';
        if ($evidence->isPartiallySufficient()) {
            $missingNote = $evidence->missingInformation
                ? " Missing/undocumented aspect: {$evidence->missingInformation}"
                : '';
            $partialGuidance = "\nPARTIAL EVIDENCE RULE:\n"
                . "The retrieved evidence only partially answers the user's question.{$missingNote}\n"
                . "Answer ONLY the parts directly supported by the provided [SOURCE N] excerpts (citing each supported fact), and clearly state what information is missing from the company knowledge base without guessing or inventing it.\n";
        }

        return "You are the STT Company Document Intelligence Assistant.\n\n"
            . "STRICT GROUNDING & ANTI-SUBSTITUTION RULES:\n"
            . "1. Answer ONLY using facts directly supported by the provided [SOURCE N] excerpts from authorized company documents.\n"
            . "2. A document containing related keywords, email addresses, department names, or similar terminology does NOT automatically qualify as evidence.\n"
            . "3. Before answering, verify that the retrieved evidence directly supports the specific subject/entity and action requested by the user.\n"
            . "4. NEVER substitute a procedure for a different subject (for example, never answer an organizational email account request with a CCTV access procedure or an email client setup guide), even if matching words or email addresses appear.\n"
            . "5. NEVER infer undocumented company policies, approval steps, contacts, or numbers.\n"
            . "6. Cite ONLY [SOURCE N] chunks that directly support the associated statement (e.g., [SOURCE 1]). Never cite unrelated sources.\n"
            . "7. If the provided sources do not establish the requested procedure or answer, clearly state that the company knowledge base does not contain sufficient information and do NOT cite unrelated sources.\n"
            . $partialGuidance . "\n"
            . $languagePolicyBlock;
    }

    public function languagePolicy(): LanguagePolicyService
    {
        return $this->languagePolicy;
    }
}
