<?php

namespace Tests\Unit\DocumentIntelligence;

use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use App\DocumentIntelligence\Ingestion\ChunkingService;
use App\DocumentIntelligence\Ingestion\Extractors\PdfExtractor;
use App\DocumentIntelligence\Ingestion\Extractors\PdfVisionExtractor;
use App\DocumentIntelligence\Ingestion\MyanmarTextEncodingService;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class BurmeseExtractionQualityTest extends TestCase
{
    public function test_assess_page_quality_detects_all_six_states(): void
    {
        $service = new MyanmarTextEncodingService;

        // 1. Clean Unicode Burmese
        $clean = $service->assessPageQuality('နေ့လည်စာ ထမင်းစားချိန်အဖြစ် ဝန်ထမ်းတစ်ဦးလျှင် ၃၀ မိနစ် အလှည့်ကျ ရယူရန် သတ်မှတ်ထားပါသည်။', 1);
        $this->assertSame('clean_unicode', $clean['detected_encoding']);
        $this->assertSame('good', $clean['extraction_quality']);
        $this->assertSame('passed', $clean['validation_status']);
        $this->assertFalse($clean['needs_vision_fallback']);
        $this->assertSame('my', $clean['language']);

        // 2. Clean mixed Burmese & English
        $mixed = $service->assessPageQuality('Employee Handbook: ဝန်ထမ်းတစ်ဦးလျှင် နေ့လည်စာစားချိန် ၃၀ မိနစ် ရရှိပါသည်။', 2);
        $this->assertSame('mixed', $mixed['language']);
        $this->assertSame('clean_unicode', $mixed['detected_encoding']);
        $this->assertFalse($mixed['needs_vision_fallback']);

        // 3. Real broken-CMap sample from Employee Handbook 2023.pdf Page 22
        $brokenCmap = $service->assessPageQuality(
            '၄.၂ ဆ ုင ဝန ထမ ်းမျြော်းသည နံန (၁၀:၃၀)နှာရီမ ကန လည (၂:၃ဝ)နှာရီ ၊ ရံု်းဝန ထမ ်းမျြော်းသည ကန ခင ်း (၁၁း၃ဝ)နှာရီမ ကန လည (၁း၃ဝ)နှာရီအထ အြော်း ကန လည စြောစြော်းချ န အပဖစ သတ မ တ ကပ်းထြော်းဖပီ်း',
            22
        );
        $this->assertSame('broken_cmap', $brokenCmap['detected_encoding']);
        $this->assertSame('poor', $brokenCmap['extraction_quality']);
        $this->assertSame('failed', $brokenCmap['validation_status']);
        $this->assertTrue($brokenCmap['needs_vision_fallback']);

        // 4. Suspected Zawgyi (visual ordering without split-space CMap damage)
        $zawgyi = $service->assessPageQuality(
            'ေနေ့လည္စာ စားခ်ိန္ကို ေပးထားပါသည္။ ဝန္ထမ္းမ်ားသည္ ေန့ခင္းအခ်ိန္တြင္ အလွည့္က် ရယူရပါသည္။',
            3
        );
        $this->assertContains($zawgyi['detected_encoding'], ['zawgyi_suspected', 'broken_cmap']);
        $this->assertTrue($zawgyi['needs_vision_fallback']);

        // 5. Scanned / empty page
        $empty = $service->assessPageQuality("   \n\t  ", 4);
        $this->assertSame('scanned_empty', $empty['detected_encoding']);
        $this->assertSame('poor', $empty['extraction_quality']);
        $this->assertSame('failed', $empty['validation_status']);
        $this->assertTrue($empty['needs_vision_fallback']);

        // 6. Garbled isolated single-char Myanmar tokens
        $garbled = $service->assessPageQuality('က ခ ဂ ဃ င စ ဆ ဇ ဈ ည ဋ ဌ ဍ ဎ ဏ တ ထ ဒ ဓ န ပ ဖ ဗ ဘ မ ယ ရ လ ဝ သ ဟ', 5);
        $this->assertSame('garbled_myanmar', $garbled['detected_encoding']);
        $this->assertSame('poor', $garbled['extraction_quality']);
        $this->assertTrue($garbled['needs_vision_fallback']);
    }

    public function test_vision_fallback_is_disabled_by_default_and_makes_zero_http_calls(): void
    {
        Http::fake();
        config()->set('document_intelligence.indexing.vision_fallback.enabled', false);
        config()->set('ai.providers.gemini.api_key', 'test-gemini-key');

        $vision = new PdfVisionExtractor;
        $this->assertFalse($vision->isEnabled());

        $result = $vision->extractPages(__FILE__, [22]);
        $this->assertSame([], $result);
        Http::assertNothingSent();
    }

    public function test_selective_vision_fallback_extracts_only_failing_pages_and_preserves_provenance(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/*' => Http::response([
                'candidates' => [[
                    'content' => [
                        'parts' => [[
                            'text' => json_encode([
                                'pages' => [[
                                    'page_number' => 2,
                                    'text' => 'နေ့လည်စာ ထမင်းစားချိန်အဖြစ် ဝန်ထမ်းတစ်ဦးလျှင် ၃၀ မိနစ် အလှည့်ကျ ရယူရန် သတ်မှတ်ထားပါသည်။',
                                ]],
                            ], JSON_UNESCAPED_UNICODE),
                        ]],
                    ],
                ]],
            ], 200),
        ]);

        config()->set('document_intelligence.indexing.vision_fallback.enabled', true);
        config()->set('document_intelligence.indexing.vision_fallback.delay_ms', 0);
        config()->set('document_intelligence.indexing.vision_fallback.pdftoppm_binary', '');
        config()->set('ai.providers.gemini.api_key', 'test-gemini-key');

        $tmpPdf = tempnam(sys_get_temp_dir(), 'di_test_pdf_');
        file_put_contents($tmpPdf, '%PDF-1.4 fake test bytes');

        try {
            $vision = new PdfVisionExtractor;
            $this->assertTrue($vision->isEnabled());

            // Test PdfExtractor orchestration with subclass stubbing raw page extraction
            $extractor = new class($vision) extends PdfExtractor
            {
                public function __construct(PdfVisionExtractor $vision)
                {
                    parent::__construct(null, null, $vision);
                }

                protected function extractRawPagesViaPdftotext(string $absoluteFilePath): ?array
                {
                    return [
                        'pages' => [
                            ['page_number' => 1, 'text' => 'Clean English HR policy introduction explaining company standards and employee responsibilities clearly.'],
                            ['page_number' => 2, 'text' => '၄.၂ ဆ ုင ဝန ထမ ်းမျြော်းသည နံန (၁၀:၃၀)နှာရီမ ကန လည (၂:၃ဝ)နှာရီ ၊ ရံု်းဝန ထမ ်းမျြော်းသည ကန ခင ်း (၁၁း၃ဝ)နှာရီမ'],
                        ],
                        'page_count' => 2,
                    ];
                }
            };

            $doc = $extractor->extract($tmpPdf);
            $this->assertSame(1, $doc->extractionMetadata['pages_passed']);
            $this->assertSame(1, $doc->extractionMetadata['pages_poor']);
            $this->assertSame(1, $doc->extractionMetadata['pages_vision_extracted']);
            $this->assertTrue($doc->extractionMetadata['vision_enabled']);

            // Verify ONLY page 2 triggered Gemini Vision (1 HTTP call total, NOT 2)
            Http::assertSentCount(1);

            // Verify provenance survives through ChunkingService into chunk metadata
            $chunks = (new ChunkingService)->chunk($doc, 'Employee Handbook 2023');
            $page1Chunk = collect($chunks)->first(fn ($c) => $c->pageNumber === 1);
            $page2Chunk = collect($chunks)->first(fn ($c) => $c->pageNumber === 2);

            $this->assertNotNull($page1Chunk);
            $this->assertSame('pdftotext', $page1Chunk->metadata['extraction_method']);
            $this->assertSame('passed', $page1Chunk->metadata['validation_status']);

            $this->assertNotNull($page2Chunk);
            $this->assertSame('gemini_vision', $page2Chunk->metadata['extraction_method']);
            $this->assertSame('recovered_via_vision', $page2Chunk->metadata['validation_status']);
            $this->assertSame('clean_unicode', $page2Chunk->metadata['detected_encoding']);
            $this->assertSame('my', $page2Chunk->metadata['language']);
            $this->assertStringContainsString('၃၀ မိနစ်', $page2Chunk->content);
        } finally {
            @unlink($tmpPdf);
        }
    }

    public function test_chunking_preserves_provenance_from_extracted_page(): void
    {
        $doc = new ExtractedDocument(
            pages: [
                new ExtractedPage(
                    pageNumber: 22,
                    sectionTitle: '4.2 Lunch Break',
                    text: 'ဝန်ထမ်းတစ်ဦးလျှင် ၃၀ မိနစ် ရရှိပါသည်။',
                    sectionPath: ['Chapter 4', '4.2 Lunch Break'],
                    extractionMethod: 'gemini_vision',
                    detectedEncoding: 'clean_unicode',
                    language: 'my',
                    extractionQuality: 'good',
                    validationStatus: 'recovered_via_vision',
                    qualityScore: 0.98,
                ),
            ],
            pageCount: 22,
        );

        $chunks = (new ChunkingService)->chunk($doc, 'Handbook');
        $this->assertCount(1, $chunks);
        $this->assertSame('gemini_vision', $chunks[0]->metadata['extraction_method']);
        $this->assertSame('recovered_via_vision', $chunks[0]->metadata['validation_status']);
        $this->assertSame('clean_unicode', $chunks[0]->metadata['detected_encoding']);
        $this->assertSame('my', $chunks[0]->metadata['language']);
        $this->assertSame('good', $chunks[0]->metadata['extraction_quality']);
    }
}
