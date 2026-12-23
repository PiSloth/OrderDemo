<?php

namespace Tests\Feature\DocumentIntelligence;

use App\AI\Services\AISettingsService;
use App\AI\Services\ConversationService;
use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\RAG\DTOs\EvidenceAssessmentDTO;
use App\DocumentIntelligence\RAG\LanguagePolicyService;
use App\Models\AI\AIConversation;
use App\Models\AI\AIRagDiagnostic;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class RagIntelligenceAndRetrievalTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-rag-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
        config()->set('document_intelligence.embeddings.provider', 'openai');
        config()->set('document_intelligence.rag.llm_rerank_enabled', true);
        config()->set('document_intelligence.rag.diagnostics_enabled', true);

        app(AISettingsService::class)->flushCache();
    }

    private function createUser(?Department $dept = null): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $department = $dept ?? Department::firstOrCreate(['name' => 'IT']);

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
     * Seed the realistic company IT documents observed in production Scenarios 1 & 2:
     * - CCTV Access Request (contains it@shwetatar.org and "Request")
     * - Windows Email Setup Guide
     * - Outlook Email Setup Guide
     * - IT Ticket Creation Guide
     * Deliberately NO Organizational Email Account Creation procedure.
     *
     * @return array<string, CompanyDocument>
     */
    private function seedCompanyItCorpus(User $owner, Department $dept): array
    {
        $docService = app(DocumentService::class);

        $cctv = $docService->createFileDocument($owner, [
            'title' => 'CCTV Access Request Procedure',
            'department_id' => $dept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'cctv_access_request.txt',
            "# CCTV Access Request\n"
            . "ကုမ္ပဏီ၏ CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း (Request) ပြုလုပ်ရန်အတွက် အရေးကြီးသောကြောင့် ဌာနခေါင်းဆောင်ကိုယ်တိုင် it@shwetatar.org သို့ တိုက်ရိုက်ပေးပို့ ဆောင်ရွက်ရမည်ဖြစ်ပြီး အောက်ပါအချက်အလက်များကို ဖြည့်သွင်းဖော်ပြရန် လိုအပ်ပါသည်။\n"
            . "1. တောင်းခံရသည့်အကြောင်းအရင်း\n"
            . "2. Device အမျိုးအစား (ဖုန်း သို့ Laptop)\n"
            . "3. တာဝန်ခံသုံးစွဲမည့်သူ နာမည်\n"
            . "4. ED, Position, ဌာနအမည်, ခွင့်ပြုမည့် CCTV ဆိုင်ခွဲ အမည်များ"
        ), true);

        $windowsSetup = $docService->createFileDocument($owner, [
            'title' => 'Windows Email Setup Guide',
            'department_id' => $dept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'windows_email_setup.txt',
            "# Windows Email Setup\n"
            . "Open Windows Mail app, click Add Account, choose Advanced Setup (IMAP/SMTP), enter your existing corporate email address and password, then configure incoming IMAP port 993 and outgoing SMTP port 465."
        ), true);

        $outlookSetup = $docService->createFileDocument($owner, [
            'title' => 'Outlook & Thunderbird Email Configuration',
            'department_id' => $dept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'outlook_setup.txt',
            "# Outlook Setup\n"
            . "To configure Microsoft Outlook or Mozilla Thunderbird, add an existing mailbox via IMAP/SMTP with SSL/TLS enabled."
        ), true);

        $itTicket = $docService->createFileDocument($owner, [
            'title' => 'IT Ticket and Task Creation Guide',
            'department_id' => $dept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'it_ticket.txt',
            "# IT Ticket Creation\n"
            . "Submit IT issue tickets in the ERP Issue Tracker with issue category, priority, and department details."
        ), true);

        return compact('cctv', 'windowsSetup', 'outlookSetup', 'itTicket');
    }

    /**
     * RAG-001 (Original Scenario 1): Mail request without an existing procedure -> Abstain in Burmese, zero citations.
     */
    public function test_rag_001_mail_request_without_procedure_abstains_in_burmese_with_zero_citations(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.7, 0.5, 0.2, 0.1]]],
            ], 200),
        ]);

        $user = $this->createUser();
        $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'Mail request ဘယ်လိုလုပ်ရမလဲ?');

        $this->assertTrue($result['insufficient_evidence']);
        $this->assertSame(EvidenceAssessmentDTO::STATUS_INSUFFICIENT, $result['evidence_status']);
        $this->assertSame([], $result['citations']);
        $this->assertStringNotContainsString('CCTV', $result['answer']);
        $this->assertTrue(app(LanguagePolicyService::class)->isResponseLanguageCompliant($result['answer'], 'my'));

        // Main LLM generation endpoint must NOT have been called at all (saved tokens + zero hallucination)
        Http::assertNotSent(static fn (HttpClientRequest $req): bool => str_contains($req->url(), '/responses'));

        // Structured diagnostic telemetry recorded
        $diag = AIRagDiagnostic::query()->latest('id')->first();
        $this->assertNotNull($diag);
        $this->assertSame('document_assistant', $diag->entry_point);
        $this->assertSame('mixed', $diag->detected_language);
        $this->assertSame('my', $diag->response_language);
        $this->assertSame('organizational_email_account', $diag->main_entity);
        $this->assertSame(EvidenceAssessmentDTO::STATUS_INSUFFICIENT, $diag->evidence_status);
        $this->assertSame([], $diag->final_citations);
        $this->assertNotEmpty($diag->rejected_candidates);
    }

    /**
     * RAG-002 (Original Scenario 2 — Acceptance Criterion):
     * `org email request ဘယ်လိုလုပ်ရမလဲ?` MUST NEVER return the CCTV access procedure
     * merely because the CCTV doc contains `it@shwetatar.org` and `Request`.
     */
    public function test_rag_002_org_email_request_never_returns_cctv_procedure_and_abstains_in_burmese(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                // Deliberately identical embedding to simulate high false semantic similarity with CCTV doc
                'data' => [['embedding' => [0.9, 0.4, 0.2, 0.1]]],
            ], 200),
        ]);

        $user = $this->createUser();
        $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'org email request ဘယ်လိုလုပ်ရမလဲ?');

        $this->assertTrue($result['insufficient_evidence']);
        $this->assertSame(EvidenceAssessmentDTO::STATUS_INSUFFICIENT, $result['evidence_status']);
        $this->assertSame([], $result['citations']);
        $this->assertStringNotContainsString('CCTV', $result['answer']);
        $this->assertStringNotContainsString('it@shwetatar.org', $result['answer']);
        $this->assertTrue(app(LanguagePolicyService::class)->isResponseLanguageCompliant($result['answer'], 'my'));

        Http::assertNotSent(static fn (HttpClientRequest $req): bool => str_contains($req->url(), '/responses'));
    }

    /**
     * RAG-003: CCTV Access Request with an existing procedure -> retrieves CCTV doc, grounded Burmese answer + [SOURCE 1].
     */
    public function test_rag_003_cctv_access_request_retrieves_cctv_procedure_in_burmese(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.8, 0.2, 0.1, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::sequence()
                // 1. Structured LLM reranker & evidence judge call
                ->push([
                    'id' => 'resp_judge_cctv',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => json_encode([
                        'evidence_status' => 'sufficient',
                        'missing_information' => null,
                        'reasoning' => 'Source 1 directly provides the CCTV Access Request procedure.',
                        'candidates' => [
                            [
                                'source_index' => 1,
                                'relevance_score' => 0.96,
                                'directly_addresses_subject' => true,
                                'directly_addresses_action' => true,
                                'reject_reason' => null,
                            ],
                        ],
                    ]),
                    'usage' => ['input_tokens' => 280, 'output_tokens' => 65],
                ], 200)
                // 2. Grounded generation call
                ->push([
                    'id' => 'resp_gen_cctv',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => 'CCTV ကြည့်ရှုခွင့် လျှောက်ထားရန် ဌာနခေါင်းဆောင်ကိုယ်တိုင် it@shwetatar.org သို့ တိုက်ရိုက်ပေးပို့ရမည်ဖြစ်ပါသည် [SOURCE 1]။',
                    'usage' => ['input_tokens' => 350, 'output_tokens' => 45],
                ], 200),
        ]);

        $user = $this->createUser();
        $corpus = $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'CCTV Access Request ဘယ်လိုလုပ်ရမလဲ?');

        $this->assertFalse($result['insufficient_evidence']);
        $this->assertSame(EvidenceAssessmentDTO::STATUS_SUFFICIENT, $result['evidence_status']);
        $this->assertStringContainsString('CCTV', $result['answer']);
        $this->assertCount(1, $result['citations']);
        $this->assertSame($corpus['cctv']->uuid, $result['citations'][0]['document_uuid']);
        $this->assertTrue(app(LanguagePolicyService::class)->isResponseLanguageCompliant($result['answer'], 'my'));

        $diag = AIRagDiagnostic::query()->latest('id')->first();
        $this->assertSame(280, $diag->judge_input_tokens);
        $this->assertSame(350, $diag->generation_input_tokens);
    }

    /**
     * RAG-004: Asking how to send email to it@shwetatar.org -> abstains when no email sending guide exists,
     * and answers when sending instructions actually exist.
     */
    public function test_rag_004_email_sending_question_abstains_without_sending_guide_and_answers_when_documented(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.75, 0.35, 0.1, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::sequence()
                ->push([
                    'id' => 'resp_judge_send',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => json_encode([
                        'evidence_status' => 'sufficient',
                        'missing_information' => null,
                        'reasoning' => 'Source 1 provides email sending instructions to IT.',
                        'candidates' => [
                            [
                                'source_index' => 1,
                                'relevance_score' => 0.92,
                                'directly_addresses_subject' => true,
                                'directly_addresses_action' => true,
                                'reject_reason' => null,
                            ],
                        ],
                    ]),
                    'usage' => ['input_tokens' => 240, 'output_tokens' => 60],
                ], 200)
                ->push([
                    'id' => 'resp_gen_send',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => 'IT ဌာန (it@shwetatar.org) သို့ email ပေးပို့ရာတွင် Subject ၌ Department နှင့် Issue Title ထည့်သွင်းပြီး Manager ကို CC ထည့်ပို့ရမည် [SOURCE 1]။',
                    'usage' => ['input_tokens' => 310, 'output_tokens' => 42],
                ], 200),
        ]);

        $user = $this->createUser();
        $this->seedCompanyItCorpus($user, $user->department);

        // Without sending instructions document -> abstains in Burmese (CCTV doc alone is not a sending guide)
        $abstain = app(DocumentAssistant::class)->ask($user, 'it@shwetatar.org ကို email ဘယ်လိုပို့ရမလဲ?');
        $this->assertTrue($abstain['insufficient_evidence']);
        $this->assertSame([], $abstain['citations']);

        // Now add an official Email Sending Guide
        $sendingGuide = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'How to Send Email to IT Support',
            'department_id' => $user->department_id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'email_sending_guide.txt',
            "# Email Sending Instructions\n"
            . "How to send an email to it@shwetatar.org: Include your Department and Request Type in the subject line, attach relevant screenshots, and CC your department manager."
        ), true);

        $answered = app(DocumentAssistant::class)->ask($user, 'it@shwetatar.org ကို email ဘယ်လိုပို့ရမလဲ?');
        $this->assertFalse($answered['insufficient_evidence']);
        $this->assertCount(1, $answered['citations']);
        $this->assertSame($sendingGuide->uuid, $answered['citations'][0]['document_uuid']);
    }

    /**
     * RAG-005: English query without documented org email account creation policy -> Abstains in English.
     */
    public function test_rag_005_english_company_email_creation_query_abstains_in_english(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.8, 0.3, 0.2, 0.1]]],
            ], 200),
        ]);

        $user = $this->createUser();
        $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'How to create a company email account?');

        $this->assertTrue($result['insufficient_evidence']);
        $this->assertSame([], $result['citations']);
        $this->assertStringNotContainsString('CCTV', $result['answer']);
        $this->assertTrue(app(LanguagePolicyService::class)->isResponseLanguageCompliant($result['answer'], 'en'));
    }

    /**
     * RAG-006: Windows email setup -> retrieves Windows Email Setup Guide (NOT CCTV) with validated citation.
     */
    public function test_rag_006_windows_email_setup_retrieves_setup_guide(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.7, 0.3, 0.2, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::sequence()
                ->push([
                    'id' => 'resp_judge_win',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => json_encode([
                        'evidence_status' => 'sufficient',
                        'missing_information' => null,
                        'reasoning' => 'Source 1 provides Windows Email Setup instructions.',
                        'candidates' => [
                            [
                                'source_index' => 1,
                                'relevance_score' => 0.94,
                                'directly_addresses_subject' => true,
                                'directly_addresses_action' => true,
                                'reject_reason' => null,
                            ],
                        ],
                    ]),
                    'usage' => ['input_tokens' => 260, 'output_tokens' => 60],
                ], 200)
                ->push([
                    'id' => 'resp_gen_win',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => 'Windows Mail app ကိုဖွင့်ပြီး Add Account > Advanced Setup (IMAP/SMTP) မှတဆင့် IMAP port 993 နှင့် SMTP port 465 ထည့်သွင်းချိတ်ဆက်ရပါမည် [SOURCE 1]။',
                    'usage' => ['input_tokens' => 300, 'output_tokens' => 48],
                ], 200),
        ]);

        $user = $this->createUser();
        $corpus = $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'Windows email setup ဘယ်လိုလုပ်ရမလဲ?');

        $this->assertFalse($result['insufficient_evidence']);
        $this->assertCount(1, $result['citations']);
        $this->assertSame($corpus['windowsSetup']->uuid, $result['citations'][0]['document_uuid']);
    }

    /**
     * RAG-007: Comparison where CCTV is documented but Email request is NOT -> partially_sufficient.
     */
    public function test_rag_007_comparison_with_partial_documentation_returns_partially_sufficient(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.7, 0.3, 0.2, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::sequence()
                ->push([
                    'id' => 'resp_judge_cmp',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => json_encode([
                        'evidence_status' => 'partially_sufficient',
                        'missing_information' => 'Organizational email account request procedure is not documented.',
                        'reasoning' => 'CCTV procedure is documented in Source 1, but Email request procedure is missing.',
                        'candidates' => [
                            [
                                'source_index' => 1,
                                'relevance_score' => 0.85,
                                'directly_addresses_subject' => true,
                                'directly_addresses_action' => true,
                                'reject_reason' => null,
                            ],
                        ],
                    ]),
                    'usage' => ['input_tokens' => 270, 'output_tokens' => 70],
                ], 200)
                ->push([
                    'id' => 'resp_gen_cmp',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => "1. CCTV Access Request အတွက် ဌာနခေါင်းဆောင်ကိုယ်တိုင် it@shwetatar.org သို့ တိုက်ရိုက်ပေးပို့လျှောက်ထားရမည် [SOURCE 1]။\n\nသို့သော် Email request အတွက် သီးခြားလုပ်ထုံးလုပ်နည်းကို Company Knowledge Base တွင် မတွေ့ရှိရသေးသောကြောင့် အပြည့်အစုံ နှိုင်းယှဉ်ပေးနိုင်ခြင်း မရှိပါ။",
                    'usage' => ['input_tokens' => 330, 'output_tokens' => 65],
                ], 200),
        ]);

        $user = $this->createUser();
        $corpus = $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'Email request နဲ့ CCTV request ဘာကွာလဲ?');

        $this->assertFalse($result['insufficient_evidence']);
        $this->assertSame(EvidenceAssessmentDTO::STATUS_PARTIALLY_SUFFICIENT, $result['evidence_status']);
        $this->assertCount(1, $result['citations']);
        $this->assertSame($corpus['cctv']->uuid, $result['citations'][0]['document_uuid']);
    }

    /**
     * RAG-008: Explicit English language instruction overrides Burmese query & Burmese document.
     */
    public function test_rag_008_explicit_english_override_sends_english_language_policy_and_answers_in_english(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.8, 0.2, 0.1, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::sequence()
                ->push([
                    'id' => 'resp_judge_en',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => json_encode([
                        'evidence_status' => 'sufficient',
                        'missing_information' => null,
                        'reasoning' => 'Source 1 documents CCTV access requests.',
                        'candidates' => [
                            [
                                'source_index' => 1,
                                'relevance_score' => 0.95,
                                'directly_addresses_subject' => true,
                                'directly_addresses_action' => true,
                                'reject_reason' => null,
                            ],
                        ],
                    ]),
                    'usage' => ['input_tokens' => 250, 'output_tokens' => 55],
                ], 200)
                ->push([
                    'id' => 'resp_gen_en',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => 'To request CCTV access, the department head must directly email it@shwetatar.org with the reason, device type, responsible user, ED, position, department, and branch list [SOURCE 1].',
                    'usage' => ['input_tokens' => 340, 'output_tokens' => 38],
                ], 200),
        ]);

        $user = $this->createUser();
        $corpus = $this->seedCompanyItCorpus($user, $user->department);

        $result = app(DocumentAssistant::class)->ask($user, 'CCTV request ဘယ်လိုလုပ်ရမလဲ? Answer in English.');

        $this->assertFalse($result['insufficient_evidence']);
        $this->assertCount(1, $result['citations']);
        $this->assertSame($corpus['cctv']->uuid, $result['citations'][0]['document_uuid']);
        $this->assertTrue(app(LanguagePolicyService::class)->isResponseLanguageCompliant($result['answer'], 'en'));

        // Verify the generation request explicitly enforced English in its system prompt
        Http::assertSent(function (HttpClientRequest $req): bool {
            return str_contains($req->url(), '/responses')
                && str_contains((string) ($req['instructions'] ?? ''), 'REQUIRED RESPONSE LANGUAGE FOR THIS TURN: English');
        });
    }

    /**
     * Unauthorized document access must stay strictly blocked even when an exact policy exists.
     */
    public function test_unauthorized_department_user_cannot_retrieve_restricted_org_email_policy(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.9, 0.1, 0.0, 0.0]]],
            ], 200),
        ]);

        $itDept = Department::firstOrCreate(['name' => 'IT']);
        $salesDept = Department::firstOrCreate(['name' => 'Sales']);
        $itOwner = $this->createUser($itDept);
        $salesOutsider = $this->createUser($salesDept);

        app(DocumentService::class)->createFileDocument($itOwner, [
            'title' => 'Organization Email Account Request Policy',
            'department_id' => $itDept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent(
            'org_email_policy.txt',
            '# Organization Email Account Creation Policy\nTo create a new organizational email account, HR submits Form IT-02 with manager approval.'
        ), true);

        $result = app(DocumentAssistant::class)->ask($salesOutsider, 'org email request ဘယ်လိုလုပ်ရမလဲ?');

        $this->assertTrue($result['insufficient_evidence']);
        $this->assertSame([], $result['citations']);
        $this->assertStringNotContainsString('Form IT-02', $result['answer']);
        Http::assertNotSent(static fn (HttpClientRequest $req): bool => str_contains($req->url(), '/responses'));
    }

    /**
     * Workspace AI Chat (`ConversationService`) with `stt_drive_documents` enabled:
     * must NOT inject CCTV document for `org email request ဘယ်လိုလုပ်ရမလဲ?` and must attach zero sources.
     */
    public function test_workspace_chat_suppresses_irrelevant_cctv_chunk_for_org_email_request(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.9, 0.4, 0.2, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_ws_chat',
                'model' => 'gpt-4.1-mini',
                'status' => 'completed',
                'output_text' => 'လက်ရှိ Company Knowledge Base ထဲတွင် Organization Email Account လျှောက်ထားပုံ လုပ်ထုံးလုပ်နည်းကို မတွေ့ရှိရသေးပါ။ IT Department ထံတွင် အတည်ပြုမေးမြန်းပါ။',
                'usage' => ['input_tokens' => 180, 'output_tokens' => 35],
            ], 200),
        ]);

        $user = $this->createUser();
        $this->seedCompanyItCorpus($user, $user->department);

        app(AISettingsService::class)->update([
            'auto_model_routing_enabled' => false,
            'enabled_datasets' => ['stt_drive_documents'],
        ], $user);

        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        $outcome = app(ConversationService::class)->sendMessage(
            user: $user,
            conversation: $conversation,
            content: 'org email request ဘယ်လိုလုပ်ရမလဲ?'
        );

        $this->assertSame([], $outcome['assistant_message']->metadata['sources'] ?? []);
        $this->assertSame(
            EvidenceAssessmentDTO::STATUS_INSUFFICIENT,
            $outcome['assistant_message']->metadata['rag']['evidence_status'] ?? null
        );

        // Confirm the prompt sent to OpenAI did NOT contain the CCTV procedure text
        Http::assertSent(function (HttpClientRequest $req): bool {
            if (! str_contains($req->url(), '/responses')) {
                return false;
            }
            $instructions = (string) ($req['instructions'] ?? '');

            return str_contains($instructions, 'COMPANY KNOWLEDGE BASE STATUS: INSUFFICIENT EVIDENCE')
                && ! str_contains($instructions, 'CCTV ကြည့်ရှုခွင့်');
        });

        $this->assertDatabaseHas('ai_rag_diagnostics', [
            'entry_point' => 'workspace_chat',
            'evidence_status' => EvidenceAssessmentDTO::STATUS_INSUFFICIENT,
            'response_language' => 'my',
        ]);
    }
}
