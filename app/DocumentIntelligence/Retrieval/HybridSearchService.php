<?php

namespace App\DocumentIntelligence\Retrieval;

use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\DocumentIntelligence\RAG\QueryUnderstandingService;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class HybridSearchService implements VectorSearchInterface
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected EmbeddingService $embeddingService,
        protected WordDocumentPermissionService $wordPermissionService,
        protected QueryUnderstandingService $queryUnderstanding,
    ) {}

    public function search(User $user, string $query, array $filters = [], int $topK = 6): array
    {
        $cleanQuery = trim($query);
        if ($cleanQuery === '') {
            return [];
        }

        $analysis = $this->queryUnderstanding->analyze($cleanQuery);

        return $this->searchWithAnalysis($user, $analysis, $filters, $topK);
    }

    /**
     * Permission-scoped hybrid retrieval using QueryAnalysisDTO for email-masked lexical scoring,
     * title/section scoring, MySQL FULLTEXT boost, and semantic vector fusion.
     *
     * @param  array<string, mixed>  $filters  Optional document_uuid, department_id, category_id
     * @return array<int, RetrievedChunkDTO>
     */
    public function searchWithAnalysis(
        User $user,
        QueryAnalysisDTO $analysis,
        array $filters = [],
        int $topK = 12
    ): array {
        $cleanQuery = trim($analysis->originalQuery);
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

        $keywords = $analysis->contextualTerms !== []
            ? $analysis->contextualTerms
            : $this->extractKeywords($analysis->normalizedQuery);
        $explicitEmails = $analysis->explicitEmails;

        $minScore = (float) config('document_intelligence.retrieval.min_score_threshold', 0.18);
        $wSemantic = (float) config('document_intelligence.retrieval.weights.semantic', 0.55);
        $wKeyword = (float) config('document_intelligence.retrieval.weights.keyword', 0.25);
        $wTitle = (float) config('document_intelligence.retrieval.weights.title', 0.20);
        $wFulltext = (float) config('document_intelligence.retrieval.weights.fulltext_boost', 0.15);

        $scored = [];

        // 2. Search authorized file-based CompanyDocument chunks (hybrid semantic + fulltext + masked lexical + title)
        if ($authorizedRevisionIds !== []) {
            $queryVector = null;
            try {
                $queryVector = $this->embeddingService->embed($cleanQuery);
            } catch (Throwable $e) {
                Log::info('Query embedding unavailable; falling back to keyword search', [
                    'exception' => $e::class,
                ]);
            }

            $fulltextScores = $this->fetchFullTextScores($authorizedRevisionIds, $analysis->normalizedQuery);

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
                if (! $chunk->document || ! $chunk->revision) {
                    continue;
                }

                $docTitle = (string) ($chunk->document->title ?? '');
                $sectionTitle = (string) ($chunk->section_title ?? '');

                $maskedKeywordScore = $this->keywordScore(
                    content: (string) $chunk->content,
                    sectionTitle: $sectionTitle,
                    keywords: $keywords,
                    explicitEmails: $explicitEmails,
                    maskContactNoise: true,
                );

                $rawKeywordScore = $this->keywordScore(
                    content: (string) $chunk->content,
                    sectionTitle: $sectionTitle,
                    keywords: $keywords,
                    explicitEmails: $explicitEmails,
                    maskContactNoise: false,
                );

                $titleScore = $this->titleScore($docTitle, $sectionTitle, $keywords, $explicitEmails);
                $fulltextScore = (float) ($fulltextScores[$chunk->id] ?? 0.0);

                $matchedOnlyContactInfo = $rawKeywordScore > 0.0
                    && $maskedKeywordScore < $rawKeywordScore
                    && $maskedKeywordScore <= 0.25
                    && $titleScore === 0.0
                    && $explicitEmails === [];

                $semanticScore = 0.0;
                $hasVector = $queryVector !== null
                    && $chunk->embedding
                    && is_array($chunk->embedding->vector)
                    && $chunk->embedding->vector !== [];

                if ($hasVector) {
                    $semanticScore = max(0.0, $this->embeddingService->cosineSimilarity($queryVector, $chunk->embedding->vector));
                }

                if ($hasVector) {
                    $baseScore = ($semanticScore * $wSemantic)
                        + ($maskedKeywordScore * $wKeyword)
                        + ($titleScore * $wTitle);
                    $finalScore = min(1.0, $baseScore + ($fulltextScore * $wFulltext));
                    $matchType = ($maskedKeywordScore > 0.0 || $titleScore > 0.0 || $fulltextScore > 0.0)
                        ? 'hybrid'
                        : 'semantic';
                } else {
                    $finalScore = min(1.0, ($maskedKeywordScore * 0.60) + ($titleScore * 0.40) + ($fulltextScore * $wFulltext));
                    $matchType = 'keyword';
                }

                // Controlled explicit email bonus ONLY when the user explicitly queried that email address
                if ($explicitEmails !== [] && $this->containsAnyExplicitEmail((string) $chunk->content, $explicitEmails)) {
                    $finalScore = min(1.0, $finalScore + 0.15);
                }

                if ($finalScore >= $minScore) {
                    $scored[] = [
                        'chunk' => $chunk,
                        'document' => $chunk->document,
                        'revision' => $chunk->revision,
                        'score' => $finalScore,
                        'matchType' => $matchType,
                        'semanticScore' => $semanticScore,
                        'keywordScore' => $maskedKeywordScore,
                        'titleScore' => $titleScore,
                        'matchedOnlyContactInfo' => $matchedOnlyContactInfo,
                    ];
                }
            }
        }

        // 3. Search authorized, unencrypted, ai_enabled Live Word documents directly from MySQL
        foreach ($this->searchLiveWordDocuments($user, $filters, $keywords, $explicitEmails, $minScore) as $wordHit) {
            $scored[] = $wordHit;
        }

        if ($scored === []) {
            return [];
        }

        usort($scored, static fn (array $a, array $b): int => $b['score'] <=> $a['score']);
        $top = array_slice($scored, 0, max(1, min($topK, 20)));

        $results = [];
        foreach ($top as $idx => $item) {
            $results[] = new RetrievedChunkDTO(
                sourceIndex: $idx + 1,
                chunk: $item['chunk'],
                document: $item['document'],
                revision: $item['revision'],
                score: (float) $item['score'],
                matchType: (string) $item['matchType'],
                semanticScore: (float) ($item['semanticScore'] ?? 0.0),
                keywordScore: (float) ($item['keywordScore'] ?? 0.0),
                titleScore: (float) ($item['titleScore'] ?? 0.0),
                matchedOnlyContactInfo: (bool) ($item['matchedOnlyContactInfo'] ?? false),
            );
        }

        return $results;
    }

    /**
     * Query MySQL FULLTEXT index (`cdc_content_fulltext`) when available on the active DB driver.
     *
     * @param  array<int, int>  $authorizedRevisionIds
     * @return array<int, float>  chunk_id => normalized 0..1 score
     */
    protected function fetchFullTextScores(array $authorizedRevisionIds, string $normalizedQuery): array
    {
        if ($authorizedRevisionIds === [] || mb_strlen(trim($normalizedQuery), 'UTF-8') < 3) {
            return [];
        }

        try {
            $driver = DB::connection()->getDriverName();
            if (! in_array($driver, ['mysql', 'mariadb'], true)) {
                return [];
            }

            $rows = DB::table('company_document_chunks')
                ->select('id')
                ->selectRaw('MATCH(content) AGAINST(? IN NATURAL LANGUAGE MODE) AS ft_score', [$normalizedQuery])
                ->whereIn('company_document_revision_id', $authorizedRevisionIds)
                ->whereRaw('MATCH(content) AGAINST(? IN NATURAL LANGUAGE MODE) > 0', [$normalizedQuery])
                ->orderByDesc('ft_score')
                ->limit(40)
                ->get();

            if ($rows->isEmpty()) {
                return [];
            }

            $max = max(0.0001, (float) $rows->max('ft_score'));
            $scores = [];
            foreach ($rows as $row) {
                $scores[(int) $row->id] = min(1.0, ((float) $row->ft_score) / $max);
            }

            return $scores;
        } catch (Throwable) {
            return [];
        }
    }

    /**
     * Search authorized Live Word documents directly from MySQL content_text (no disk/file parsing).
     *
     * @param  array<string, mixed>  $filters
     * @param  array<int, string>  $keywords
     * @param  array<int, string>  $explicitEmails
     * @return array<int, array<string, mixed>>
     */
    protected function searchLiveWordDocuments(
        User $user,
        array $filters,
        array $keywords,
        array $explicitEmails,
        float $minScore
    ): array {
        if (($keywords === [] && $explicitEmails === []) || ! empty($filters['category_id'])) {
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
                $maskedKeywordScore = $this->keywordScore($segment, null, $keywords, $explicitEmails, true);
                $rawKeywordScore = $this->keywordScore($segment, null, $keywords, $explicitEmails, false);
                $titleScore = $this->titleScore((string) $wordDoc->title, null, $keywords, $explicitEmails);
                $score = min(1.0, ($maskedKeywordScore * 0.60) + ($titleScore * 0.40));

                if ($explicitEmails !== [] && $this->containsAnyExplicitEmail($segment, $explicitEmails)) {
                    $score = min(1.0, $score + 0.15);
                }

                if ($score < $minScore) {
                    continue;
                }

                $matchedOnlyContactInfo = $rawKeywordScore > 0.0
                    && $maskedKeywordScore < $rawKeywordScore
                    && $maskedKeywordScore <= 0.25
                    && $titleScore === 0.0
                    && $explicitEmails === [];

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
                    'semanticScore' => 0.0,
                    'keywordScore' => $maskedKeywordScore,
                    'titleScore' => $titleScore,
                    'matchedOnlyContactInfo' => $matchedOnlyContactInfo,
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
        $lower = mb_strtolower($query, 'UTF-8');
        $tokens = preg_split('/[\s,.;:?!()\[\]"\'\/]+/u', $lower) ?: [];
        $stopwords = ['the', 'is', 'are', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'with', 'and', 'or', 'what', 'how', 'when', 'where', 'who', 'can', 'do', 'does', 'our', 'we', 'my', 'about'];

        $filtered = array_values(array_unique(array_filter(
            $tokens,
            static fn (string $t): bool => mb_strlen($t, 'UTF-8') >= 2 && ! in_array($t, $stopwords, true)
        )));

        return $filtered !== [] ? $filtered : array_values(array_filter($tokens));
    }

    /**
     * Score lexical keyword overlap with optional contact/email/URL masking and word-boundary awareness.
     *
     * @param  array<int, string>  $keywords
     * @param  array<int, string>  $explicitEmails
     */
    protected function keywordScore(
        string $content,
        ?string $sectionTitle,
        array $keywords,
        array $explicitEmails = [],
        bool $maskContactNoise = true
    ): float {
        if ($keywords === []) {
            return 0.0;
        }

        $combined = $content . ' ' . ($sectionTitle ?? '');
        if ($maskContactNoise) {
            $combined = $this->maskContactNoise($combined, $explicitEmails);
        }

        $haystack = mb_strtolower($combined, 'UTF-8');
        $hits = 0;

        foreach ($keywords as $word) {
            if ($this->matchesToken($haystack, $word)) {
                $hits++;
            }
        }

        return $hits / count($keywords);
    }

    /**
     * Score document title and section title overlap with query terms.
     *
     * @param  array<int, string>  $keywords
     * @param  array<int, string>  $explicitEmails
     */
    protected function titleScore(
        string $documentTitle,
        ?string $sectionTitle,
        array $keywords,
        array $explicitEmails = []
    ): float {
        if ($keywords === []) {
            return 0.0;
        }

        $header = trim($documentTitle . ' ' . ($sectionTitle ?? ''));
        if ($header === '') {
            return 0.0;
        }

        $haystack = mb_strtolower($this->maskContactNoise($header, $explicitEmails), 'UTF-8');
        $hits = 0;

        foreach ($keywords as $word) {
            if ($this->matchesToken($haystack, $word)) {
                $hits++;
            }
        }

        return $hits / count($keywords);
    }

    /**
     * Strip email addresses (except those explicitly queried) and URLs so TLDs like `.org`
     * or contact handles never act as false-positive subject keywords.
     *
     * @param  array<int, string>  $allowedEmails
     */
    protected function maskContactNoise(string $text, array $allowedEmails = []): string
    {
        $masked = preg_replace_callback(
            '/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/iu',
            static function (array $matches) use ($allowedEmails): string {
                $found = mb_strtolower($matches[0], 'UTF-8');

                return in_array($found, $allowedEmails, true) ? $matches[0] : ' ';
            },
            $text
        ) ?? $text;

        return preg_replace('/https?:\/\/\S+|www\.\S+/iu', ' ', $masked) ?? $masked;
    }

    protected function matchesToken(string $haystack, string $token): bool
    {
        $token = trim($token);
        if ($token === '') {
            return false;
        }

        // Pure ASCII tokens use word-boundary matching so `org` never matches `.org` or random substrings
        if (preg_match('/^[a-z0-9_\-]+$/i', $token) === 1) {
            if ($token === 'mail') {
                return preg_match('/\b(?:e-?)?mails?\b/iu', $haystack) === 1;
            }
            if ($token === 'org') {
                return preg_match('/\b(?:org|organization|organizational)\b/iu', $haystack) === 1;
            }

            $escaped = preg_quote($token, '/');
            $suffix = strlen($token) >= 4 ? '(?:s|es|ed|ing)?' : '';

            return preg_match('/\b' . $escaped . $suffix . '\b/iu', $haystack) === 1;
        }

        return str_contains($haystack, $token);
    }

    /**
     * @param  array<int, string>  $explicitEmails
     */
    protected function containsAnyExplicitEmail(string $content, array $explicitEmails): bool
    {
        $lower = mb_strtolower($content, 'UTF-8');
        foreach ($explicitEmails as $email) {
            if (str_contains($lower, $email)) {
                return true;
            }
        }

        return false;
    }
}
