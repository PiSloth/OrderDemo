<?php

namespace Tests\Unit\DocumentIntelligence;

use App\DocumentIntelligence\Assistant\CitationBuilder;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\RAG\DTOs\EvidenceAssessmentDTO;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\DocumentIntelligence\RAG\EvidenceAssessmentService;
use App\DocumentIntelligence\RAG\LanguagePolicyService;
use App\DocumentIntelligence\RAG\QueryUnderstandingService;
use App\DocumentIntelligence\RAG\RerankingService;
use App\DocumentIntelligence\RAG\ResponseValidatorService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use Mockery;
use Tests\TestCase;

class RagComponentsUnitTest extends TestCase
{
    public function test_language_policy_detects_burmese_english_mixed_and_explicit_overrides(): void
    {
        $policy = new LanguagePolicyService;

        $this->assertSame(QueryAnalysisDTO::LANG_MIXED, $policy->detectLanguage('Mail request ဘယ်လိုလုပ်ရမလဲ?'));
        $this->assertSame(QueryAnalysisDTO::LANG_MIXED, $policy->detectLanguage('org email request ဘယ်လိုလုပ်ရမလဲ?'));
        $this->assertSame(QueryAnalysisDTO::LANG_ENGLISH, $policy->detectLanguage('How to create a company email account?'));
        $this->assertSame(QueryAnalysisDTO::LANG_MYANMAR, $policy->detectLanguage('ခွင့်ရက် ဘယ်နှစ်ရက်ရလဲ?'));

        // Explicit language override detection
        $this->assertSame(
            QueryAnalysisDTO::LANG_ENGLISH,
            $policy->detectExplicitOverride('CCTV request ဘယ်လိုလုပ်ရမလဲ? Answer in English.')
        );
        $this->assertSame(
            QueryAnalysisDTO::LANG_MYANMAR,
            $policy->detectExplicitOverride('How do I request CCTV access? Answer in Burmese.')
        );
        $this->assertNull($policy->detectExplicitOverride('org email request ဘယ်လိုလုပ်ရမလဲ?'));

        // Response language resolution
        $this->assertSame('my', $policy->resolveResponseLanguage('mixed', null));
        $this->assertSame('en', $policy->resolveResponseLanguage('mixed', 'en'));
        $this->assertSame('en', $policy->resolveResponseLanguage('en', null));
        $this->assertSame('my', $policy->resolveResponseLanguage('en', 'my'));

        // Language compliance checker
        $this->assertTrue($policy->isResponseLanguageCompliant(
            'လက်ရှိ Company Knowledge Base ထဲတွင် မတွေ့ရှိရသေးပါ။',
            'my'
        ));
        $this->assertFalse($policy->isResponseLanguageCompliant(
            'Based on the provided sources, there is not enough information to answer this question.',
            'my'
        ));
        $this->assertTrue($policy->isResponseLanguageCompliant(
            'To request CCTV access, the department head must email it@shwetatar.org [SOURCE 1].',
            'en'
        ));
    }

    public function test_query_understanding_preserves_original_query_and_extracts_intent_entity_action(): void
    {
        $service = new QueryUnderstandingService(new LanguagePolicyService);

        // Scenario 1
        $q1 = $service->analyze('Mail request ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertSame('Mail request ဘယ်လိုလုပ်ရမလဲ?', $q1->originalQuery);
        $this->assertSame('mixed', $q1->detectedLanguage);
        $this->assertSame('my', $q1->responseLanguage);
        $this->assertSame(QueryAnalysisDTO::INTENT_PROCEDURE, $q1->intent);
        $this->assertSame('organizational_email_account', $q1->mainEntity);
        $this->assertSame('request_account', $q1->requestedAction);
        $this->assertSame([], $q1->explicitEmails);

        // Scenario 2
        $q2 = $service->analyze('org email request ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertSame('org email request ဘယ်လိုလုပ်ရမလဲ?', $q2->originalQuery);
        $this->assertSame('my', $q2->responseLanguage);
        $this->assertSame('organizational_email_account', $q2->mainEntity);
        $this->assertSame('request_account', $q2->requestedAction);
        $this->assertTrue($q2->isCompanyProcedureQuery);

        // RAG-003: CCTV request
        $q3 = $service->analyze('CCTV Access Request ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertSame('cctv_access', $q3->mainEntity);
        $this->assertSame('request_access', $q3->requestedAction);

        // RAG-004: Sending email to explicit address (communication inquiry, NOT org account request)
        $q4 = $service->analyze('it@shwetatar.org ကို email ဘယ်လိုပို့ရမလဲ?');
        $this->assertSame(QueryAnalysisDTO::INTENT_COMMUNICATION, $q4->intent);
        $this->assertSame('email_sending', $q4->mainEntity);
        $this->assertSame('send_email', $q4->requestedAction);
        $this->assertSame(['it@shwetatar.org'], $q4->explicitEmails);

        // RAG-006: Windows email setup (setup guide, NOT org account request)
        $q6 = $service->analyze('Windows email setup ဘယ်လိုလုပ်ရမလဲ?');
        $this->assertSame(QueryAnalysisDTO::INTENT_SETUP, $q6->intent);
        $this->assertSame('email_client_setup', $q6->mainEntity);

        // RAG-007: Comparison
        $q7 = $service->analyze('Email request နဲ့ CCTV request ဘာကွာလဲ?');
        $this->assertSame(QueryAnalysisDTO::INTENT_COMPARISON, $q7->intent);
        $this->assertContains('organizational_email_account', $q7->comparisonSubjects);
        $this->assertContains('cctv_access', $q7->comparisonSubjects);

        // RAG-008: Explicit English override
        $q8 = $service->analyze('CCTV request ဘယ်လိုလုပ်ရမလဲ? Answer in English.');
        $this->assertSame('en', $q8->explicitLanguageOverride);
        $this->assertSame('en', $q8->responseLanguage);
        $this->assertSame('cctv_access', $q8->mainEntity);
        $this->assertStringNotContainsString('english', $q8->normalizedQuery);
    }

    public function test_citation_builder_handles_grouped_markers_strips_hallucinated_and_disables_uncited_fallback(): void
    {
        $builder = new CitationBuilder;
        $chunks = [
            $this->makeChunkDto(1, 'doc-1', 'CCTV Access Request', 'Send to it@shwetatar.org'),
            $this->makeChunkDto(2, 'doc-2', 'Outlook Email Setup', 'Configure IMAP in Outlook'),
            $this->makeChunkDto(3, 'doc-3', 'Windows Mail Setup', 'Open Windows Mail app'),
        ];

        // Grouped marker + hallucinated marker
        $answer = 'Setup guides exist for Outlook and Windows [SOURCE 2, 3, 99].';
        $citations = $builder->buildValidatedCitations($answer, $chunks);
        $this->assertCount(2, $citations);
        $this->assertSame([2, 3], array_map(static fn ($c) => $c->sourceIndex, $citations));

        $this->assertSame([99], $builder->findInvalidIndices($answer, $chunks));
        $this->assertSame(
            'Setup guides exist for Outlook and Windows [SOURCE 2, 3].',
            $builder->stripInvalidSourceMarkers($answer, $chunks)
        );

        // Uncited answer returns ZERO citations by default (never cites merely because retrieved)
        $this->assertSame([], $builder->buildValidatedCitations('No citations here.', $chunks));
    }

    public function test_response_validator_corrects_english_abstention_on_burmese_query_and_strips_citations(): void
    {
        $languagePolicy = new LanguagePolicyService;
        $validator = new ResponseValidatorService(new CitationBuilder, $languagePolicy);
        $queryService = new QueryUnderstandingService($languagePolicy);

        $analysis = $queryService->analyze('Mail request ဘယ်လိုလုပ်ရမလဲ?');
        $chunk = $this->makeChunkDto(1, 'doc-cctv', 'CCTV Access Request', 'CCTV procedure...');

        $evidence = new EvidenceAssessmentDTO(
            status: EvidenceAssessmentDTO::STATUS_PARTIALLY_SUFFICIENT,
            acceptedChunks: [$chunk],
        );

        // Simulate Scenario 1 LLM output: English refusal citing unrelated sources
        $rawEnglishRefusal = 'Provided the available company documents, there are instructions for CCTV Access Requests [SOURCE 1]. '
            . 'However, the provided documents do not contain a specific procedure on how to make a Mail request. '
            . 'Therefore, based on the provided sources, there is not enough information to answer this question.';

        $validated = $validator->validate($rawEnglishRefusal, $analysis, $evidence, [$chunk]);

        $this->assertTrue($validated->insufficientEvidence);
        $this->assertTrue($validated->abstentionDetected);
        $this->assertTrue($validated->languageCompliant);
        $this->assertSame([], $validated->citations);
        $this->assertStringNotContainsString('CCTV', $validated->answer);
        $this->assertTrue($languagePolicy->isResponseLanguageCompliant($validated->answer, 'my'));
    }

    public function test_evidence_assessment_classifies_comparison_as_partial_when_only_one_subject_exists(): void
    {
        $languagePolicy = new LanguagePolicyService;
        $queryService = new QueryUnderstandingService($languagePolicy);
        $analysis = $queryService->analyze('Email request နဲ့ CCTV request ဘာကွာလဲ?');

        $cctvChunk = $this->makeChunkDto(
            1,
            'doc-cctv',
            'CCTV Access Request',
            'ကုမ္ပဏီ၏ CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း (Request) ပြုလုပ်ရန် it@shwetatar.org သို့ ပေးပို့ရမည်။',
            rerankScore: 0.82,
            subjectOk: true,
            actionOk: true,
        );

        $reranker = Mockery::mock(RerankingService::class)->makePartial();
        $assessor = new EvidenceAssessmentService($reranker);

        $result = $assessor->assess($analysis, [
            'ranked' => [$cctvChunk],
            'llm_evidence_status' => null,
            'llm_missing_information' => null,
            'llm_reasoning' => null,
            'used_llm_judge' => false,
            'judge_input_tokens' => 0,
            'judge_output_tokens' => 0,
        ]);

        $this->assertSame(EvidenceAssessmentDTO::STATUS_PARTIALLY_SUFFICIENT, $result->status);
        $this->assertCount(1, $result->acceptedChunks);
        $this->assertStringContainsString('organizational_email_account', (string) $result->missingInformation);
    }

    private function makeChunkDto(
        int $sourceIndex,
        string $docUuid,
        string $title,
        string $content,
        ?float $rerankScore = null,
        ?bool $subjectOk = null,
        ?bool $actionOk = null,
    ): RetrievedChunkDTO {
        $doc = new CompanyDocument;
        $doc->forceFill(['id' => $sourceIndex, 'uuid' => $docUuid, 'title' => $title]);

        $rev = new CompanyDocumentRevision;
        $rev->forceFill(['id' => $sourceIndex, 'version' => 1]);

        $chunk = new CompanyDocumentChunk;
        $chunk->forceFill([
            'id' => $sourceIndex * 10,
            'section_title' => $title,
            'content' => $content,
            'token_estimate' => 40,
        ]);

        return new RetrievedChunkDTO(
            sourceIndex: $sourceIndex,
            chunk: $chunk,
            document: $doc,
            revision: $rev,
            score: 0.65,
            matchType: 'hybrid',
            rerankScore: $rerankScore,
            directlyAddressesSubject: $subjectOk,
            directlyAddressesAction: $actionOk,
        );
    }
}
