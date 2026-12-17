<?php

namespace App\DocumentIntelligence\Retrieval;

use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Throwable;

class HybridSearchService implements VectorSearchInterface
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected EmbeddingService $embeddingService,
    ) {}

    public function search(User $user, string $query, array $filters = [], int $topK = 6): array
    {
        $cleanQuery = trim($query);
        if ($cleanQuery === '') {
            return [];
        }

        // 1. MANDATORY PRE-FILTER: Find ONLY authorized, approved, ai_enabled document IDs first.
        $docQuery = CompanyDocument::query()->select(['company_documents.id', 'company_documents.current_revision_id']);
        $this->permissionService->scopeViewable($docQuery, $user, true);

        if (! empty($filters['document_uuid'])) {
            $docQuery->where('company_documents.uuid', (string) $filters['document_uuid']);
        }
        if (! empty($filters['department_id'])) {
            $docQuery->where('company_documents.department_id', (int) $filters['department_id']);
        }
        if (! empty($filters['category_id'])) {
            $docQuery->where('company_documents.company_document_type_id', (int) $filters['category_id']);
        }

        $authorizedRevisionIds = CompanyDocumentRevision::query()
            ->whereIn('company_document_id', (clone $docQuery)->pluck('id'))
            ->where('is_current', true)
            ->where('status', CompanyDocument::STATUS_APPROVED)
            ->where('indexing_status', CompanyDocumentRevision::INDEXING_COMPLETED)
            ->pluck('id')
            ->all();

        if ($authorizedRevisionIds === []) {
            return [];
        }

        // 2. Embed query (gracefully degrade to keyword-only if embedding provider fails)
        $queryVector = null;
        try {
            $queryVector = $this->embeddingService->embed($cleanQuery);
        } catch (Throwable $e) {
            Log::info('Query embedding unavailable; falling back to keyword search', [
                'exception' => $e::class,
            ]);
        }

        // 3. Load ONLY chunks from authorized, approved, current, indexed revisions
        $chunks = CompanyDocumentChunk::query()
            ->with([
                'document:id,uuid,title,department_id,status,visibility,ai_enabled',
                'revision:id,uuid,company_document_id,version,status,is_current,indexing_status',
                'embedding:id,chunk_id,vector',
            ])
            ->whereIn('company_document_revision_id', $authorizedRevisionIds)
            ->limit(600)
            ->get();

        if ($chunks->isEmpty()) {
            return [];
        }

        $keywords = $this->extractKeywords($cleanQuery);
        $minScore = (float) config('document_intelligence.retrieval.min_score_threshold', 0.18);

        $scored = [];
        foreach ($chunks as $chunk) {
            $keywordScore = $this->keywordScore($chunk->content, $chunk->section_title, $keywords);
            $semanticScore = 0.0;

            if ($queryVector !== null && $chunk->embedding && is_array($chunk->embedding->vector) && $chunk->embedding->vector !== []) {
                $semanticScore = max(0.0, $this->embeddingService->cosineSimilarity($queryVector, $chunk->embedding->vector));
            }

            if ($queryVector !== null && $chunk->embedding) {
                $finalScore = ($semanticScore * 0.65) + ($keywordScore * 0.35);
                $matchType = $keywordScore > 0 ? 'hybrid' : 'semantic';
            } else {
                $finalScore = $keywordScore;
                $matchType = 'keyword';
            }

            if ($finalScore >= $minScore) {
                $scored[] = [
                    'chunk' => $chunk,
                    'score' => $finalScore,
                    'matchType' => $matchType,
                ];
            }
        }

        usort($scored, static fn (array $a, array $b): int => $b['score'] <=> $a['score']);
        $top = array_slice($scored, 0, max(1, min($topK, 12)));

        $results = [];
        foreach ($top as $idx => $item) {
            /** @var CompanyDocumentChunk $chunk */
            $chunk = $item['chunk'];
            if (! $chunk->document || ! $chunk->revision) {
                continue;
            }

            $results[] = new RetrievedChunkDTO(
                sourceIndex: $idx + 1,
                chunk: $chunk,
                document: $chunk->document,
                revision: $chunk->revision,
                score: (float) $item['score'],
                matchType: (string) $item['matchType'],
            );
        }

        return $results;
    }

    /**
     * @return array<int, string>
     */
    protected function extractKeywords(string $query): array
    {
        $lower = mb_strtolower($query);
        $tokens = preg_split('/[\s,.;:?!()\[\]"\'\/]+/u', $lower) ?: [];
        $stopwords = ['the', 'is', 'are', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'with', 'and', 'or', 'what', 'how', 'when', 'where', 'who', 'can', 'do', 'does', 'our', 'we', 'my', 'about'];

        $filtered = array_values(array_unique(array_filter(
            $tokens,
            static fn (string $t): bool => mb_strlen($t) >= 2 && ! in_array($t, $stopwords, true)
        )));

        return $filtered !== [] ? $filtered : array_values(array_filter($tokens));
    }

    /**
     * @param  array<int, string>  $keywords
     */
    protected function keywordScore(string $content, ?string $sectionTitle, array $keywords): float
    {
        if ($keywords === []) {
            return 0.0;
        }

        $haystack = mb_strtolower($content . ' ' . ($sectionTitle ?? ''));
        $hits = 0;

        foreach ($keywords as $word) {
            if (str_contains($haystack, $word)) {
                $hits++;
            }
        }

        return $hits / count($keywords);
    }
}
