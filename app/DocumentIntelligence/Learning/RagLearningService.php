<?php

namespace App\DocumentIntelligence\Learning;

use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\RAG\LanguagePolicyService;
use App\Models\AI\AIRagDiagnostic;
use App\Models\AI\AIRagFeedback;
use App\Models\AI\AIRagLearningExample;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Throwable;

class RagLearningService
{
    public function __construct(
        protected LanguagePolicyService $languagePolicy,
        protected EmbeddingService $embeddingService,
    ) {}

    /**
     * Normalize a question for lexical matching & duplicate grouping without growing
     * any hardcoded company-specific synonym dictionary.
     */
    public function normalizeQuestion(string $question): string
    {
        $clean = mb_strtolower(trim($question), 'UTF-8');
        $clean = preg_replace('/[\p{P}\p{S}]+/u', ' ', $clean) ?? $clean;
        $clean = preg_replace('/\s+/u', ' ', $clean) ?? $clean;

        return trim($clean);
    }

    /**
     * @return array<string, mixed>
     */
    public function dashboardSummary(): array
    {
        $feedbackTotal = AIRagFeedback::count();
        $feedbackPending = AIRagFeedback::where('review_status', AIRagFeedback::REVIEW_PENDING)->count();
        $retrievalIssues = AIRagFeedback::whereIn('reason', [
            AIRagFeedback::REASON_WRONG_DOCUMENT,
            AIRagFeedback::REASON_UNSUPPORTED_BY_SOURCE,
            AIRagFeedback::REASON_INCORRECT_ANSWER,
        ])->count();
        $examplesApproved = AIRagLearningExample::where('approval_status', AIRagLearningExample::STATUS_APPROVED)->count();
        $examplesPublished = AIRagLearningExample::where('approval_status', AIRagLearningExample::STATUS_APPROVED)
            ->where('is_published', true)
            ->count();

        $knowledgeGapCount = AIRagFeedback::where('reason', AIRagFeedback::REASON_MISSING_INFORMATION)->count()
            + AIRagDiagnostic::where('evidence_status', 'insufficient')->count();

        $staleCount = 0;
        $approvedExamples = AIRagLearningExample::query()
            ->with('document:id,uuid,title,active_indexed_revision_id')
            ->where('approval_status', AIRagLearningExample::STATUS_APPROVED)
            ->where('expected_action', AIRagLearningExample::ACTION_ANSWER)
            ->get();

        foreach ($approvedExamples as $ex) {
            if (! $this->validateExampleFreshness($ex)['valid']) {
                $staleCount++;
            }
        }

        // Group top recurring insufficient-evidence queries as actionable knowledge gaps
        $knowledgeGaps = AIRagDiagnostic::query()
            ->select('query_hash', DB::raw('MAX(query_preview) as query_preview'), DB::raw('MAX(detected_language) as language'), DB::raw('COUNT(*) as occurrences'), DB::raw('MAX(created_at) as last_seen_at'))
            ->where('evidence_status', 'insufficient')
            ->whereNotNull('query_preview')
            ->groupBy('query_hash')
            ->orderByDesc('occurrences')
            ->limit(15)
            ->get()
            ->map(static fn ($row): array => [
                'query_hash' => (string) $row->query_hash,
                'query_preview' => (string) $row->query_preview,
                'language' => (string) $row->language,
                'occurrences' => (int) $row->occurrences,
                'last_seen_at' => (string) $row->last_seen_at,
            ])
            ->values()
            ->all();

        return [
            'kpis' => [
                'feedback_total' => $feedbackTotal,
                'feedback_pending' => $feedbackPending,
                'examples_approved' => $examplesApproved,
                'examples_published' => $examplesPublished,
                'retrieval_issues' => $retrievalIssues,
                'knowledge_gaps' => $knowledgeGapCount,
                'stale_examples' => $staleCount,
            ],
            'knowledge_gaps' => $knowledgeGaps,
        ];
    }

    /**
     * Load feedback alongside its exact RAG diagnostic and available active-revision chunks
     * so an AI admin can verify and pin exact evidence.
     *
     * @return array<string, mixed>
     */
    public function inspectFeedback(AIRagFeedback $feedback): array
    {
        $feedback->loadMissing([
            'diagnostic',
            'user:id,name,email',
            'reviewer:id,name',
            'correctedDocument:id,uuid,title,active_indexed_revision_id,current_revision_id',
            'learningExample',
        ]);

        $diagnostic = $feedback->diagnostic;
        $candidateDocUuids = [];
        if ($diagnostic && is_array($diagnostic->retrieved_document_ids)) {
            foreach ($diagnostic->retrieved_document_ids as $uuid) {
                if (is_string($uuid) && $uuid !== '') {
                    $candidateDocUuids[] = $uuid;
                }
            }
        }
        if ($feedback->correctedDocument?->uuid) {
            $candidateDocUuids[] = $feedback->correctedDocument->uuid;
        }
        $candidateDocUuids = array_values(array_unique($candidateDocUuids));

        $documentsWithChunks = [];
        if ($candidateDocUuids !== []) {
            $docs = CompanyDocument::query()
                ->whereIn('uuid', $candidateDocUuids)
                ->get(['id', 'uuid', 'title', 'active_indexed_revision_id', 'current_revision_id']);

            foreach ($docs as $doc) {
                $revId = $doc->active_indexed_revision_id ?: $doc->current_revision_id;
                $chunks = $revId
                    ? CompanyDocumentChunk::query()
                        ->where('company_document_revision_id', $revId)
                        ->orderBy('chunk_index')
                        ->limit(40)
                        ->get(['id', 'chunk_index', 'page_number', 'section_title', 'content', 'content_hash'])
                        ->map(static fn (CompanyDocumentChunk $c): array => [
                            'id' => (int) $c->id,
                            'chunk_index' => (int) $c->chunk_index,
                            'page_number' => $c->page_number,
                            'section_title' => $c->section_title,
                            'content_preview' => Str::limit((string) $c->content, 260, '...'),
                            'content_hash' => (string) $c->content_hash,
                        ])
                        ->all()
                    : [];

                $documentsWithChunks[] = [
                    'id' => (int) $doc->id,
                    'uuid' => (string) $doc->uuid,
                    'title' => (string) $doc->title,
                    'active_revision_id' => $revId ? (int) $revId : null,
                    'chunks' => $chunks,
                ];
            }
        }

        return [
            'feedback' => $feedback,
            'diagnostic' => $diagnostic,
            'candidate_documents' => $documentsWithChunks,
        ];
    }

    /**
     * Admin approves user feedback into a revision-pinned & chunk-hash-verified learning example.
     * User `correction_text` is NEVER injected into RAG knowledge — only verified document chunks are pinned.
     *
     * @param  array<string, mixed>  $data
     */
    public function approveFeedback(User $admin, AIRagFeedback $feedback, array $data): AIRagLearningExample
    {
        $feedback->loadMissing('diagnostic');
        $diagnostic = $feedback->diagnostic;

        $question = trim((string) ($data['question'] ?? $diagnostic?->query_preview ?? ''));
        if ($question === '') {
            throw new InvalidArgumentException('A valid question is required to create a learning example.');
        }

        $expectedAction = (string) ($data['expected_action'] ?? AIRagLearningExample::ACTION_ANSWER);
        if (! in_array($expectedAction, [AIRagLearningExample::ACTION_ANSWER, AIRagLearningExample::ACTION_ABSTAIN], true)) {
            throw new InvalidArgumentException('expected_action must be answer or abstain.');
        }

        $docId = null;
        $revId = null;
        $chunkIds = null;
        $chunkHashes = null;
        $excludedRefs = null;

        if ($expectedAction === AIRagLearningExample::ACTION_ANSWER) {
            $revId = (int) ($data['company_document_revision_id'] ?? 0);
            $requestedChunkIds = array_values(array_unique(array_filter(
                array_map('intval', (array) ($data['relevant_chunk_ids'] ?? [])),
                static fn (int $id): bool => $id > 0
            )));

            if ($revId <= 0 || $requestedChunkIds === []) {
                throw new InvalidArgumentException('Answer learning examples must pin a document revision and at least one verified chunk.');
            }

            $revision = CompanyDocumentRevision::findOrFail($revId);
            $chunks = CompanyDocumentChunk::query()
                ->where('company_document_revision_id', $revision->id)
                ->whereIn('id', $requestedChunkIds)
                ->get(['id', 'content_hash']);

            if ($chunks->isEmpty() || $chunks->count() !== count($requestedChunkIds)) {
                throw new InvalidArgumentException('All selected chunks must belong to the specified document revision.');
            }

            $docId = (int) $revision->company_document_id;
            $chunkIds = $chunks->pluck('id')->map(static fn ($id): int => (int) $id)->values()->all();
            $chunkHashes = [];
            foreach ($chunks as $chunk) {
                $chunkHashes[(string) $chunk->id] = (string) $chunk->content_hash;
            }
        } else {
            // Non-blocking abstention: record ONLY specific previously mismatched document+revision pairs
            $rawRefs = (array) ($data['excluded_document_refs'] ?? []);
            if ($rawRefs === [] && $diagnostic && is_array($diagnostic->retrieved_document_ids)) {
                $docs = CompanyDocument::query()
                    ->whereIn('uuid', $diagnostic->retrieved_document_ids)
                    ->get(['id', 'active_indexed_revision_id', 'current_revision_id']);
                foreach ($docs as $d) {
                    $rId = $d->active_indexed_revision_id ?: $d->current_revision_id;
                    if ($rId) {
                        $rawRefs[] = ['document_id' => (int) $d->id, 'revision_id' => (int) $rId];
                    }
                }
            }

            $normalizedRefs = [];
            foreach ($rawRefs as $ref) {
                if (is_array($ref) && ! empty($ref['document_id']) && ! empty($ref['revision_id'])) {
                    $normalizedRefs[] = [
                        'document_id' => (int) $ref['document_id'],
                        'revision_id' => (int) $ref['revision_id'],
                    ];
                }
            }
            $excludedRefs = $normalizedRefs !== [] ? $normalizedRefs : null;
        }

        $normalized = $this->normalizeQuestion($question);
        $questionHash = hash('sha256', $normalized);
        $language = $this->languagePolicy->detectLanguage($question);
        $publishNow = (bool) ($data['publish'] ?? false);

        // Optional question embedding ONLY when explicitly enabled by config
        $embedding = null;
        $embedProvider = null;
        $embedModel = null;
        if ((bool) config('document_intelligence.learning.semantic_match_enabled', false)) {
            try {
                $embedding = $this->embeddingService->embed($question);
                $embedProvider = $this->embeddingService->providerName();
                $embedModel = $this->embeddingService->modelName();
            } catch (Throwable $e) {
                Log::info('Optional learning example embedding skipped', ['exception' => $e::class]);
            }
        }

        return DB::transaction(function () use (
            $admin,
            $feedback,
            $diagnostic,
            $question,
            $normalized,
            $questionHash,
            $embedding,
            $embedProvider,
            $embedModel,
            $language,
            $expectedAction,
            $docId,
            $revId,
            $chunkIds,
            $chunkHashes,
            $excludedRefs,
            $publishNow,
            $data
        ): AIRagLearningExample {
            $example = AIRagLearningExample::updateOrCreate(
                ['source_feedback_id' => $feedback->id],
                [
                    'source_diagnostic_id' => $diagnostic?->id,
                    'question' => $question,
                    'normalized_question' => $normalized,
                    'question_hash' => $questionHash,
                    'question_embedding' => $embedding,
                    'embedding_provider' => $embedProvider,
                    'embedding_model' => $embedModel,
                    'language' => $language,
                    'expected_action' => $expectedAction,
                    'company_document_id' => $docId,
                    'company_document_revision_id' => $revId,
                    'relevant_chunk_ids' => $chunkIds,
                    'relevant_chunk_hashes' => $chunkHashes,
                    'excluded_document_refs' => $excludedRefs,
                    'approval_status' => AIRagLearningExample::STATUS_APPROVED,
                    'is_published' => $publishNow,
                    'approved_by' => $admin->id,
                    'approved_at' => now(),
                    'published_at' => $publishNow ? now() : null,
                    'notes' => isset($data['notes']) ? trim((string) $data['notes']) ?: null : null,
                ]
            );

            $feedback->forceFill([
                'review_status' => AIRagFeedback::REVIEW_APPROVED,
                'reviewed_by' => $admin->id,
                'reviewed_at' => now(),
                'review_notes' => isset($data['notes']) ? trim((string) $data['notes']) ?: null : null,
            ])->save();

            return $example;
        });
    }

    public function rejectFeedback(User $admin, AIRagFeedback $feedback, ?string $notes = null): AIRagFeedback
    {
        $feedback->forceFill([
            'review_status' => AIRagFeedback::REVIEW_REJECTED,
            'reviewed_by' => $admin->id,
            'reviewed_at' => now(),
            'review_notes' => $notes !== null ? (trim($notes) ?: null) : null,
        ])->save();

        return $feedback;
    }

    /**
     * Explicit release control: validates freshness (active revision + live chunk SHA-256 hashes)
     * before allowing an approved `answer` example to be published into production retrieval.
     */
    public function setPublished(User $admin, AIRagLearningExample $example, bool $publish): AIRagLearningExample
    {
        if ($publish) {
            if ($example->approval_status !== AIRagLearningExample::STATUS_APPROVED) {
                throw new InvalidArgumentException('Only approved learning examples can be published.');
            }

            $freshness = $this->validateExampleFreshness($example);
            if (! $freshness['valid']) {
                throw new InvalidArgumentException('Cannot publish stale learning example: ' . ($freshness['reason'] ?? 'revision or chunk hash changed.'));
            }
        }

        $example->forceFill([
            'is_published' => $publish,
            'published_at' => $publish ? now() : null,
            'approved_by' => $example->approved_by ?? $admin->id,
        ])->save();

        return $example;
    }

    /**
     * Verify BOTH revision identity (`active_indexed_revision_id`) AND every pinned chunk's live SHA-256 `content_hash`.
     *
     * @return array{valid: bool, reason: ?string}
     */
    public function validateExampleFreshness(AIRagLearningExample $example): array
    {
        if ($example->expected_action !== AIRagLearningExample::ACTION_ANSWER) {
            return ['valid' => true, 'reason' => null];
        }

        if (! $example->company_document_id || ! $example->company_document_revision_id) {
            return ['valid' => false, 'reason' => 'missing_document_or_revision'];
        }

        $doc = $example->relationLoaded('document')
            ? $example->document
            : CompanyDocument::find($example->company_document_id);

        if (! $doc) {
            return ['valid' => false, 'reason' => 'document_deleted'];
        }

        if ((int) $doc->active_indexed_revision_id !== (int) $example->company_document_revision_id) {
            return ['valid' => false, 'reason' => 'revision_superseded'];
        }

        $pinnedIds = array_values(array_map('intval', (array) ($example->relevant_chunk_ids ?? [])));
        $pinnedHashes = is_array($example->relevant_chunk_hashes) ? $example->relevant_chunk_hashes : [];

        if ($pinnedIds === []) {
            return ['valid' => false, 'reason' => 'missing_chunk_ids'];
        }

        $liveChunks = CompanyDocumentChunk::query()
            ->where('company_document_revision_id', $example->company_document_revision_id)
            ->whereIn('id', $pinnedIds)
            ->get(['id', 'content_hash'])
            ->keyBy('id');

        foreach ($pinnedIds as $chunkId) {
            $chunk = $liveChunks->get($chunkId);
            if (! $chunk) {
                return ['valid' => false, 'reason' => "chunk_{$chunkId}_missing"];
            }
            $expectedHash = (string) ($pinnedHashes[(string) $chunkId] ?? $pinnedHashes[$chunkId] ?? '');
            if ($expectedHash === '' || ! hash_equals($expectedHash, (string) $chunk->content_hash)) {
                return ['valid' => false, 'reason' => "chunk_{$chunkId}_hash_mismatch"];
            }
        }

        return ['valid' => true, 'reason' => null];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function exportEvaluationDataset(): array
    {
        return AIRagLearningExample::query()
            ->with(['document:id,uuid,title,active_indexed_revision_id'])
            ->where('approval_status', AIRagLearningExample::STATUS_APPROVED)
            ->orderBy('id')
            ->get()
            ->map(function (AIRagLearningExample $ex): array {
                $fresh = $this->validateExampleFreshness($ex);

                return [
                    'id' => 'LEX-' . $ex->id,
                    'question' => $ex->question,
                    'language' => $ex->language,
                    'expected_action' => $ex->expected_action,
                    'document_uuid' => $ex->document?->uuid,
                    'document_title' => $ex->document?->title,
                    'revision_id' => $ex->company_document_revision_id,
                    'relevant_chunk_ids' => $ex->relevant_chunk_ids,
                    'relevant_chunk_hashes' => $ex->relevant_chunk_hashes,
                    'excluded_document_refs' => $ex->excluded_document_refs,
                    'is_published' => (bool) $ex->is_published,
                    'freshness_valid' => $fresh['valid'],
                    'freshness_reason' => $fresh['reason'],
                ];
            })
            ->values()
            ->all();
    }
}
