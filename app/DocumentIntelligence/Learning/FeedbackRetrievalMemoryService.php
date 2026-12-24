<?php

namespace App\DocumentIntelligence\Learning;

use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\Models\AI\AIRagLearningExample;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use Illuminate\Support\Facades\Schema;

class FeedbackRetrievalMemoryService
{
    public function __construct(
        protected RagLearningService $learningService,
        protected ?EmbeddingService $embeddingService = null,
    ) {}

    /**
     * Resolve published, approved learning examples for the incoming query with STRICT safety guarantees:
     * 1. Disabled by default unless `document_intelligence.learning.retrieval_enabled` is true.
     * 2. Reads ONLY `approval_status = approved AND is_published = true` rows.
     * 3. Answer examples MUST match the querying user's `$authorizedRevisionIds`, active revision,
     *    AND live SHA-256 `content_hash` on every pinned chunk.
     * 4. Abstention examples return ONLY exact `(document_id, revision_id)` pairs for a bounded
     *    negative prior — NEVER permanently blocking newer revisions or newly added valid policies.
     *
     * @param  array<int, int>  $authorizedRevisionIds
     * @param  array<int, float>|null  $queryVector
     * @return array{
     *   boosted_chunk_ids: array<int, float>,
     *   penalized_revision_refs: array<string, float>,
     *   matched_example_ids: array<int, int>
     * }
     */
    public function resolveForQuery(
        QueryAnalysisDTO $analysis,
        array $authorizedRevisionIds,
        ?array $queryVector = null
    ): array {
        $empty = [
            'boosted_chunk_ids' => [],
            'penalized_revision_refs' => [],
            'matched_example_ids' => [],
        ];

        if (! (bool) config('document_intelligence.learning.retrieval_enabled', false)) {
            return $empty;
        }

        if ($authorizedRevisionIds === [] || ! Schema::hasTable('ai_rag_learning_examples')) {
            return $empty;
        }

        $normalizedQuery = $this->learningService->normalizeQuestion($analysis->originalQuery);
        if ($normalizedQuery === '') {
            return $empty;
        }

        $queryHash = hash('sha256', $normalizedQuery);
        $queryTokens = $this->tokenize($normalizedQuery);

        $lexicalThreshold = (float) config('document_intelligence.learning.lexical_match_threshold', 0.50);
        $semanticEnabled = (bool) config('document_intelligence.learning.semantic_match_enabled', false);
        $semanticThreshold = (float) config('document_intelligence.learning.semantic_match_threshold', 0.78);
        $boostAmount = max(0.0, min(0.40, (float) config('document_intelligence.learning.retrieval_boost', 0.15)));
        $penaltyAmount = max(0.0, min(0.60, (float) config('document_intelligence.learning.negative_prior_penalty', 0.30)));

        $examples = AIRagLearningExample::query()
            ->where('approval_status', AIRagLearningExample::STATUS_APPROVED)
            ->where('is_published', true)
            ->orderByDesc('published_at')
            ->limit(200)
            ->get();

        if ($examples->isEmpty()) {
            return $empty;
        }

        $authorizedSet = array_flip(array_map('intval', $authorizedRevisionIds));
        $boostedChunks = [];
        $penalizedRefs = [];
        $matchedExampleIds = [];

        foreach ($examples as $example) {
            $matchStrength = $this->computeMatchStrength(
                example: $example,
                queryHash: $queryHash,
                queryTokens: $queryTokens,
                queryVector: $queryVector,
                lexicalThreshold: $lexicalThreshold,
                semanticEnabled: $semanticEnabled,
                semanticThreshold: $semanticThreshold,
            );

            if ($matchStrength <= 0.0) {
                continue;
            }

            if ($example->expected_action === AIRagLearningExample::ACTION_ANSWER) {
                $revId = (int) ($example->company_document_revision_id ?? 0);
                $docId = (int) ($example->company_document_id ?? 0);

                // Gate 1: Strict authorization check (never leak restricted documents!)
                if ($revId <= 0 || $docId <= 0 || ! isset($authorizedSet[$revId])) {
                    continue;
                }

                // Gate 2: Active revision identity check (stale revision -> skip!)
                $doc = CompanyDocument::query()
                    ->where('id', $docId)
                    ->first(['id', 'active_indexed_revision_id']);

                if (! $doc || (int) $doc->active_indexed_revision_id !== $revId) {
                    continue;
                }

                // Gate 3: Live chunk SHA-256 content_hash verification
                $pinnedIds = array_values(array_map('intval', (array) ($example->relevant_chunk_ids ?? [])));
                $pinnedHashes = is_array($example->relevant_chunk_hashes) ? $example->relevant_chunk_hashes : [];
                if ($pinnedIds === []) {
                    continue;
                }

                $liveChunks = CompanyDocumentChunk::query()
                    ->where('company_document_revision_id', $revId)
                    ->whereIn('id', $pinnedIds)
                    ->get(['id', 'content_hash'])
                    ->keyBy('id');

                $validIds = [];
                $allValid = true;
                foreach ($pinnedIds as $cid) {
                    $chunk = $liveChunks->get($cid);
                    $expectedHash = (string) ($pinnedHashes[(string) $cid] ?? $pinnedHashes[$cid] ?? '');
                    if (! $chunk || $expectedHash === '' || ! hash_equals($expectedHash, (string) $chunk->content_hash)) {
                        $allValid = false;
                        break;
                    }
                    $validIds[] = $cid;
                }

                if (! $allValid || $validIds === []) {
                    continue;
                }

                $matchedExampleIds[] = (int) $example->id;
                $scaledBoost = round($boostAmount * $matchStrength, 4);
                foreach ($validIds as $cid) {
                    $boostedChunks[$cid] = max($boostedChunks[$cid] ?? 0.0, $scaledBoost);
                }
            } elseif ($example->expected_action === AIRagLearningExample::ACTION_ABSTAIN) {
                $refs = is_array($example->excluded_document_refs) ? $example->excluded_document_refs : [];
                if ($refs === []) {
                    continue;
                }

                $matchedExampleIds[] = (int) $example->id;
                $scaledPenalty = round($penaltyAmount * $matchStrength, 4);
                foreach ($refs as $ref) {
                    if (is_array($ref) && ! empty($ref['document_id']) && ! empty($ref['revision_id'])) {
                        $key = ((int) $ref['document_id']) . ':' . ((int) $ref['revision_id']);
                        $penalizedRefs[$key] = max($penalizedRefs[$key] ?? 0.0, $scaledPenalty);
                    }
                }
            }
        }

        return [
            'boosted_chunk_ids' => $boostedChunks,
            'penalized_revision_refs' => $penalizedRefs,
            'matched_example_ids' => array_values(array_unique($matchedExampleIds)),
        ];
    }

    /**
     * @param  array<int, string>  $queryTokens
     * @param  array<int, float>|null  $queryVector
     */
    protected function computeMatchStrength(
        AIRagLearningExample $example,
        string $queryHash,
        array $queryTokens,
        ?array $queryVector,
        float $lexicalThreshold,
        bool $semanticEnabled,
        float $semanticThreshold
    ): float {
        // 1. Exact normalized hash match
        if (hash_equals((string) $example->question_hash, $queryHash)) {
            return 1.0;
        }

        // 2. Normalized token Jaccard overlap (zero API cost)
        $exampleTokens = $this->tokenize((string) $example->normalized_question);
        if ($queryTokens !== [] && $exampleTokens !== []) {
            $intersect = count(array_intersect($queryTokens, $exampleTokens));
            $union = count(array_unique(array_merge($queryTokens, $exampleTokens)));
            $jaccard = $union > 0 ? ($intersect / $union) : 0.0;
            if ($jaccard >= $lexicalThreshold) {
                return min(1.0, round($jaccard, 4));
            }
        }

        // 3. Optional semantic matching (DISABLED by default until evaluation proves need)
        if ($semanticEnabled
            && $this->embeddingService !== null
            && $queryVector !== null
            && is_array($example->question_embedding)
            && $example->question_embedding !== []
        ) {
            $sim = $this->embeddingService->cosineSimilarity($queryVector, $example->question_embedding);
            if ($sim >= $semanticThreshold) {
                return min(1.0, round($sim, 4));
            }
        }

        return 0.0;
    }

    /**
     * @return array<int, string>
     */
    protected function tokenize(string $normalized): array
    {
        $parts = preg_split('/\s+/u', trim($normalized)) ?: [];

        return array_values(array_unique(array_filter(
            $parts,
            static fn (string $t): bool => mb_strlen($t, 'UTF-8') >= 2
        )));
    }
}
