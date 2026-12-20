<?php

namespace App\DocumentIntelligence\Retrieval;

use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Throwable;

class HybridSearchService implements VectorSearchInterface
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected EmbeddingService $embeddingService,
        protected WordDocumentPermissionService $wordPermissionService,
    ) {}

    public function search(User $user, string $query, array $filters = [], int $topK = 6): array
    {
        $cleanQuery = trim($query);
        if ($cleanQuery === '') {
            return [];
        }

        // 1. MANDATORY PRE-FILTER: Find ONLY authorized, approved, ai_enabled document IDs first.
        $docQuery = CompanyDocument::query()->select([
            'company_documents.id',
            'company_documents.folder_id',
            'company_documents.department_id',
            'company_documents.owner_id',
            'company_documents.created_by',
            'company_documents.status',
            'company_documents.visibility',
            'company_documents.general_access',
            'company_documents.general_access_role',
            'company_documents.limited_access',
            'company_documents.security_controls',
            'company_documents.current_revision_id',
        ]);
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

        $candidateDocs = (clone $docQuery)
            ->with(['permissions', 'accessRemovals'])
            ->get();

        $authorizedDocIds = $candidateDocs
            ->filter(fn (CompanyDocument $d): bool => $this->permissionService->canSummarize($user, $d))
            ->pluck('id')
            ->all();

        $authorizedRevisionIds = $authorizedDocIds === []
            ? []
            : CompanyDocumentRevision::query()
                ->whereIn('company_document_id', $authorizedDocIds)
                ->where('is_current', true)
                ->where('status', CompanyDocument::STATUS_APPROVED)
                ->where('indexing_status', CompanyDocumentRevision::INDEXING_COMPLETED)
                ->pluck('id')
                ->all();

        $keywords = $this->extractKeywords($cleanQuery);
        $minScore = (float) config('document_intelligence.retrieval.min_score_threshold', 0.18);
        $scored = [];

        // 2. Search authorized file-based CompanyDocument chunks (hybrid semantic + keyword)
        if ($authorizedRevisionIds !== []) {
            $queryVector = null;
            try {
                $queryVector = $this->embeddingService->embed($cleanQuery);
            } catch (Throwable $e) {
                Log::info('Query embedding unavailable; falling back to keyword search', [
                    'exception' => $e::class,
                ]);
            }

            $chunks = CompanyDocumentChunk::query()
                ->with([
                    'document:id,uuid,title,department_id,status,visibility,ai_enabled',
                    'revision:id,uuid,company_document_id,version,status,is_current,indexing_status',
                    'embedding:id,chunk_id,vector',
                ])
                ->whereIn('company_document_revision_id', $authorizedRevisionIds)
                ->limit(600)
                ->get();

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

                if ($finalScore >= $minScore && $chunk->document && $chunk->revision) {
                    $scored[] = [
                        'chunk' => $chunk,
                        'document' => $chunk->document,
                        'revision' => $chunk->revision,
                        'score' => $finalScore,
                        'matchType' => $matchType,
                    ];
                }
            }
        }

        // 3. Search authorized, unencrypted, ai_enabled Live Word documents directly from MySQL
        foreach ($this->searchLiveWordDocuments($user, $filters, $keywords, $minScore) as $wordHit) {
            $scored[] = $wordHit;
        }

        if ($scored === []) {
            return [];
        }

        usort($scored, static fn (array $a, array $b): int => $b['score'] <=> $a['score']);
        $top = array_slice($scored, 0, max(1, min($topK, 12)));

        $results = [];
        foreach ($top as $idx => $item) {
            $results[] = new RetrievedChunkDTO(
                sourceIndex: $idx + 1,
                chunk: $item['chunk'],
                document: $item['document'],
                revision: $item['revision'],
                score: (float) $item['score'],
                matchType: (string) $item['matchType'],
            );
        }

        return $results;
    }

    /**
     * Search authorized Live Word documents directly from MySQL content_text (no disk/file parsing).
     *
     * @param  array<string, mixed>  $filters
     * @param  array<int, string>  $keywords
     * @return array<int, array{chunk: CompanyDocumentChunk, document: CompanyDocument, revision: CompanyDocumentRevision, score: float, matchType: string}>
     */
    protected function searchLiveWordDocuments(User $user, array $filters, array $keywords, float $minScore): array
    {
        if ($keywords === [] || ! empty($filters['category_id'])) {
            return [];
        }

        $wordQuery = CompanyWordDocument::query()
            ->select([
                'id',
                'uuid',
                'title',
                'folder_id',
                'owner_id',
                'department_id',
                'visibility',
                'general_access',
                'general_access_role',
                'limited_access',
                'security_controls',
                'status',
                'content_text',
                'ai_enabled',
                'is_encrypted',
            ])
            ->where('status', '!=', 'archived')
            ->where('ai_enabled', true)
            ->where('is_encrypted', false)
            ->whereNotNull('content_text')
            ->where('content_text', '!=', '');

        $this->wordPermissionService->scopeViewable($wordQuery, $user);

        if (! empty($filters['document_uuid'])) {
            $wordQuery->where('uuid', (string) $filters['document_uuid']);
        }
        if (! empty($filters['department_id'])) {
            $wordQuery->where('department_id', (int) $filters['department_id']);
        }

        $wordDocs = $wordQuery->with(['permissions', 'accessRemovals'])->orderByDesc('updated_at')->limit(200)->get()
            ->filter(fn (CompanyWordDocument $wd): bool => $this->wordPermissionService->canSummarize($user, $wd))
            ->values();
        if ($wordDocs->isEmpty()) {
            return [];
        }

        $hits = [];
        foreach ($wordDocs as $wordDoc) {
            $segments = $this->splitPlainTextIntoChunks((string) $wordDoc->content_text, 1200);
            foreach ($segments as $segIdx => $segment) {
                $score = $this->keywordScore($segment, $wordDoc->title, $keywords);
                if ($score < $minScore) {
                    continue;
                }

                $virtualDoc = new CompanyDocument;
                $virtualDoc->forceFill([
                    'id' => (int) $wordDoc->id,
                    'uuid' => (string) $wordDoc->uuid,
                    'title' => (string) $wordDoc->title,
                    'department_id' => $wordDoc->department_id,
                    'status' => CompanyDocument::STATUS_APPROVED,
                    'visibility' => (string) $wordDoc->visibility,
                    'ai_enabled' => true,
                ]);

                $virtualRev = new CompanyDocumentRevision;
                $virtualRev->forceFill([
                    'id' => 0,
                    'version' => 1,
                    'status' => CompanyDocument::STATUS_APPROVED,
                    'is_current' => true,
                ]);

                $virtualChunk = new CompanyDocumentChunk;
                $virtualChunk->forceFill([
                    'id' => 0,
                    'chunk_index' => $segIdx,
                    'page_number' => null,
                    'section_title' => 'Live Word Document',
                    'content' => $segment,
                    'token_estimate' => max(1, (int) ceil(mb_strlen($segment, 'UTF-8') / 4)),
                ]);

                $hits[] = [
                    'chunk' => $virtualChunk,
                    'document' => $virtualDoc,
                    'revision' => $virtualRev,
                    'score' => $score,
                    'matchType' => 'keyword',
                ];
            }
        }

        return $hits;
    }

    /**
     * @return array<int, string>
     */
    protected function splitPlainTextIntoChunks(string $text, int $maxChars = 1200): array
    {
        $paragraphs = preg_split("/\n{2,}/", trim($text)) ?: [];
        $chunks = [];
        $buffer = '';

        foreach ($paragraphs as $para) {
            $para = trim($para);
            if ($para === '') {
                continue;
            }
            if ($buffer !== '' && (mb_strlen($buffer, 'UTF-8') + mb_strlen($para, 'UTF-8') + 2) > $maxChars) {
                $chunks[] = $buffer;
                $buffer = $para;
            } else {
                $buffer = $buffer === '' ? $para : ($buffer . "\n\n" . $para);
            }
        }

        if ($buffer !== '') {
            $chunks[] = $buffer;
        }

        return $chunks;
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
