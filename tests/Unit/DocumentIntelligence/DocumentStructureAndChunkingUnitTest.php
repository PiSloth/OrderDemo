<?php

namespace Tests\Unit\DocumentIntelligence;

use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use App\DocumentIntelligence\Ingestion\ChunkingService;
use App\DocumentIntelligence\Ingestion\DocumentStructureAnalyzer;
use App\DocumentIntelligence\Ingestion\Extractors\PdfExtractor;
use App\DocumentIntelligence\Ingestion\MyanmarTextEncodingService;
use App\DocumentIntelligence\Ingestion\Providers\GeminiEmbeddingProvider;
use App\DocumentIntelligence\Ingestion\Providers\OpenAIEmbeddingProvider;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\TestCase;

class DocumentStructureAndChunkingUnitTest extends TestCase
{
    public function test_structure_analyzer_strips_repeating_headers_footers_and_builds_hierarchical_paths(): void
    {
        $analyzer = new DocumentStructureAnalyzer;

        $rawPages = [
            [
                'page_number' => 1,
                'text' => "HR Department Policy Manual\n1. Introduction\nWelcome to the company handbook.\nPage 1 of 5\nConfidential Internal Use",
            ],
            [
                'page_number' => 2,
                'text' => "HR Department Policy Manual\n2. Attendance Policy\n2.1 Working Hours\nStandard hours are 9 AM to 5:30 PM.\nPage 2 of 5\nConfidential Internal Use",
            ],
            [
                'page_number' => 3,
                'text' => "HR Department Policy Manual\n2.3 Overtime\nOvertime requires prior manager approval.\nPage 3 of 5\nConfidential Internal Use",
            ],
            [
                'page_number' => 4,
                'text' => "HR Department Policy Manual\nOvertime pay is calculated at 1.5x base hourly rate.\nPage 4 of 5\nConfidential Internal Use",
            ],
            [
                'page_number' => 5,
                'text' => "HR Department Policy Manual\nအခန်း (၃) ခွင့်မူဝါဒ\nဝန်ထမ်းများ နှစ်စဉ်ခွင့် ခံစားခွင့်ရှိသည်။\nPage 5 of 5\nConfidential Internal Use",
            ],
        ];

        $result = $analyzer->cleanAndAnalyzePages($rawPages, 'HR Department Policy Manual');

        $this->assertGreaterThanOrEqual(10, $result['stripped_header_footer_lines']);
        $this->assertGreaterThanOrEqual(4, $result['headings_detected']);

        $allText = implode("\n", array_map(static fn ($p) => $p->text, $result['pages']));
        $this->assertStringNotContainsString('Confidential Internal Use', $allText);
        $this->assertStringNotContainsString('Page 2 of 5', $allText);
        $this->assertStringNotContainsString('HR Department Policy Manual', $allText);

        // Page 4 must carry forward Page 3's hierarchical path: ['2. Attendance Policy', '2.3 Overtime']
        $page4 = collect($result['pages'])->firstWhere('pageNumber', 4);
        $this->assertNotNull($page4);
        $this->assertSame(['2. Attendance Policy', '2.3 Overtime'], $page4->sectionPath);
        $this->assertSame('2. Attendance Policy > 2.3 Overtime', $page4->sectionTitle);

        // Burmese chapter heading detected as Level 1
        $page5 = collect($result['pages'])->firstWhere('pageNumber', 5);
        $this->assertNotNull($page5);
        $this->assertSame(['အခန်း (၃) ခွင့်မူဝါဒ'], $page5->sectionPath);
    }

    public function test_myanmar_encoding_service_detects_unicode_zawgyi_and_garbled_cmap_without_mutation(): void
    {
        $service = new MyanmarTextEncodingService;

        // Valid Unicode Burmese + English
        $unicode = $service->inspect('ကုမ္ပဏီ၏ CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း (Request)');
        $this->assertSame('mixed', $unicode['language']);
        $this->assertSame('unicode', $unicode['encoding']);
        $this->assertSame([], $unicode['warnings']);

        // Pure English
        $en = $service->inspect('Standard working hours are 9:00 AM to 5:30 PM.');
        $this->assertSame('en', $en['language']);
        $this->assertSame('ascii', $en['encoding']);

        // Zawgyi visual reordering + Zawgyi block characters
        $zawgyiText = "\u{1031}\u{1000}\u{102C}\u{1004}\u{1039}\u{1038} \u{1031}\u{1015}\u{1038}\u{1015}\u{102D}\u{102F}\u{1037} \u{1060}\u{1061}\u{1062}";
        $zg = $service->inspect($zawgyiText);
        $this->assertSame('zawgyi_suspected', $zg['encoding']);
        $this->assertNotEmpty($zg['warnings']);

        // Garbled CMap (Private Use Area leakage)
        $garbled = str_repeat("\u{E001}\u{E002}\u{E003}", 10) . ' policy text';
        $gb = $service->inspect($garbled);
        $this->assertSame('garbled_cmap', $gb['encoding']);
        $this->assertNotEmpty($gb['warnings']);
    }

    public function test_chunking_service_merges_same_section_across_pages_and_never_mixes_unrelated_sections(): void
    {
        config()->set('document_intelligence.chunking.target_tokens', 450);
        config()->set('document_intelligence.chunking.overlap_tokens', 60);
        config()->set('document_intelligence.chunking.cross_page_enabled', true);
        config()->set('document_intelligence.chunking.respect_section_boundaries', true);

        $extracted = new ExtractedDocument(
            pages: [
                new ExtractedPage(
                    42,
                    '2. Attendance Policy > 2.3 Overtime',
                    'Employees must submit an annual leave application to their department head',
                    ['2. Attendance Policy', '2.3 Overtime']
                ),
                new ExtractedPage(
                    43,
                    '2. Attendance Policy > 2.3 Overtime',
                    'at least three working days before the intended leave date.',
                    ['2. Attendance Policy', '2.3 Overtime']
                ),
                new ExtractedPage(
                    43,
                    '3. Disciplinary Policy',
                    'Violations of company safety rules result in a written warning.',
                    ['3. Disciplinary Policy']
                ),
            ],
            pageCount: 43,
            extractionMetadata: ['detected_encoding' => 'unicode'],
        );

        $chunker = new ChunkingService;
        $chunks = $chunker->chunk($extracted, 'HR Policy Manual');

        // Pages 42 & 43 under the same section stay merged into ONE chunk (page_start=42, page_end=43)
        // Section 3 Disciplinary Policy starts its OWN chunk (never mixed with Overtime!)
        $this->assertCount(2, $chunks);

        $this->assertSame(42, $chunks[0]->pageNumber);
        $this->assertSame(43, $chunks[0]->pageEnd);
        $this->assertSame(['2. Attendance Policy', '2.3 Overtime'], $chunks[0]->sectionPath);
        $this->assertStringContainsString('annual leave application', $chunks[0]->content);
        $this->assertStringContainsString('three working days', $chunks[0]->content);
        $this->assertSame('HR Policy Manual', $chunks[0]->metadata['document_title']);
        $this->assertSame(42, $chunks[0]->metadata['page_start']);
        $this->assertSame(43, $chunks[0]->metadata['page_end']);

        $this->assertSame(43, $chunks[1]->pageNumber);
        $this->assertSame(['3. Disciplinary Policy'], $chunks[1]->sectionPath);
        $this->assertStringNotContainsString('annual leave', $chunks[1]->content);

        // Calibrated multilingual token estimator gives Burmese higher density than ASCII of same length
        $enSample = str_repeat('a', 100);
        $mySample = str_repeat('က', 100);
        $this->assertGreaterThan($chunker->estimateTokens($enSample), $chunker->estimateTokens($mySample));
    }

    public function test_openai_embed_batch_respects_token_limits_maps_out_of_order_indices_and_retries_only_failed_batch(): void
    {
        config()->set('ai.providers.openai.api_key', 'sk-test-embed-batch');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('document_intelligence.embeddings.batch_size', 2);
        config()->set('document_intelligence.embeddings.max_batch_tokens', 24000);
        config()->set('document_intelligence.embeddings.retry_times', 2);
        config()->set('document_intelligence.embeddings.retry_sleep_ms', 10);

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::sequence()
                // Batch 1 succeeds with out-of-order indices
                ->push([
                    'data' => [
                        ['index' => 1, 'embedding' => [0.2, 0.2, 0.2]],
                        ['index' => 0, 'embedding' => [0.1, 0.1, 0.1]],
                    ],
                ], 200)
                // Batch 2 fails once (500) then succeeds on retry
                ->push(['error' => ['message' => 'transient error']], 500)
                ->push([
                    'data' => [
                        ['index' => 0, 'embedding' => [0.3, 0.3, 0.3]],
                    ],
                ], 200),
        ]);

        $provider = new OpenAIEmbeddingProvider;
        $vectors = $provider->embedBatch([
            10 => 'first chunk',
            20 => 'second chunk',
            30 => 'third chunk',
        ]);

        // Verify original keys preserved and out-of-order indices mapped accurately
        $this->assertSame([0.1, 0.1, 0.1], $vectors[10]);
        $this->assertSame([0.2, 0.2, 0.2], $vectors[20]);
        $this->assertSame([0.3, 0.3, 0.3], $vectors[30]);

        $stats = $provider->lastBatchStats();
        $this->assertSame(2, $stats['batches_sent']);
        $this->assertSame(1, $stats['retried_batches']);
        $this->assertSame(0, $stats['failed_batches']);
        $this->assertSame(3, $stats['dimensions']);

        Http::assertSentCount(3);
        Http::assertSent(static fn (HttpClientRequest $req): bool => count($req['input'] ?? []) === 2);
    }

    public function test_openai_embed_batch_rejects_dimension_mismatch(): void
    {
        config()->set('ai.providers.openai.api_key', 'sk-test-embed-dim');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('document_intelligence.embeddings.batch_size', 50);

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [
                    ['index' => 0, 'embedding' => [0.1, 0.2, 0.3]],
                    ['index' => 1, 'embedding' => [0.4, 0.5]], // mismatched dimensions!
                ],
            ], 200),
        ]);

        $provider = new OpenAIEmbeddingProvider;

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('dimension mismatch');

        $provider->embedBatch([
            0 => 'chunk one',
            1 => 'chunk two',
        ]);
    }

    public function test_pdf_extractor_splits_pdftotext_formfeed_pages_and_falls_back_when_binary_missing(): void
    {
        $extractor = new PdfExtractor;

        $sampleOutput = "Page One Header\nIntro text\fPage Two Header\nPolicy rule\fPage Three Header\nFinal clause\f";
        $pages = $extractor->splitPdftotextOutput($sampleOutput);

        $this->assertCount(3, $pages);
        $this->assertSame(1, $pages[0]['page_number']);
        $this->assertStringContainsString('Intro text', $pages[0]['text']);
        $this->assertSame(2, $pages[1]['page_number']);
        $this->assertStringContainsString('Policy rule', $pages[1]['text']);
        $this->assertSame(3, $pages[2]['page_number']);
        $this->assertStringContainsString('Final clause', $pages[2]['text']);

        // Confirm missing binary returns null cleanly so Smalot\PdfParser fallback kicks in
        config()->set('document_intelligence.indexing.pdftotext_binary', 'nonexistent_pdftotext_binary_xyz');
        $ref = new \ReflectionMethod(PdfExtractor::class, 'extractRawPagesViaPdftotext');
        $ref->setAccessible(true);
        $this->assertNull($ref->invoke($extractor, __FILE__));
    }

    public function test_gemini_embedding_429_surfaces_sanitized_quota_details_and_fails_fast_on_hard_quota(): void
    {
        $fakeKey = 'AIzaTestSecretKeyShouldNeverLeak987654';
        config()->set('ai.providers.gemini.api_key', $fakeKey);
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
        config()->set('document_intelligence.embeddings.gemini_model', 'gemini-embedding-001');
        config()->set('document_intelligence.embeddings.retry_times', 3);

        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'error' => [
                    'code' => 429,
                    'status' => 'RESOURCE_EXHAUSTED',
                    'message' => "You exceeded your current quota for key {$fakeKey}. Please check your plan and billing details.",
                    'details' => [
                        [
                            '@type' => 'type.googleapis.com/google.rpc.QuotaFailure',
                            'violations' => [
                                [
                                    'quotaMetric' => 'generativelanguage.googleapis.com/embed_content_free_tier_requests',
                                    'quotaId' => 'EmbedContentRequestsPerDayPerProjectPerModel-FreeTier',
                                    'quotaValue' => '0',
                                    'quotaDimensions' => [
                                        'location' => 'global',
                                        'model' => 'gemini-embedding-001',
                                    ],
                                ],
                            ],
                        ],
                        [
                            '@type' => 'type.googleapis.com/google.rpc.RetryInfo',
                            'retryDelay' => '42s',
                        ],
                    ],
                ],
            ], 429),
        ]);

        $provider = new GeminiEmbeddingProvider;
        $caught = null;
        try {
            $provider->embed('test chunk');
        } catch (RuntimeException $e) {
            $caught = $e;
        }

        $this->assertNotNull($caught);
        $msg = $caught->getMessage();
        $this->assertStringContainsString('status 429', $msg);
        $this->assertStringContainsString('RESOURCE_EXHAUSTED', $msg);
        $this->assertStringContainsString('model=gemini-embedding-001', $msg);
        $this->assertStringContainsString('quotaId=EmbedContentRequestsPerDayPerProjectPerModel-FreeTier', $msg);
        $this->assertStringContainsString('quotaMetric=generativelanguage.googleapis.com/embed_content_free_tier_requests', $msg);
        $this->assertStringContainsString('quotaValue=0', $msg);
        $this->assertStringContainsString('retryDelay=42s', $msg);
        $this->assertStringNotContainsString($fakeKey, $msg);
        $this->assertStringContainsString('[REDACTED]', $msg);

        // Structured diagnostics preserved for indexing_metadata
        $diag = $provider->lastErrorDiagnostics();
        $this->assertIsArray($diag);
        $this->assertSame('42s', $diag['retry_delay']);
        $this->assertCount(1, $diag['violations']);
        $this->assertArrayHasKey('last_error', $provider->lastBatchStats());

        // Hard daily / zero-limit quota MUST fail fast (1 request, zero retry loop)
        Http::assertSentCount(1);
    }
}
