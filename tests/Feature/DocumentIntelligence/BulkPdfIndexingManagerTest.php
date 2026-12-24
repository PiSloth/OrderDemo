<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Ingestion\BulkIndexingManagerService;
use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\Ingestion\GlobalEmbeddingRateLimiter;
use App\DocumentIntelligence\Ingestion\IndexingService;
use App\DocumentIntelligence\Jobs\EmbedDocumentBatchJob;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\Department;
use App\Models\DocumentIntelligence\AIEmbeddingRateLimit;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\DocumentIntelligence\CompanyDocumentEmbeddingBatch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class BulkPdfIndexingManagerTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('document_intelligence.embeddings.provider', 'gemini');
        config()->set('document_intelligence.embeddings.gemini_model', 'gemini-embedding-001');
        config()->set('document_intelligence.embeddings.batch_size', 2);
        config()->set('document_intelligence.embeddings.target_rpm', 90);
        config()->set('document_intelligence.embeddings.max_batch_attempts', 4);
        config()->set('document_intelligence.chunking.target_tokens', 100);
        config()->set('document_intelligence.chunking.overlap_tokens', 0);
        config()->set('ai.providers.gemini.api_key', 'AIza-test-bulk-key-never-leak');
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
    }

    private function createUser(?Department $dept = null, string $positionName = 'Super Admin'): User
    {
        $position = Position::firstOrCreate(['name' => $positionName]);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $department = $dept ?? Department::firstOrCreate(['name' => 'HR']);

        return User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $department->id,
            'suspended' => false,
        ]);
    }

    /**
     * Cases 6 & 7: Successful delayed retry after 429 retryDelay=41s + zero duplicate completed batch processing.
     */
    public function test_delayed_429_retry_succeeds_and_completed_batch_is_never_re_embedded(): void
    {
        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Employee Handbook Retry Test',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'handbook.txt',
            "Policy Rule One: " . str_repeat('Employees must arrive on time. ', 8) . "\n\n"
            . "Policy Rule Two: " . str_repeat('Leave requests require approval. ', 8)
        ), false);

        $rev = $doc->currentRevision;
        $prep = app(IndexingService::class)->prepareRevisionBatches($rev->fresh('document'));
        $this->assertFalse($prep['completed']);
        $this->assertCount(1, $prep['batch_ids']);
        $batchId = $prep['batch_ids'][0];

        $apiCalls = 0;
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:batchEmbedContents' => function () use (&$apiCalls) {
                $apiCalls++;
                if ($apiCalls === 1) {
                    return Http::response([
                        'error' => [
                            'code' => 429,
                            'status' => 'RESOURCE_EXHAUSTED',
                            'message' => 'Quota exceeded, check billing details.',
                            'details' => [
                                [
                                    '@type' => 'type.googleapis.com/google.rpc.QuotaFailure',
                                    'violations' => [[
                                        'quotaMetric' => 'generativelanguage.googleapis.com/embed_content_free_tier_requests',
                                        'quotaId' => 'EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier',
                                        'quotaValue' => '100',
                                    ]],
                                ],
                                [
                                    '@type' => 'type.googleapis.com/google.rpc.RetryInfo',
                                    'retryDelay' => '41s',
                                ],
                            ],
                        ],
                    ], 429);
                }

                return Http::response([
                    'embeddings' => [
                        ['values' => [0.1, 0.2, 0.3, 0.4]],
                        ['values' => [0.5, 0.6, 0.7, 0.8]],
                    ],
                ], 200);
            },
        ]);

        // Attempt 1 hits 429 retryDelay=41s -> marks batch `retrying` & sets cooldown
        (new EmbedDocumentBatchJob($batchId))->handle(
            app(EmbeddingService::class),
            app(GlobalEmbeddingRateLimiter::class),
            app(IndexingService::class),
        );

        $batch = CompanyDocumentEmbeddingBatch::findOrFail($batchId);
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_RETRYING, $batch->status);
        $this->assertSame(1, $batch->attempts);
        $this->assertNotNull($batch->next_retry_at);
        $this->assertSame(1, $apiCalls);

        // Simulate cooldown elapsed
        AIEmbeddingRateLimit::query()->update(['cooldown_until' => now()->subSecond()]);

        // Attempt 2 succeeds -> embeds chunks & activates revision!
        (new EmbedDocumentBatchJob($batchId))->handle(
            app(EmbeddingService::class),
            app(GlobalEmbeddingRateLimiter::class),
            app(IndexingService::class),
        );

        $batch->refresh();
        $rev->refresh();
        $doc->refresh();
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_COMPLETED, $batch->status);
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $rev->indexing_status);
        $this->assertSame($rev->id, $doc->active_indexed_revision_id);
        $this->assertSame(2, $apiCalls);

        // Case 7: Re-running completed batch MUST make ZERO Gemini API calls!
        (new EmbedDocumentBatchJob($batchId))->handle(
            app(EmbeddingService::class),
            app(GlobalEmbeddingRateLimiter::class),
            app(IndexingService::class),
        );
        $this->assertSame(2, $apiCalls);
    }

    /**
     * Case 8: VPS restart recovery — expired in-flight lock + stale `processing` batch recovered cleanly,
     * while completed batches stay completed.
     */
    public function test_vps_restart_recovery_recovers_stale_batch_and_preserves_completed_batches(): void
    {
        Queue::fake();
        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'VPS Recovery Policy',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'vps.txt',
            "P1: " . str_repeat('Rule one text. ', 15) . "\n\n"
            . "P2: " . str_repeat('Rule two text. ', 15) . "\n\n"
            . "P3: " . str_repeat('Rule three text. ', 15)
        ), false);

        $prep = app(IndexingService::class)->prepareRevisionBatches($doc->currentRevision->fresh('document'));
        $this->assertGreaterThanOrEqual(2, count($prep['batch_ids']));

        $b1 = CompanyDocumentEmbeddingBatch::findOrFail($prep['batch_ids'][0]);
        $b2 = CompanyDocumentEmbeddingBatch::findOrFail($prep['batch_ids'][1]);

        $b1->forceFill([
            'status' => CompanyDocumentEmbeddingBatch::STATUS_COMPLETED,
            'completed_at' => now()->subMinutes(30),
        ])->save();

        $b2->forceFill([
            'status' => CompanyDocumentEmbeddingBatch::STATUS_PROCESSING,
            'started_at' => now()->subMinutes(25),
        ])->save();

        // Simulate expired in-flight lock left behind by a crashed worker before VPS restart
        AIEmbeddingRateLimit::create([
            'scope_key' => 'gemini:gemini-embedding-001',
            'provider' => 'gemini',
            'model' => 'gemini-embedding-001',
            'target_rpm' => 90,
            'in_flight_token' => 'crashed-worker-token',
            'in_flight_expires_at' => now()->subMinutes(10),
        ]);

        Artisan::call('di:dispatch-embedding-batches');

        $b1->refresh();
        $b2->refresh();
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_COMPLETED, $b1->status);
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_RETRYING, $b2->status);
        Queue::assertPushed(EmbedDocumentBatchJob::class, static fn (EmbedDocumentBatchJob $job): bool => $job->batchId === $b2->id);
    }

    /**
     * Case 9: Partial batch failure preserves v1 live; retrying failed batches embeds ONLY failed batch 2 and activates v2.
     */
    public function test_partial_batch_failure_preserves_v1_and_retries_only_failed_batch(): void
    {
        $user = $this->createUser();
        $docService = app(DocumentService::class);
        $versionService = app(DocumentVersionService::class);

        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'embedding' => ['values' => [0.8, 0.2, 0.1, 0.0]],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/models/*:batchEmbedContents' => Http::sequence()
                ->push(['embeddings' => [['values' => [0.1, 0.2, 0.3, 0.4]], ['values' => [0.2, 0.3, 0.4, 0.5]]]], 200)
                ->push(['error' => ['status' => 'INTERNAL', 'message' => 'temp failure']], 500)
                ->push(['embeddings' => [['values' => [0.6, 0.7, 0.8, 0.9]], ['values' => [0.3, 0.4, 0.5, 0.6]]]], 200),
        ]);

        // Seed v1 live
        $doc = $docService->createFileDocument($user, [
            'title' => 'Partial Failure Policy',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('v1.txt', 'Live version 1 policy text.'), true);
        $doc->refresh();
        $v1 = $doc->currentRevision;
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);

        // Upload v2 with 4 chunks (2 batches of 2)
        $v2 = $versionService->uploadNewVersion(
            document: $doc,
            file: UploadedFile::fake()->createWithContent(
                'v2.txt',
                "Alpha: " . str_repeat('Alpha clause text. ', 14) . "\n\n"
                . "Beta: " . str_repeat('Beta clause text. ', 14) . "\n\n"
                . "Gamma: " . str_repeat('Gamma clause text. ', 14) . "\n\n"
                . "Delta: " . str_repeat('Delta clause text. ', 14)
            ),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );

        $prep = app(IndexingService::class)->prepareRevisionBatches($v2->fresh('document'));
        $this->assertCount(2, $prep['batch_ids']);
        $b1Id = $prep['batch_ids'][0];
        $b2Id = $prep['batch_ids'][1];

        // Batch 1 succeeds
        (new EmbedDocumentBatchJob($b1Id))->handle(
            app(EmbeddingService::class),
            app(GlobalEmbeddingRateLimiter::class),
            app(IndexingService::class),
        );
        // Simulate new window + batch 2 hits max_attempts failure
        AIEmbeddingRateLimit::query()->update(['window_consumed' => 0, 'window_started_at' => now()->subMinutes(2)]);
        $b2 = CompanyDocumentEmbeddingBatch::findOrFail($b2Id);
        $b2->forceFill(['attempts' => 3, 'max_attempts' => 4])->save();

        (new EmbedDocumentBatchJob($b2Id))->handle(
            app(EmbeddingService::class),
            app(GlobalEmbeddingRateLimiter::class),
            app(IndexingService::class),
        );

        $b1 = CompanyDocumentEmbeddingBatch::findOrFail($b1Id);
        $b2->refresh();
        $doc->refresh();
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_COMPLETED, $b1->status);
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_FAILED, $b2->status);
        // CRITICAL: v1 MUST remain live while v2 batch 2 failed!
        $this->assertSame($v1->id, $doc->active_indexed_revision_id);

        // Retry ONLY failed batches via BulkIndexingManagerService
        $retryRes = app(BulkIndexingManagerService::class)->retryFailedBatches($user);
        $this->assertSame(1, $retryRes['retried_batches']);
        $this->assertSame(CompanyDocumentEmbeddingBatch::STATUS_COMPLETED, $b1->fresh()->status);

        AIEmbeddingRateLimit::query()->update(['cooldown_until' => null, 'window_consumed' => 0]);
        (new EmbedDocumentBatchJob($b2Id))->handle(
            app(EmbeddingService::class),
            app(GlobalEmbeddingRateLimiter::class),
            app(IndexingService::class),
        );

        $doc->refresh();
        $this->assertSame($v2->id, $doc->active_indexed_revision_id);
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $v2->fresh()->indexing_status);
    }

    /**
     * Case 10: 100-document bulk indexing simulation + content-hash reuse (0 batches created when unchanged).
     */
    public function test_100_document_bulk_session_api_and_content_hash_reuse(): void
    {
        Queue::fake();
        $user = $this->createUser();
        Sanctum::actingAs($user);

        // Seed 100 AI-enabled documents needing indexing
        $docType = \App\Models\CompanyDocumentType::firstOrCreate(['name' => 'General']);
        $docIds = [];
        for ($i = 1; $i <= 100; $i++) {
            $doc = CompanyDocument::create([
                'title' => "Policy Document #{$i}",
                'body' => "Policy body {$i}",
                'company_document_type_id' => $docType->id,
                'department_id' => $user->department_id,
                'owner_id' => $user->id,
                'source_type' => CompanyDocument::SOURCE_FILE,
                'status' => CompanyDocument::STATUS_APPROVED,
                'visibility' => CompanyDocument::VISIBILITY_COMPANY,
                'ai_enabled' => true,
            ]);
            $rev = CompanyDocumentRevision::create([
                'company_document_id' => $doc->id,
                'company_document_type_id' => $docType->id,
                'version' => 1,
                'status' => CompanyDocument::STATUS_APPROVED,
                'is_current' => true,
                'title' => $doc->title,
                'body' => '',
                'page_count' => 10,
                'file_size_bytes' => 250000,
                'indexing_status' => CompanyDocumentRevision::INDEXING_PENDING,
                'department_id' => $user->department_id,
                'edited_by' => $user->id,
            ]);
            CompanyDocument::withoutSyncingToSearch(function () use ($doc, $rev): void {
                $doc->forceFill(['current_revision_id' => $rev->id])->save();
            });
            $docIds[] = $doc->uuid;
        }

        // 1. Estimate workload
        $estRes = $this->postJson('/api/v1/di/indexing/estimate', ['document_uuids' => $docIds]);
        $estRes->assertOk()
            ->assertJsonPath('data.total_documents', 100)
            ->assertJsonPath('data.target_rpm', 90);
        $this->assertGreaterThan(1000, $estRes->json('data.estimated_chunks'));

        // 2. Start bulk indexing session
        $startRes = $this->postJson('/api/v1/di/indexing/sessions', ['document_uuids' => $docIds]);
        $startRes->assertCreated()
            ->assertJsonPath('data.total_documents', 100)
            ->assertJsonPath('data.status', 'running');

        // 3. Dashboard + Pause + Resume APIs
        $this->getJson('/api/v1/di/indexing/dashboard')
            ->assertOk()
            ->assertJsonPath('data.summary.total_documents', 100)
            ->assertJsonPath('data.rate_limiter.target_rpm', 90);

        $this->postJson('/api/v1/di/indexing/pause')
            ->assertOk()
            ->assertJsonPath('data.is_paused', true);

        $this->postJson('/api/v1/di/indexing/resume')
            ->assertOk()
            ->assertJsonPath('data.is_paused', false);

        // 4. Content-hash reuse in prepareRevisionBatches(): 0 new embedding batches created for identical v2!
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'embedding' => ['values' => [0.4, 0.5, 0.6, 0.7]],
            ], 200),
        ]);

        $sameText = '# Reuse Policy\nThis paragraph stays identical across versions.';
        $reuseDoc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Hash Reuse Test',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('reuse_v1.txt', $sameText), false);

        app(IndexingService::class)->indexRevision($reuseDoc->currentRevision->fresh('document'));

        $reuseV2 = app(DocumentVersionService::class)->uploadNewVersion(
            document: $reuseDoc,
            file: UploadedFile::fake()->createWithContent('reuse_v2.txt', $sameText),
            actor: $user,
            status: CompanyDocument::STATUS_APPROVED,
            dispatchIndexing: false,
        );

        $prepReuse = app(IndexingService::class)->prepareRevisionBatches($reuseV2->fresh('document'));
        $this->assertTrue($prepReuse['completed']);
        $this->assertSame([], $prepReuse['batch_ids']);
        $this->assertGreaterThan(0, $prepReuse['reused_chunks']);
        $this->assertSame($reuseV2->id, $reuseDoc->fresh()->active_indexed_revision_id);
    }
}
