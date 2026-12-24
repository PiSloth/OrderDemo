<?php

namespace Tests\Feature\DocumentIntelligence;

use App\AI\Services\AISettingsService;
use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\RAG\RerankingService;
use App\Models\AI\AIRagDiagnostic;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class RagPhase1ReliabilityTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-phase1-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
        config()->set('document_intelligence.embeddings.provider', 'openai');
        config()->set('document_intelligence.rag.llm_rerank_enabled', true);
        config()->set('document_intelligence.rag.diagnostics_enabled', true);
        config()->set('document_intelligence.rag.judge_retry_sleep_ms', 0);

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

    private function createIndexedDocWithVector(
        User $owner,
        Department $dept,
        string $title,
        string $content,
        int $pageNumber,
        string $sectionTitle,
        array $vector,
        ?string $aiSubject = null
    ): CompanyDocument {
        $type = CompanyDocumentType::firstOrCreate(['name' => 'Policy']);

        $doc = CompanyDocument::withoutSyncingToSearch(function () use ($owner, $dept, $type, $title, $content, $pageNumber, $sectionTitle, $vector, $aiSubject): CompanyDocument {
            $doc = CompanyDocument::create([
                'uuid' => (string) Str::uuid(),
                'title' => $title,
                'body' => '',
                'company_document_type_id' => $type->id,
                'department_id' => $dept->id,
                'owner_id' => $owner->id,
                'created_by' => $owner->id,
                'status' => CompanyDocument::STATUS_APPROVED,
                'visibility' => CompanyDocument::VISIBILITY_COMPANY,
                'general_access' => 'anyone_in_company',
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
                'section_title' => $sectionTitle,
                'content' => $content,
                'token_estimate' => 80,
                'content_hash' => hash('sha256', $content),
                'metadata' => [
                    'document_title' => $title,
                    'page_start' => $pageNumber,
                    'page_end' => $pageNumber,
                    'section_path' => [$sectionTitle],
                ],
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

            return $doc;
        });

        return $doc;
    }

    public function test_rag_001_corrupted_burmese_lunch_break_survives_layer_a_and_answers_via_judge(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $user = $this->createUser($dept);

        // Actual corrupted broken-CMap text pattern from Employee Handbook 2023.pdf Page 22 (zero keyword match with clean query!)
        $corruptedText = '၄.၂ ဆ ုင ဝန ထမ ်းမျြော်းသည နံန (၁၀:၃၀)နှာရီမ ကန လည (၂:၃ဝ)နှာရီ ၊ ရံု်းဝန ထမ ်းမျြော်းသည ကန ခင ်း (၁၁း၃ဝ)နှာရီမ ကန လည (၁း၃ဝ)နှာရီအထ အြော်း ကန လည စြောစြော်းချ န အပဖစ သတ မ တ ကပ်းထြော်းဖပီ်း တစ ဦ်းလ င ြောချ န (၃၀)မ္ိနစ အလ ည ျရ ူရန သတ မ တ ထြော်းပါသည ။';

        // Semantic similarity ~0.70 with zero lexical overlap
        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'Employee Handbook 2023',
            $corruptedText,
            22,
            '4.2 Lunch Break',
            [0.70, 0.7141, 0.0, 0.0],
            'hr_policy'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => function (HttpClientRequest $req) {
                $body = $req->data();
                if (($body['text']['format']['type'] ?? null) === 'json_schema') {
                    return Http::response([
                        'id' => 'resp_judge_lunch',
                        'model' => 'gpt-4o-mini',
                        'output' => [[
                            'type' => 'message',
                            'content' => [[
                                'type' => 'output_text',
                                'text' => json_encode([
                                    'evidence_status' => 'sufficient',
                                    'missing_information' => null,
                                    'reasoning' => 'Source 1 directly states lunch break windows and 30-minute rotation.',
                                    'candidates' => [[
                                        'source_index' => 1,
                                        'relevance_score' => 0.95,
                                        'directly_addresses_subject' => true,
                                        'directly_addresses_action' => true,
                                        'reject_reason' => null,
                                    ]],
                                ]),
                            ]],
                        ]],
                        'usage' => ['input_tokens' => 420, 'output_tokens' => 95],
                        'status' => 'completed',
                    ], 200);
                }

                return Http::response([
                    'id' => 'resp_gen_lunch',
                    'model' => 'gpt-4o-mini',
                    'output' => [[
                        'type' => 'message',
                        'content' => [[
                            'type' => 'output_text',
                            'text' => 'နေ့လည်စာ ထမင်းစားချိန်ကို ဝန်ထမ်းတစ်ဦးလျှင် ၃၀ မိနစ် အလှည့်ကျ ရယူရန် သတ်မှတ်ထားပါသည်။ ဆိုင်ဝန်ထမ်းများ (၁၀:၃၀ - ၂:၃၀)၊ ရုံးဝန်ထမ်းများ (၁၁:၃၀ - ၁:၃၀) ဖြစ်ပါသည်။ [SOURCE 1]',
                        ]],
                    ]],
                    'usage' => ['input_tokens' => 500, 'output_tokens' => 110],
                    'status' => 'completed',
                ], 200);
            },
        ]);

        $result = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန်ကို အချိန်ဘယ်လောက်ပေးထားသလဲ?');

        $this->assertFalse($result['insufficient_evidence']);
        $this->assertSame('sufficient', $result['evidence_status']);
        $this->assertSame(RerankingService::JUDGE_STATUS_SUCCESS, $result['judge_status']);
        $this->assertNotNull($result['diagnostic_id']);
        $this->assertStringContainsString('၃၀ မိနစ်', $result['answer']);
        $this->assertCount(1, $result['citations']);
        $this->assertSame(22, $result['citations'][0]['page_number']);

        $diag = AIRagDiagnostic::findOrFail($result['diagnostic_id']);
        $this->assertSame(RerankingService::JUDGE_STATUS_SUCCESS, $diag->judge_status);
        $this->assertSame(420, $diag->judge_input_tokens);
        $this->assertSame(95, $diag->judge_output_tokens);
    }

    public function test_rag_001_clean_unicode_lunch_break_answers_with_page_22_citation(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $user = $this->createUser($dept);

        $cleanText = '၄.၂ နေ့လည်စာ ထမင်းစားချိန်အဖြစ် ဝန်ထမ်းတစ်ဦးလျှင် ၃၀ မိနစ် အလှည့်ကျ ရယူရန် သတ်မှတ်ထားပါသည်။ ဆိုင်ဝန်ထမ်းများ - နံနက် ၁၀:၃၀ မှ နေ့လည် ၂:၃၀ အတွင်း။ ရုံးဝန်ထမ်းများ - နေ့ခင်း ၁၁:၃၀ မှ နေ့လည် ၁:၃၀ အတွင်း။';

        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'Employee Handbook 2023',
            $cleanText,
            22,
            '4.2 နေ့လည်စာစားချိန်',
            [0.85, 0.526, 0.0, 0.0],
            'hr_policy'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => function (HttpClientRequest $req) {
                $body = $req->data();
                if (($body['text']['format']['type'] ?? null) === 'json_schema') {
                    return Http::response([
                        'id' => 'resp_judge_clean',
                        'model' => 'gpt-4o-mini',
                        'output' => [[
                            'type' => 'message',
                            'content' => [[
                                'type' => 'output_text',
                                'text' => json_encode([
                                    'evidence_status' => 'sufficient',
                                    'missing_information' => null,
                                    'reasoning' => 'Exact lunch break duration and schedules found.',
                                    'candidates' => [[
                                        'source_index' => 1,
                                        'relevance_score' => 0.98,
                                        'directly_addresses_subject' => true,
                                        'directly_addresses_action' => true,
                                        'reject_reason' => null,
                                    ]],
                                ]),
                            ]],
                        ]],
                        'usage' => ['input_tokens' => 380, 'output_tokens' => 88],
                        'status' => 'completed',
                    ], 200);
                }

                return Http::response([
                    'id' => 'resp_gen_clean',
                    'model' => 'gpt-4o-mini',
                    'output' => [[
                        'type' => 'message',
                        'content' => [[
                            'type' => 'output_text',
                            'text' => 'ဝန်ထမ်းတစ်ဦးလျှင် နေ့လည်စာစားချိန် ၃၀ မိနစ် အလှည့်ကျ ရရှိပါသည်။ [SOURCE 1]',
                        ]],
                    ]],
                    'usage' => ['input_tokens' => 450, 'output_tokens' => 70],
                    'status' => 'completed',
                ], 200);
            },
        ]);

        $result = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန်ကို အချိန်ဘယ်လောက်ပေးထားသလဲ?');

        $this->assertFalse($result['insufficient_evidence']);
        $this->assertSame('sufficient', $result['evidence_status']);
        $this->assertCount(1, $result['citations']);
        $this->assertSame(22, $result['citations'][0]['page_number']);
    }

    public function test_rag_002_and_003_and_cross_domain_wrong_subject_guard(): void
    {
        $dept = Department::firstOrCreate(['name' => 'IT']);
        $user = $this->createUser($dept);

        // Even with VERY high semantic similarity (0.95), CCTV must be rejected for org email request AND unrelated HR query
        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'CCTV Access Request Procedure',
            'ကုမ္ပဏီ၏ CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း (Request) ပြုလုပ်ရန် ဌာနခေါင်းဆောင်ကိုယ်တိုင် it@shwetatar.org သို့ ပေးပို့ရမည်။',
            1,
            'CCTV Access Request',
            [0.95, 0.312, 0.0, 0.0],
            'cctv_access'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_cctv_ok',
                'model' => 'gpt-4o-mini',
                'output' => [[
                    'type' => 'message',
                    'content' => [[
                        'type' => 'output_text',
                        'text' => 'CCTV ကြည့်ရှုခွင့် လျှောက်ထားရန် ဌာနခေါင်းဆောင်ကိုယ်တိုင် it@shwetatar.org သို့ ပေးပို့ရပါမည်။ [SOURCE 1]',
                    ]],
                ]],
                'usage' => ['input_tokens' => 300, 'output_tokens' => 60],
                'status' => 'completed',
            ], 200),
        ]);

        // RAG-002: org email request -> hard reject, abstain in Burmese, 0 citations
        $orgEmail = app(DocumentAssistant::class)->ask($user, 'org email request ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertTrue($orgEmail['insufficient_evidence']);
        $this->assertSame([], $orgEmail['citations']);
        $this->assertStringNotContainsString('CCTV', $orgEmail['answer']);

        // High semantic + wrong subject generic query -> cross_domain_subject_mismatch, abstain
        $wrongSubject = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန် ဘယ်လောက်ပေးထားသလဲ?');
        $this->assertTrue($wrongSubject['insufficient_evidence']);
        $this->assertSame([], $wrongSubject['citations']);

        // RAG-003: CCTV access request with judge disabled -> deterministic safe fallback still answers!
        config()->set('document_intelligence.rag.llm_rerank_enabled', false);
        $cctv = app(DocumentAssistant::class)->ask($user, 'CCTV access request ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertFalse($cctv['insufficient_evidence']);
        $this->assertStringContainsString('CCTV', $cctv['answer']);
        $this->assertCount(1, $cctv['citations']);
    }

    public function test_judge_truncation_retries_with_simplified_schema_and_recovers(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $user = $this->createUser($dept);

        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'Employee Handbook 2023',
            '၄.၂ ကန လည စြောစြော်းချ န (၃၀)မ္ိနစ အလ ည ျရ ူရန',
            22,
            '4.2',
            [0.72, 0.6939, 0.0, 0.0],
            'hr_policy'
        );

        $judgeAttempt = 0;
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => function (HttpClientRequest $req) use (&$judgeAttempt) {
                $body = $req->data();
                if (($body['text']['format']['type'] ?? null) === 'json_schema') {
                    $judgeAttempt++;
                    if ($judgeAttempt === 1) {
                        return Http::response([
                            'id' => 'resp_trunc_1',
                            'model' => 'gpt-4o-mini',
                            'output' => [[
                                'type' => 'message',
                                'content' => [['type' => 'output_text', 'text' => '{"evidence_status":"sufficient","reasoning":"trunc']],
                            ]],
                            'usage' => ['input_tokens' => 400, 'output_tokens' => 590],
                            'status' => 'incomplete',
                            'incomplete_details' => ['reason' => 'max_output_tokens'],
                        ], 200);
                    }

                    // Attempt 2 uses simplified schema without reasoning/missing_information
                    $this->assertSame('rag_rerank_simplified', $body['text']['format']['name'] ?? null);

                    return Http::response([
                        'id' => 'resp_simp_2',
                        'model' => 'gpt-4o-mini',
                        'output' => [[
                            'type' => 'message',
                            'content' => [[
                                'type' => 'output_text',
                                'text' => json_encode([
                                    'evidence_status' => 'sufficient',
                                    'candidates' => [[
                                        'source_index' => 1,
                                        'relevance_score' => 0.92,
                                        'directly_addresses_subject' => true,
                                        'directly_addresses_action' => true,
                                    ]],
                                ]),
                            ]],
                        ]],
                        'usage' => ['input_tokens' => 300, 'output_tokens' => 50],
                        'status' => 'completed',
                    ], 200);
                }

                return Http::response([
                    'id' => 'resp_gen_ok',
                    'model' => 'gpt-4o-mini',
                    'output' => [[
                        'type' => 'message',
                        'content' => [['type' => 'output_text', 'text' => 'နေ့လည်စာစားချိန် ၃၀ မိနစ် ပေးထားပါသည်။ [SOURCE 1]']],
                    ]],
                    'usage' => ['input_tokens' => 280, 'output_tokens' => 40],
                    'status' => 'completed',
                ], 200);
            },
        ]);

        $result = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန်ကို အချိန်ဘယ်လောက်ပေးထားသလဲ?');

        $this->assertSame(2, $judgeAttempt);
        $this->assertFalse($result['insufficient_evidence']);
        $this->assertSame(RerankingService::JUDGE_STATUS_SUCCESS, $result['judge_status']);

        $diag = AIRagDiagnostic::findOrFail($result['diagnostic_id']);
        $this->assertSame(700, $diag->judge_input_tokens); // 400 + 300 accumulated!
        $this->assertSame(640, $diag->judge_output_tokens); // 590 + 50 accumulated!
        $this->assertTrue((bool) ($diag->judge_diagnostics['used_simplified_schema'] ?? false));
    }

    public function test_judge_persistent_failure_preserves_tokens_status_and_abstains_safely_on_unverified_semantic_match(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $user = $this->createUser($dept);

        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'Employee Handbook 2023',
            '၄.၂ ကန လည စြောစြော်းချ န (၃၀)မ္ိနစ အလ ည ျရ ူရန',
            22,
            '4.2',
            [0.70, 0.7141, 0.0, 0.0],
            'hr_policy'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_bad_json',
                'model' => 'gpt-4o-mini',
                'output' => [[
                    'type' => 'message',
                    'content' => [['type' => 'output_text', 'text' => '{broken json']],
                ]],
                'usage' => ['input_tokens' => 250, 'output_tokens' => 45],
                'status' => 'completed',
            ], 200),
        ]);

        $result = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန်ကို အချိန်ဘယ်လောက်ပေးထားသလဲ?');

        $this->assertTrue($result['insufficient_evidence']);
        $this->assertSame(RerankingService::JUDGE_STATUS_INVALID_JSON, $result['judge_status']);
        $this->assertSame([], $result['citations']);

        $diag = AIRagDiagnostic::findOrFail($result['diagnostic_id']);
        $this->assertSame(RerankingService::JUDGE_STATUS_INVALID_JSON, $diag->judge_status);
        $this->assertSame(500, $diag->judge_input_tokens); // 250 * 2 preserved!
        $this->assertSame(90, $diag->judge_output_tokens); // 45 * 2 preserved!
    }

    public function test_judge_429_rate_limited_classifies_cleanly(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $user = $this->createUser($dept);

        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'Employee Handbook 2023',
            '၄.၂ ကန လည စြောစြော်းချ န (၃၀)မ္ိနစ အလ ည ျရ ူရန',
            22,
            '4.2',
            [0.70, 0.7141, 0.0, 0.0],
            'hr_policy'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response(['error' => ['message' => 'Rate limited']], 429),
        ]);

        $rateLimited = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန်ကို အချိန်ဘယ်လောက်ပေးထားသလဲ?');
        $this->assertTrue($rateLimited['insufficient_evidence']);
        $this->assertSame(RerankingService::JUDGE_STATUS_RATE_LIMITED, $rateLimited['judge_status']);
    }

    public function test_judge_500_provider_error_classifies_cleanly(): void
    {
        $dept = Department::firstOrCreate(['name' => 'HR']);
        $user = $this->createUser($dept);

        $this->createIndexedDocWithVector(
            $user,
            $dept,
            'Employee Handbook 2023',
            '၄.၂ ကန လည စြောစြော်းချ န (၃၀)မ္ိနစ အလ ည ျရ ူရန',
            22,
            '4.2',
            [0.70, 0.7141, 0.0, 0.0],
            'hr_policy'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response(['error' => ['message' => 'Server error']], 500),
        ]);

        $providerError = app(DocumentAssistant::class)->ask($user, 'နေ့လည်စာ ထမင်းစားချိန်ကို အချိန်ဘယ်လောက်ပေးထားသလဲ?');
        $this->assertTrue($providerError['insufficient_evidence']);
        $this->assertSame(RerankingService::JUDGE_STATUS_PROVIDER_ERROR, $providerError['judge_status']);
    }
}
