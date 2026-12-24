<?php

namespace Tests\Feature\DocumentIntelligence;

use App\AI\Services\AISettingsService;
use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\Learning\FeedbackRetrievalMemoryService;
use App\DocumentIntelligence\Learning\RagFeedbackService;
use App\DocumentIntelligence\Learning\RagLearningService;
use App\DocumentIntelligence\RAG\QueryUnderstandingService;
use App\Models\AI\AIRagDiagnostic;
use App\Models\AI\AIRagFeedback;
use App\Models\AI\AIRagLearningExample;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\Position;
use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class RagFeedbackLearningTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-learning-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
        config()->set('document_intelligence.embeddings.provider', 'openai');
        config()->set('document_intelligence.rag.llm_rerank_enabled', false);
        config()->set('document_intelligence.learning.retrieval_enabled', true);
        config()->set('document_intelligence.learning.semantic_match_enabled', false);

        app(AISettingsService::class)->flushCache();
    }

    private function createUser(Department $dept, bool $admin = false): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $dept->id,
            'suspended' => false,
        ]);

        Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);
        $user->givePermissionTo('ai.access');

        if ($admin) {
            $role = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
            $user->assignRole($role);
        }

        return $user;
    }

    private function createIndexedDoc(
        User $owner,
        Department $dept,
        string $title,
        string $content,
        int $pageNumber,
        string $visibility,
        array $vector,
        ?string $aiSubject = null
    ): array {
        $type = CompanyDocumentType::firstOrCreate(['name' => 'Policy']);

        return CompanyDocument::withoutSyncingToSearch(function () use ($owner, $dept, $type, $title, $content, $pageNumber, $visibility, $vector, $aiSubject): array {
            $doc = CompanyDocument::create([
                'uuid' => (string) Str::uuid(),
                'title' => $title,
                'body' => '',
                'company_document_type_id' => $type->id,
                'department_id' => $dept->id,
                'owner_id' => $owner->id,
                'created_by' => $owner->id,
                'status' => CompanyDocument::STATUS_APPROVED,
                'visibility' => $visibility,
                'general_access' => $visibility === CompanyDocument::VISIBILITY_COMPANY ? 'anyone_in_company' : 'restricted',
                'general_access_role' => 'viewer',
                'ai_enabled' => true,
                'ai_subject' => $aiSubject,
            ]);

            $rev = $doc->revisions()->create([
                'uuid' => (string) Str::uuid(),
                'version' => 1,
                'status' => CompanyDocument::STATUS_APPROVED,
                'is_current' => true,
                'title' => $title,
                'company_document_type_id' => $type->id,
                'department_id' => $dept->id,
                'body' => '',
                'page_count' => $pageNumber,
                'indexing_status' => 'completed',
                'indexed_at' => now(),
                'activated_at' => now(),
                'edited_by' => $owner->id,
                'approved_by' => $owner->id,
                'approved_at' => now(),
            ]);

            $doc->forceFill([
                'current_revision_id' => $rev->id,
                'active_indexed_revision_id' => $rev->id,
            ])->save();

            $chunk = CompanyDocumentChunk::create([
                'company_document_id' => $doc->id,
                'company_document_revision_id' => $rev->id,
                'chunk_index' => 0,
                'page_number' => $pageNumber,
                'section_title' => $title,
                'content' => $content,
                'token_estimate' => 80,
                'content_hash' => hash('sha256', $content),
                'metadata' => ['page_start' => $pageNumber, 'page_end' => $pageNumber],
            ]);

            CompanyDocumentEmbedding::create([
                'chunk_id' => $chunk->id,
                'company_document_id' => $doc->id,
                'company_document_revision_id' => $rev->id,
                'provider' => 'openai',
                'model' => 'text-embedding-3-small',
                'dimensions' => count($vector),
                'vector' => $vector,
            ]);

            return ['doc' => $doc, 'rev' => $rev, 'chunk' => $chunk];
        });
    }

    private function makeDiagnostic(User $user, string $query, array $docUuids = []): AIRagDiagnostic
    {
        return AIRagDiagnostic::create([
            'request_id' => (string) Str::uuid(),
            'user_id' => $user->id,
            'entry_point' => 'document_assistant',
            'query_hash' => hash('sha256', $query),
            'query_preview' => $query,
            'detected_language' => 'my',
            'response_language' => 'my',
            'intent' => 'policy',
            'main_entity' => 'general_topic',
            'requested_action' => 'lookup_information',
            'retrieved_document_ids' => $docUuids,
            'evidence_status' => 'insufficient',
            'judge_status' => 'skipped',
            'duration_ms' => 120,
            'created_at' => now(),
        ]);
    }

    public function test_pending_feedback_never_modifies_live_retrieval_and_enforces_ownership_and_permissions(): void
    {
        $hr = Department::firstOrCreate(['name' => 'HR']);
        $sales = Department::firstOrCreate(['name' => 'Sales']);
        $employee = $this->createUser($sales);
        $hrOwner = $this->createUser($hr);

        $restricted = $this->createIndexedDoc($hrOwner, $hr, 'Restricted HR', 'Secret HR rules', 1, CompanyDocument::VISIBILITY_DEPARTMENT, [1, 0, 0, 0]);
        $diag = $this->makeDiagnostic($employee, 'နေ့လည်စာစားချိန် ဘယ်လောက်လဲ?');

        $feedbackSvc = app(RagFeedbackService::class);
        $fb = $feedbackSvc->submit($employee, [
            'diagnostic_id' => $diag->id,
            'rating' => AIRagFeedback::RATING_NOT_HELPFUL,
            'reason' => AIRagFeedback::REASON_WRONG_DOCUMENT,
            'correction_text' => 'FAKE_INVENTED_POLICY_TEXT_99_HOURS',
        ]);

        $this->assertSame(AIRagFeedback::REVIEW_PENDING, $fb->review_status);
        $this->assertSame(0, AIRagLearningExample::count());

        // Unauthorized doc suggestion must throw AuthorizationException
        $unauthorizedDocRejected = false;
        try {
            $feedbackSvc->submit($employee, [
                'diagnostic_id' => $diag->id,
                'rating' => AIRagFeedback::RATING_NOT_HELPFUL,
                'corrected_document_uuid' => $restricted['doc']->uuid,
            ]);
        } catch (AuthorizationException) {
            $unauthorizedDocRejected = true;
        }
        $this->assertTrue($unauthorizedDocRejected, 'Should have thrown AuthorizationException for restricted doc.');

        // Another user cannot submit feedback on someone else's diagnostic
        $other = $this->createUser($sales);
        $this->expectException(AuthorizationException::class);
        $feedbackSvc->submit($other, [
            'diagnostic_id' => $diag->id,
            'rating' => AIRagFeedback::RATING_HELPFUL,
        ]);
    }

    public function test_admin_can_approve_publish_and_non_admin_is_blocked_from_learning_center(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $employee = $this->createUser($dept, false);
        $admin = $this->createUser($dept, true);

        // Non-admin receives 403 on Learning Center web & API routes
        $this->actingAs($employee)->get('/ai/learning-center')->assertForbidden();
        $this->actingAs($employee)->getJson('/api/v1/ai/admin/learning/summary')->assertForbidden();

        $docData = $this->createIndexedDoc(
            $admin,
            $dept,
            'Employee Handbook 2023',
            'နေ့လည်စာ ထမင်းစားချိန် ၃၀ မိနစ် အလှည့်ကျ ရယူရပါသည်။',
            22,
            CompanyDocument::VISIBILITY_COMPANY,
            [0.8, 0.6, 0.0, 0.0],
            'hr_policy'
        );

        $diag = $this->makeDiagnostic($employee, 'နေ့လည်စာ ထမင်းစားချိန် ဘယ်လောက်လဲ?', [$docData['doc']->uuid]);
        $fb = app(RagFeedbackService::class)->submit($employee, [
            'diagnostic_id' => $diag->id,
            'rating' => AIRagFeedback::RATING_NOT_HELPFUL,
            'reason' => AIRagFeedback::REASON_MISSING_INFORMATION,
            'correction_text' => 'NEVER_INJECT_USER_CORRECTION_AS_POLICY',
        ]);

        // Admin approves and publishes via API
        $resp = $this->actingAs($admin)->postJson("/api/v1/ai/admin/learning/feedback/{$fb->id}/approve", [
            'expected_action' => 'answer',
            'company_document_revision_id' => $docData['rev']->id,
            'relevant_chunk_ids' => [$docData['chunk']->id],
            'publish' => true,
            'notes' => 'Verified Page 22',
        ]);

        $resp->assertOk()->assertJsonPath('data.is_published', true)->assertJsonPath('data.freshness_valid', true);
        $this->assertSame(AIRagFeedback::REVIEW_APPROVED, $fb->fresh()->review_status);

        // Verify exact SHA-256 content_hash was pinned
        $example = AIRagLearningExample::firstOrFail();
        $this->assertSame($docData['chunk']->content_hash, $example->relevant_chunk_hashes[(string) $docData['chunk']->id]);
        $this->assertNull($example->question_embedding); // optional embedding stayed NULL!
    }

    public function test_revision_staleness_chunk_hash_mismatch_and_permission_isolation_block_reuse(): void
    {
        $hr = Department::firstOrCreate(['name' => 'HR']);
        $sales = Department::firstOrCreate(['name' => 'Sales']);
        $admin = $this->createUser($hr, true);
        $salesUser = $this->createUser($sales, false);

        $docData = $this->createIndexedDoc(
            $admin,
            $hr,
            'Confidential HR Leave Policy',
            'Executive leave allowance is 30 days.',
            5,
            CompanyDocument::VISIBILITY_DEPARTMENT,
            [0.9, 0.43, 0.0, 0.0],
            'hr_policy'
        );

        $diag = $this->makeDiagnostic($admin, 'executive leave allowance', [$docData['doc']->uuid]);
        $fb = app(RagFeedbackService::class)->submit($admin, [
            'diagnostic_id' => $diag->id,
            'rating' => AIRagFeedback::RATING_HELPFUL,
        ]);

        $example = app(RagLearningService::class)->approveFeedback($admin, $fb, [
            'expected_action' => 'answer',
            'company_document_revision_id' => $docData['rev']->id,
            'relevant_chunk_ids' => [$docData['chunk']->id],
            'publish' => true,
        ]);

        $memory = app(FeedbackRetrievalMemoryService::class);
        $analysis = app(QueryUnderstandingService::class)->analyze('executive leave allowance');

        // 1. Authorized admin with live revision + matching hash gets the boost
        $adminHints = $memory->resolveForQuery($analysis, [$docData['rev']->id]);
        $this->assertArrayHasKey($docData['chunk']->id, $adminHints['boosted_chunk_ids']);

        // 2. Permission isolation: unauthorized user gets ZERO boosted chunks
        $salesHints = $memory->resolveForQuery($analysis, []);
        $this->assertSame([], $salesHints['boosted_chunk_ids']);

        // 3. Chunk hash tamper/change blocks reuse
        $docData['chunk']->forceFill(['content_hash' => hash('sha256', 'tampered text')])->save();
        $tamperedHints = $memory->resolveForQuery($analysis, [$docData['rev']->id]);
        $this->assertSame([], $tamperedHints['boosted_chunk_ids']);
        $this->assertFalse(app(RagLearningService::class)->validateExampleFreshness($example->fresh())['valid']);

        // Restore hash, then create a real version 2 revision and activate it -> revision staleness blocks reuse & re-publishing!
        $docData['chunk']->forceFill(['content_hash' => hash('sha256', 'Executive leave allowance is 30 days.')])->save();
        $rev2 = $docData['doc']->revisions()->create([
            'uuid' => (string) Str::uuid(),
            'version' => 2,
            'status' => CompanyDocument::STATUS_APPROVED,
            'is_current' => true,
            'title' => $docData['doc']->title,
            'company_document_type_id' => $docData['doc']->company_document_type_id,
            'department_id' => $hr->id,
            'body' => '',
            'page_count' => 5,
            'indexing_status' => 'completed',
            'indexed_at' => now(),
            'activated_at' => now(),
            'edited_by' => $admin->id,
            'approved_by' => $admin->id,
            'approved_at' => now(),
        ]);
        CompanyDocument::withoutSyncingToSearch(function () use ($docData, $rev2): void {
            $docData['doc']->forceFill(['active_indexed_revision_id' => $rev2->id])->save();
        });
        $staleHints = $memory->resolveForQuery($analysis, [$docData['rev']->id]);
        $this->assertSame([], $staleHints['boosted_chunk_ids']);
        $this->assertSame('revision_superseded', app(RagLearningService::class)->validateExampleFreshness($example->fresh())['reason']);

        $this->expectException(\InvalidArgumentException::class);
        app(RagLearningService::class)->setPublished($admin, $example->fresh(), true);
    }

    public function test_non_blocking_abstain_example_never_blocks_newly_approved_org_email_policy(): void
    {
        $it = Department::firstOrCreate(['name' => 'IT']);
        $admin = $this->createUser($it, true);
        $user = $this->createUser($it, false);

        // Old CCTV doc previously returned as a false positive
        $cctv = $this->createIndexedDoc(
            $admin,
            $it,
            'CCTV Access Request',
            'CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း it@shwetatar.org သို့ ပေးပို့ရမည်။',
            1,
            CompanyDocument::VISIBILITY_COMPANY,
            [0.9, 0.43, 0.0, 0.0],
            'cctv_access'
        );

        // Admin publishes an abstain example scoped ONLY to CCTV rev #1
        $diag = $this->makeDiagnostic($user, 'org email request ဘယ်လိုလုပ်ရမလဲ?', [$cctv['doc']->uuid]);
        $fb = app(RagFeedbackService::class)->submit($user, [
            'diagnostic_id' => $diag->id,
            'rating' => AIRagFeedback::RATING_NOT_HELPFUL,
            'reason' => AIRagFeedback::REASON_WRONG_DOCUMENT,
            'correction_text' => 'USER_NOTE_SHOULD_NEVER_APPEAR_IN_PROMPT',
        ]);

        app(RagLearningService::class)->approveFeedback($admin, $fb, [
            'expected_action' => 'abstain',
            'publish' => true,
        ]);

        // Later, a brand-new authoritative Corporate Email Account Policy is approved & indexed
        $newPolicy = $this->createIndexedDoc(
            $admin,
            $it,
            'Corporate Email Account Policy',
            'Corporate email account request procedure: To create a new organizational email account, submit an approved employee onboarding form to IT Department.',
            1,
            CompanyDocument::VISIBILITY_COMPANY,
            [1.0, 0.0, 0.0, 0.0],
            'organizational_email_account'
        );

        $capturedPrompt = '';
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => function (HttpClientRequest $req) use (&$capturedPrompt) {
                $capturedPrompt = json_encode($req->data()['input'] ?? [], JSON_UNESCAPED_UNICODE) ?: '';

                return Http::response([
                    'id' => 'resp_new_email_policy',
                    'model' => 'gpt-4o-mini',
                    'output' => [[
                        'type' => 'message',
                        'content' => [[
                            'type' => 'output_text',
                            'text' => 'Organization Email Account အသစ် လျှောက်ထားရန် Approved Employee Onboarding Form ကို IT Department သို့ တင်ပြရပါမည်။ [SOURCE 1]',
                        ]],
                    ]],
                    'usage' => ['input_tokens' => 300, 'output_tokens' => 60],
                    'status' => 'completed',
                ], 200);
            },
        ]);

        $res = app(DocumentAssistant::class)->ask($user, 'org email request ဘယ်လိုလုပ်ရမလဲ?');

        $this->assertFalse($res['insufficient_evidence']);
        $this->assertCount(1, $res['citations']);
        $this->assertSame($newPolicy['doc']->uuid, $res['citations'][0]['document_uuid']);
        // User correction_text NEVER entered the LLM prompt
        $this->assertStringNotContainsString('USER_NOTE_SHOULD_NEVER_APPEAR_IN_PROMPT', $capturedPrompt);
    }

    public function test_published_example_recalls_pinned_chunk_through_full_pipeline_with_zero_baseline_regression(): void
    {
        $hr = Department::firstOrCreate(['name' => 'HR']);
        $admin = $this->createUser($hr, true);
        $employee = $this->createUser($hr, false);

        config()->set('document_intelligence.rag.llm_rerank_enabled', true);
        config()->set('document_intelligence.rag.judge_retry_sleep_ms', 0);

        $corruptedLunch = $this->createIndexedDoc(
            $admin,
            $hr,
            'Employee Handbook 2023',
            '၄.၂ ဆ ုင ဝန ထမ ်းမျြော်းသည နံန (၁၀:၃၀)နှာရီမ ကန လည (၂:၃ဝ)နှာရီ အလ ည ျရ ူရန (၃၀)မ္ိနစ',
            22,
            CompanyDocument::VISIBILITY_COMPANY,
            [0.72, 0.6939, 0.0, 0.0],
            'hr_policy'
        );

        $diag = $this->makeDiagnostic($employee, 'နေ့လည်စာ ထမင်းစားချိန် ဘယ်လောက်လဲ?', [$corruptedLunch['doc']->uuid]);
        $fb = app(RagFeedbackService::class)->submit($employee, [
            'diagnostic_id' => $diag->id,
            'rating' => AIRagFeedback::RATING_NOT_HELPFUL,
            'reason' => AIRagFeedback::REASON_MISSING_INFORMATION,
        ]);

        app(RagLearningService::class)->approveFeedback($admin, $fb, [
            'expected_action' => 'answer',
            'company_document_revision_id' => $corruptedLunch['rev']->id,
            'relevant_chunk_ids' => [$corruptedLunch['chunk']->id],
            'publish' => true,
        ]);

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => function (HttpClientRequest $req) {
                $body = $req->data();
                if (($body['text']['format']['type'] ?? null) === 'json_schema') {
                    return Http::response([
                        'id' => 'resp_learn_judge',
                        'model' => 'gpt-4o-mini',
                        'output' => [[
                            'type' => 'message',
                            'content' => [[
                                'type' => 'output_text',
                                'text' => json_encode([
                                    'evidence_status' => 'sufficient',
                                    'missing_information' => null,
                                    'reasoning' => 'Pinned Page 22 directly answers lunch break duration.',
                                    'candidates' => [[
                                        'source_index' => 1,
                                        'relevance_score' => 0.96,
                                        'directly_addresses_subject' => true,
                                        'directly_addresses_action' => true,
                                        'reject_reason' => null,
                                    ]],
                                ]),
                            ]],
                        ]],
                        'usage' => ['input_tokens' => 310, 'output_tokens' => 65],
                        'status' => 'completed',
                    ], 200);
                }

                return Http::response([
                    'id' => 'resp_learn_gen',
                    'model' => 'gpt-4o-mini',
                    'output' => [[
                        'type' => 'message',
                        'content' => [[
                            'type' => 'output_text',
                            'text' => 'နေ့လည်စာ ထမင်းစားချိန် ၃၀ မိနစ် အလှည့်ကျ ပေးထားပါသည်။ [SOURCE 1]',
                        ]],
                    ]],
                    'usage' => ['input_tokens' => 350, 'output_tokens' => 55],
                    'status' => 'completed',
                ], 200);
            },
        ]);

        // Slightly rephrased Burmese question matches learned example via normalized token overlap
        $answer = app(DocumentAssistant::class)->ask($employee, 'နေ့လည်စာ ထမင်းစားချိန် ပေးထားတာ ဘယ်လောက်လဲ?');
        $this->assertFalse($answer['insufficient_evidence']);
        $this->assertCount(1, $answer['citations']);
        $this->assertSame(22, $answer['citations'][0]['page_number']);

        // Confirm zero regression against baseline metrics with learning retrieval enabled
        $evaluator = app(\App\DocumentIntelligence\Learning\RagEvaluationService::class);
        $baselineCase = [[
            'id' => 'RAG-001-LEARN',
            'question' => 'နေ့လည်စာ ထမင်းစားချိန် ပေးထားတာ ဘယ်လောက်လဲ?',
            'user' => $employee,
            'expected_action' => 'answer',
            'expected_language' => 'my',
            'expected_document_uuid' => $corruptedLunch['doc']->uuid,
            'expected_page_number' => 22,
            'expected_chunk_ids' => [$corruptedLunch['chunk']->id],
        ]];

        config()->set('document_intelligence.learning.retrieval_enabled', false);
        $baseMetrics = $evaluator->evaluate($baselineCase);

        config()->set('document_intelligence.learning.retrieval_enabled', true);
        $learnedMetrics = $evaluator->evaluate($baselineCase);

        $gate = $evaluator->compareAgainstBaseline($baseMetrics, $learnedMetrics);
        $this->assertTrue($gate['passed'], json_encode($gate));
    }
}
