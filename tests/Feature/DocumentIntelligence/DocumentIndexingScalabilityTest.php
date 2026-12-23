<?php

namespace Tests\Feature\DocumentIntelligence;

use App\AI\Services\AISettingsService;
use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Ingestion\IndexingService;
use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\DocumentIntelligence\Retrieval\HybridSearchService;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentProcessingLog;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class DocumentIndexingScalabilityTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-scale-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
        config()->set('document_intelligence.embeddings.provider', 'openai');
        config()->set('document_intelligence.embeddings.batch_size', 50);
        config()->set('document_intelligence.embeddings.retry_times', 1);
        config()->set('document_intelligence.embeddings.retry_sleep_ms', 10);
        config()->set('document_intelligence.rag.llm_rerank_enabled', false);

        app(AISettingsService::class)->flushCache();
    }

    private function createUser(?Department $dept = null): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $department = $dept ?? Department::firstOrCreate(['name' => 'HR']);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $department->id,
            'suspended' => false,
        ]);

        Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);
        $user->givePermissionTo('ai.access');

        return $user;
    }

    /**
     * Priority 1: Eliminating the 600-chunk ceiling.
     * Seed 660 authorized chunks across 3 policies where the target answer lives at chunk #650+.
     */
    public function test_hybrid_search_finds_target_chunk_beyond_600_chunks(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [0.0, 0.0, 1.0, 0.0]]],
            ], 200),
        ]);

        $user = $this->createUser();
        $docService = app(DocumentService::class);

        $doc = $docService->createFileDocument($user, [
            'title' => 'Finance Policy Manual',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('finance_seed.txt', 'Seed text'), false);

        $rev = $doc->currentRevision;
        $rev->forceFill([
            'indexing_status' => CompanyDocumentRevision::INDEXING_COMPLETED,
            'indexed_at' => now(),
            'activated_at' => now(),
        ])->save();

        CompanyDocument::withoutSyncingToSearch(function () use ($doc, $rev): void {
            $doc->forceFill(['active_indexed_revision_id' => $rev->id])->save();
        });

        // Bulk insert 659 filler chunks + 1 target chunk at index 659 (660 total > legacy 600 limit!)
        $now = now();
        $chunkRows = [];
        for ($i = 0; $i < 660; $i++) {
            $isTarget = $i === 659;
            $content = $isTarget
                ? 'Finance Petty Cash Policy: Maximum petty cash reimbursement limit per receipt is 150,000 MMK with original tax invoice.'
                : "General filler policy paragraph number {$i} describing standard administrative office procedures.";

            $chunkRows[] = [
                'company_document_id' => $doc->id,
                'company_document_revision_id' => $rev->id,
                'chunk_index' => $i,
                'page_number' => (int) floor($i / 7) + 1,
                'section_title' => $isTarget ? 'Finance Policy > Petty Cash' : 'General Policy',
                'content' => $content,
                'token_estimate' => 25,
                'content_hash' => hash('sha256', $content . ':' . $i),
                'metadata' => json_encode([
                    'document_title' => 'Finance Policy Manual',
                    'section_path' => $isTarget ? ['Finance Policy', 'Petty Cash'] : ['General Policy'],
                    'page_start' => (int) floor($i / 7) + 1,
                    'page_end' => (int) floor($i / 7) + 1,
                ]),
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        foreach (array_chunk($chunkRows, 100) as $batch) {
            CompanyDocumentChunk::insert($batch);
        }

        $insertedChunks = CompanyDocumentChunk::query()
            ->where('company_document_revision_id', $rev->id)
            ->orderBy('chunk_index')
            ->get(['id', 'chunk_index']);

        $embedRows = [];
        foreach ($insertedChunks as $row) {
            $vec = $row->chunk_index === 659 ? [0.0, 0.0, 1.0, 0.0] : [1.0, 0.0, 0.0, 0.0];
            $embedRows[] = [
                'chunk_id' => $row->id,
                'company_document_id' => $doc->id,
                'company_document_revision_id' => $rev->id,
                'provider' => 'openai',
                'model' => 'text-embedding-3-small',
                'dimensions' => 4,
                'vector' => json_encode($vec),
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        foreach (array_chunk($embedRows, 100) as $batch) {
            CompanyDocumentEmbedding::insert($batch);
        }

        $results = app(HybridSearchService::class)->search(
            $user,
            'What is the maximum petty cash reimbursement limit?'
        );

        $this->assertNotEmpty($results);
        $this->assertSame(659, $results[0]->chunk->chunk_index);
        $this->assertStringContainsString('150,000 MMK', $results[0]->chunk->content);
        $this->assertSame(['Finance Policy', 'Petty Cash'], $results[0]->chunk->metadata['section_path']);
    }

    /**
     * Priority 3: Version-safe zero-downtime indexing.
     * When v2 fails to index, `active_indexed_revision_id` stays on v1 and RAG keeps answering from v1;
     * when v3 succeeds, `active_indexed_revision_id` switches atomically to v3.
     */
    public function test_failed_v2_revision_keeps_v1_searchable_and_v3_switches_atomically(): void
    {
        $user = $this->createUser();
        $docService = app(DocumentService::class);
        $versionService = app(DocumentVersionService::class);
        $indexer = app(IndexingService::class);

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [0.8, 0.2, 0.1, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_v_safe',
                'model' => 'gpt-4.1-mini',
                'status' => 'completed',
                'output_text' => 'Annual leave entitlement is 12 days per year [SOURCE 1].',
                'usage' => ['input_tokens' => 100, 'output_tokens' => 18],
            ], 200),
        ]);

        // 1. Create & index v1
        $doc = $docService->createFileDocument($user, [
            'title' => 'HR Leave Policy',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'leave_v1.txt',
            '# Leave Policy\nAnnual leave entitlement is 12 days per year.'
        ), true);

        $doc->refresh();
        $v1 = $doc->currentRevision;
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $v1->indexing_status);
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);
        $this->assertNotNull($v1->activated_at);
        $this->assertSame('policy', $doc->ai_document_type);
        $this->assertSame('hr_leave_policy', $doc->ai_subject);

        // 2. Upload v2 that has NO extractable text (fails indexing)
        $v2 = $versionService->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent('leave_v2.txt', '   '),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );
        $indexer->indexRevision($v2->fresh('document'));

        $v2->refresh();
        $doc->refresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_FAILED, $v2->indexing_status);
        $this->assertSame($v2->id, $doc->current_revision_id);
        // CRITICAL: active_indexed_revision_id MUST remain on v1!
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);

        // RAG search still serves v1 with ZERO downtime
        $answerFromV1 = app(DocumentAssistant::class)->ask($user, 'How many annual leave days are allowed?');
        $this->assertFalse($answerFromV1['insufficient_evidence']);
        $this->assertCount(1, $answerFromV1['citations']);
        $this->assertSame(1, $answerFromV1['citations'][0]['version']);

        // 3. Upload valid v3 -> switches active_indexed_revision_id atomically to v3
        $v3 = $versionService->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent(
                'leave_v3.txt',
                '# Leave Policy\nAnnual leave entitlement is 15 days per year starting 2027.'
            ),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );
        $indexer->indexRevision($v3->fresh('document'));

        $v3->refresh();
        $doc->refresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $v3->indexing_status);
        $this->assertSame($v3->id, $doc->active_indexed_revision_id);
        $this->assertSame(1, $v3->indexing_metadata['total_chunks']);
        $this->assertArrayHasKey('extraction_duration_ms', $v3->indexing_metadata);
        $this->assertArrayHasKey('embedding_duration_ms', $v3->indexing_metadata);
        $this->assertArrayHasKey('batch_stats', $v3->indexing_metadata);
    }

    /**
     * Priority 2: OpenAI batching (120 chunks => 3 HTTP calls: 50+50+20) + dimension-safe hash reuse.
     */
    public function test_openai_batch_embedding_batches_120_chunks_and_reuses_unchanged_hashes_with_matching_dimensions(): void
    {
        $user = $this->createUser();
        $embeddingCalls = 0;

        Http::fake([
            'https://api.openai.com/v1/embeddings' => function (HttpClientRequest $req) use (&$embeddingCalls) {
                $embeddingCalls++;
                $inputs = $req['input'] ?? [];
                $data = [];
                foreach (array_values($inputs) as $idx => $txt) {
                    $data[] = [
                        'index' => $idx,
                        'embedding' => [0.1, 0.2, 0.3, 0.4],
                    ];
                }

                return Http::response(['data' => $data], 200);
            },
        ]);

        // Build a large TXT file with 120 distinct paragraphs long enough to produce ~120 chunks at target_tokens=100
        config()->set('document_intelligence.chunking.target_tokens', 100);
        config()->set('document_intelligence.chunking.overlap_tokens', 0);

        $paragraphs = [];
        for ($i = 1; $i <= 120; $i++) {
            $paragraphs[] = "Section {$i} Policy Rule: " . str_repeat("Employee compliance requirement number {$i}. ", 10);
        }
        $largeContent = implode("\n\n", $paragraphs);

        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Large Operational Policy Manual',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('large_policy.txt', $largeContent), true);

        $v1 = $doc->currentRevision->fresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $v1->indexing_status);
        $totalChunks = (int) $v1->indexing_metadata['total_chunks'];
        $this->assertGreaterThanOrEqual(105, $totalChunks);

        $expectedBatches = (int) ceil($totalChunks / 50);
        $this->assertSame($expectedBatches, $embeddingCalls);
        $this->assertSame($expectedBatches, $v1->indexing_metadata['batch_stats']['batches_sent']);
        $this->assertSame(0, $v1->indexing_metadata['reused_chunks']);

        // Now upload v2 with identical text -> ALL chunks reuse cached vectors (0 new embedding calls!)
        $embeddingCallsBeforeV2 = $embeddingCalls;
        $v2 = app(DocumentVersionService::class)->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent('large_policy_v2.txt', $largeContent),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: true,
        );

        $v2->refresh();
        $this->assertSame($embeddingCallsBeforeV2, $embeddingCalls);
        $this->assertSame($totalChunks, $v2->indexing_metadata['reused_chunks']);
        $this->assertSame(0, $v2->indexing_metadata['embedded_chunks']);
    }

    /**
     * Priority 2: Admin-verified document classification is preserved across reindex,
     * and classification is strictly a SOFT boost (never blocks relevant procedures inside general manuals).
     */
    public function test_admin_verified_classification_persists_and_does_not_block_general_policy_retrieval(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [0.9, 0.1, 0.0, 0.0]]],
            ], 200),
        ]);

        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'General IT Operations Manual',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'it_manual.txt',
            "# CCTV Access Procedure\nTo request CCTV access, the department head emails it@shwetatar.org with branch details."
        ), true);

        // Simulate admin verifying classification as general handbook
        CompanyDocument::withoutSyncingToSearch(function () use ($doc): void {
            $doc->forceFill([
                'ai_document_type' => 'handbook',
                'ai_subject' => 'verified_it_handbook',
                'ai_classification_verified' => true,
            ])->save();
        });

        // Re-index must preserve verified classification
        app(IndexingService::class)->indexRevision($doc->currentRevision->fresh('document'));
        $doc->refresh();
        $this->assertSame('handbook', $doc->ai_document_type);
        $this->assertSame('verified_it_handbook', $doc->ai_subject);
        $this->assertTrue($doc->ai_classification_verified);

        // Searching CCTV access still retrieves it despite 'handbook' / 'verified_it_handbook' classification
        $hits = app(HybridSearchService::class)->search($user, 'CCTV access request ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertNotEmpty($hits);
        $this->assertSame($doc->uuid, $hits[0]->document->uuid);
    }

    /**
     * Reliability: ProcessDocumentVersionJob::failed() and stale-processing recovery
     * ensure revisions NEVER stay stuck in `processing` forever and preserve v1 live search.
     */
    public function test_job_failed_hook_and_stale_recovery_preserve_active_v1_and_log_granular_stages(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [0.5, 0.5, 0.0, 0.0]]],
            ], 200),
        ]);

        $user = $this->createUser();
        $docService = app(DocumentService::class);
        $versionService = app(DocumentVersionService::class);

        // 1. Index v1 and verify granular stage logs
        $doc = $docService->createFileDocument($user, [
            'title' => 'Department Policy 56p',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('policy_v1.txt', '# Policy\nVersion 1 live content.'), true);

        $doc->refresh();
        $v1 = $doc->currentRevision;
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);

        $stages = CompanyDocumentProcessingLog::query()
            ->where('company_document_revision_id', $v1->id)
            ->where('status', 'completed')
            ->pluck('stage')
            ->all();
        $this->assertContains('extract', $stages);
        $this->assertContains('chunk', $stages);
        $this->assertContains('embed', $stages);
        $this->assertContains('index', $stages);

        // 2. Simulate v2 crashing mid-processing via ProcessDocumentVersionJob::failed()
        $v2 = $versionService->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent('policy_v2.txt', 'Partial v2 content'),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );
        $v2->forceFill(['indexing_status' => CompanyDocumentRevision::INDEXING_PROCESSING])->save();

        (new ProcessDocumentVersionJob($v2->id))->failed(new \RuntimeException('Allowed memory size exhausted'));

        $v2->refresh();
        $doc->refresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_FAILED, $v2->indexing_status);
        $this->assertStringContainsString('Allowed memory size exhausted', (string) $v2->indexing_error);
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);

        // 3. Create v3 and v4 first, then backdate v3 to simulate stuck in `processing` for 45 min vs v4 fresh (1 min old)
        $v3 = $versionService->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent('policy_v3.txt', 'Stale v3 content'),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );
        $v4 = $versionService->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent('policy_v4.txt', 'Fresh v4 content'),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );

        \Illuminate\Support\Facades\DB::table('company_document_revisions')
            ->where('id', $v3->id)
            ->update([
                'indexing_status' => CompanyDocumentRevision::INDEXING_PROCESSING,
                'updated_at' => now()->subMinutes(45),
            ]);

        \Illuminate\Support\Facades\DB::table('company_document_revisions')
            ->where('id', $v4->id)
            ->update([
                'indexing_status' => CompanyDocumentRevision::INDEXING_PROCESSING,
                'updated_at' => now()->subMinute(),
            ]);

        $recovered = app(IndexingService::class)->markStaleProcessingAsFailed(10);
        $this->assertSame(1, $recovered);

        $v3->refresh();
        $v4->refresh();
        $doc->refresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_FAILED, $v3->indexing_status);
        $this->assertStringContainsString('timed out', (string) $v3->indexing_error);
        $this->assertSame(CompanyDocumentRevision::INDEXING_PROCESSING, $v4->indexing_status);
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);
    }
}
