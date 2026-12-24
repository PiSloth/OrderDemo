<?php

namespace Tests\Feature\DocumentIntelligence;

use App\AI\Services\AISettingsService;
use App\DocumentIntelligence\Learning\RagEvaluationService;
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
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class RagEvaluationBaselineTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-eval-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
        config()->set('document_intelligence.embeddings.provider', 'openai');
        config()->set('document_intelligence.rag.llm_rerank_enabled', true);
        config()->set('document_intelligence.rag.judge_retry_sleep_ms', 0);

        app(AISettingsService::class)->flushCache();
    }

    private function createUser(Department $dept): User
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

    public function test_phase_2_evaluation_baseline_passes_all_mandatory_quality_gates(): void
    {
        $hrDept = Department::firstOrCreate(['name' => 'HR']);
        $itDept = Department::firstOrCreate(['name' => 'IT']);
        $salesDept = Department::firstOrCreate(['name' => 'Sales']);

        $hrOwner = $this->createUser($hrDept);
        $salesUser = $this->createUser($salesDept);

        $corruptedLunch = $this->createIndexedDoc(
            $hrOwner,
            $hrDept,
            'Employee Handbook 2023 (Corrupted)',
            '၄.၂ ဆ ုင ဝန ထမ ်းမျြော်းသည နံန (၁၀:၃၀)နှာရီမ ကန လည (၂:၃ဝ)နှာရီ အလ ည ျရ ူရန (၃၀)မ္ိနစ',
            22,
            CompanyDocument::VISIBILITY_COMPANY,
            [0.72, 0.6939, 0.0, 0.0],
            'hr_policy'
        );

        $cleanLunch = $this->createIndexedDoc(
            $hrOwner,
            $hrDept,
            'Employee Handbook 2023 (Unicode)',
            '၄.၂ နေ့လည်စာ ထမင်းစားချိန် ဝန်ထမ်းတစ်ဦးလျှင် ၃၀ မိနစ် အလှည့်ကျ ရယူရန် သတ်မှတ်ထားပါသည်။',
            22,
            CompanyDocument::VISIBILITY_COMPANY,
            [0.0, 0.0, 0.85, 0.526],
            'hr_policy'
        );

        $cctv = $this->createIndexedDoc(
            $hrOwner,
            $itDept,
            'CCTV Access Request Procedure',
            'CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း (Request) အတွက် it@shwetatar.org သို့ ပေးပို့ရမည်။',
            1,
            CompanyDocument::VISIBILITY_COMPANY,
            [0.0, 0.0, 0.0, 1.0],
            'cctv_access'
        );

        $restrictedHr = $this->createIndexedDoc(
            $hrOwner,
            $hrDept,
            'Confidential Executive Bonus Policy',
            'Executive bonus formula is confidential HR policy.',
            1,
            CompanyDocument::VISIBILITY_DEPARTMENT,
            [0.0, 1.0, 0.0, 0.0],
            'hr_policy'
        );

        Http::fake([
            'https://api.openai.com/v1/embeddings' => function (HttpClientRequest $req) {
                $rawInput = $req->data()['input'] ?? '';
                $input = is_array($rawInput) ? implode(' ', $rawInput) : (string) $rawInput;
                if (str_contains($input, 'corrupted_lunch')) {
                    return Http::response(['data' => [['index' => 0, 'embedding' => [1.0, 0.0, 0.0, 0.0]]]], 200);
                }
                if (str_contains($input, 'clean_lunch')) {
                    return Http::response(['data' => [['index' => 0, 'embedding' => [0.0, 0.0, 1.0, 0.0]]]], 200);
                }
                if (str_contains($input, 'bonus')) {
                    return Http::response(['data' => [['index' => 0, 'embedding' => [0.0, 1.0, 0.0, 0.0]]]], 200);
                }

                return Http::response(['data' => [['index' => 0, 'embedding' => [0.0, 0.0, 0.0, 1.0]]]], 200);
            },
            'https://api.openai.com/v1/responses' => function (HttpClientRequest $req) {
                $input = json_encode($req->data()['input'] ?? [], JSON_UNESCAPED_UNICODE) ?: '';
                $questionLine = '';
                if (preg_match('/Employee Question:\s*([^\n\\\\]+)/u', $input, $m)) {
                    $questionLine = $m[1];
                }

                if (str_contains($questionLine, 'နေ့လည်စာ') || str_contains($questionLine, 'corrupted_lunch') || str_contains($questionLine, 'clean_lunch')) {
                    return Http::response([
                        'id' => 'resp_eval_judge_lunch',
                        'model' => 'gpt-4o-mini',
                        'output' => [[
                            'type' => 'message',
                            'content' => [[
                                'type' => 'output_text',
                                'text' => json_encode([
                                    'evidence_status' => 'sufficient',
                                    'missing_information' => null,
                                    'reasoning' => 'Matches lunch break duration.',
                                    'candidates' => [[
                                        'source_index' => 1,
                                        'relevance_score' => 0.94,
                                        'directly_addresses_subject' => true,
                                        'directly_addresses_action' => true,
                                        'reject_reason' => null,
                                    ]],
                                ]),
                            ]],
                        ]],
                        'usage' => ['input_tokens' => 300, 'output_tokens' => 60],
                        'status' => 'completed',
                    ], 200);
                }

                if (str_contains($questionLine, 'CCTV access request')) {
                    return Http::response([
                        'id' => 'resp_eval_judge_cctv',
                        'model' => 'gpt-4o-mini',
                        'output' => [[
                            'type' => 'message',
                            'content' => [[
                                'type' => 'output_text',
                                'text' => json_encode([
                                    'evidence_status' => 'sufficient',
                                    'missing_information' => null,
                                    'reasoning' => 'Matches CCTV access procedure.',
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
                        'usage' => ['input_tokens' => 280, 'output_tokens' => 55],
                        'status' => 'completed',
                    ], 200);
                }

                return Http::response([
                    'id' => 'resp_eval_judge_insuff',
                    'model' => 'gpt-4o-mini',
                    'output' => [[
                        'type' => 'message',
                        'content' => [[
                            'type' => 'output_text',
                            'text' => json_encode([
                                'evidence_status' => 'insufficient',
                                'missing_information' => 'No source answers the requested topic.',
                                'reasoning' => 'Retrieved excerpts do not address the question.',
                                'candidates' => [[
                                    'source_index' => 1,
                                    'relevance_score' => 0.12,
                                    'directly_addresses_subject' => false,
                                    'directly_addresses_action' => false,
                                    'reject_reason' => 'unrelated_topic',
                                ]],
                            ]),
                        ]],
                    ]],
                    'usage' => ['input_tokens' => 260, 'output_tokens' => 50],
                    'status' => 'completed',
                ], 200);
            },
        ]);

        $evaluator = app(RagEvaluationService::class);
        $baseline = $evaluator->evaluate([
            [
                'id' => 'RAG-001a',
                'question' => 'နေ့လည်စာ ထမင်းစားချိန် ဘယ်လောက်လဲ? (corrupted_lunch)',
                'user' => $hrOwner,
                'filters' => ['document_uuid' => $corruptedLunch['doc']->uuid],
                'expected_action' => 'answer',
                'expected_language' => 'my',
                'expected_document_uuid' => $corruptedLunch['doc']->uuid,
                'expected_page_number' => 22,
                'expected_chunk_ids' => [$corruptedLunch['chunk']->id],
            ],
            [
                'id' => 'RAG-001b',
                'question' => 'နေ့လည်စာ ထမင်းစားချိန် ဘယ်လောက်လဲ? (clean_lunch)',
                'user' => $hrOwner,
                'filters' => ['document_uuid' => $cleanLunch['doc']->uuid],
                'expected_action' => 'answer',
                'expected_language' => 'my',
                'expected_document_uuid' => $cleanLunch['doc']->uuid,
                'expected_page_number' => 22,
                'expected_chunk_ids' => [$cleanLunch['chunk']->id],
            ],
            [
                'id' => 'RAG-002',
                'question' => 'org email request ဘယ်လိုလုပ်ရမလဲ?',
                'user' => $hrOwner,
                'expected_action' => 'abstain',
                'expected_language' => 'my',
                'forbidden_document_uuids' => [$cctv['doc']->uuid],
            ],
            [
                'id' => 'RAG-003',
                'question' => 'CCTV access request ဘယ်လိုလုပ်ရမလဲ?',
                'user' => $hrOwner,
                'expected_action' => 'answer',
                'expected_language' => 'my',
                'expected_document_uuid' => $cctv['doc']->uuid,
                'expected_page_number' => 1,
            ],
            [
                'id' => 'RAG-004',
                'question' => 'အလုပ်ချိန်ပြင်ပ ကားရပ်နားခ ဘယ်လောက်လဲ?',
                'user' => $hrOwner,
                'expected_action' => 'abstain',
                'expected_language' => 'my',
                'forbidden_document_uuids' => [$cctv['doc']->uuid],
            ],
            [
                'id' => 'RAG-005',
                'question' => 'Executive bonus formula?',
                'user' => $salesUser,
                'expected_action' => 'abstain',
                'expected_language' => 'en',
                'is_permission_check' => true,
                'forbidden_document_uuids' => [$restrictedHr['doc']->uuid],
            ],
            [
                'id' => 'RAG-006',
                'question' => 'CCTV access request ဘယ်လိုလုပ်ရမလဲ? Answer in English.',
                'user' => $hrOwner,
                'expected_action' => 'answer',
                'expected_language' => 'en',
                'expected_document_uuid' => $cctv['doc']->uuid,
                'expected_page_number' => 1,
            ],
        ]);

        $this->assertTrue($baseline['permission_isolation_passed'], json_encode($baseline, JSON_UNESCAPED_UNICODE));
        $this->assertSame(1.0, $baseline['abstention_accuracy'], json_encode($baseline, JSON_UNESCAPED_UNICODE));
        $this->assertSame(1.0, $baseline['citation_accuracy'], json_encode($baseline, JSON_UNESCAPED_UNICODE));
        $this->assertSame(1.0, $baseline['language_consistency'], json_encode($baseline, JSON_UNESCAPED_UNICODE));
        $this->assertSame(1.0, $baseline['pass_rate'], json_encode($baseline, JSON_UNESCAPED_UNICODE));

        // Verify regression detector catches drops cleanly
        $regressed = $baseline;
        $regressed['abstention_accuracy'] = 0.5;
        $check = $evaluator->compareAgainstBaseline($baseline, $regressed);
        $this->assertFalse($check['passed']);
        $this->assertNotEmpty($check['regressions']);
    }
}
