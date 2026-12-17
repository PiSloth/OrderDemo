<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Conversion\HtmlToDocxConverter;
use App\DocumentIntelligence\Ingestion\Extractors\DocxExtractor;
use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\DocumentIntelligence\Preview\DocumentPreviewDataService;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class ConvertRichTextDocumentsToDocxTest extends TestCase
{
    use DatabaseTransactions;

    public function test_html_to_docx_converter_handles_quill_formatting_tables_myanmar_text_and_images(): void
    {
        Storage::fake('public');

        // 1x1 transparent PNG
        $pngBinary = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
            true
        );
        Storage::disk('public')->put('company-documents/images/sample.png', $pngBinary);

        $html = <<<'HTML'
<h2 class="ql-align-center">မူဝါဒ လမ်းညွှန်</h2>
<p>This is <strong>bold</strong>, <em>italic</em>, <u>underlined</u>, and <span style="color: #dc2626;">red text</span>.</p>
<ul>
    <li>First bullet item</li>
    <li class="ql-indent-1">Indented bullet item</li>
</ul>
<div class="quill-better-table-wrapper">
    <table>
        <thead><tr><th>Department</th><th>Owner</th></tr></thead>
        <tbody><tr><td>Sales</td><td>Mg Mg</td></tr></tbody>
    </table>
</div>
<p><img src="/storage/company-documents/images/sample.png" alt="Sample Diagram"></p>
<p><a href="https://example.com/policy">Policy Link</a></p>
HTML;

        $converter = app(HtmlToDocxConverter::class);
        $result = $converter->convert($html, 'Myanmar Policy Guide');

        $this->assertNotEmpty($result['binary']);
        $this->assertSame(1, $result['embedded_images']);
        $this->assertSame([], $result['warnings']);

        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_test_docx_') . '.docx';
        file_put_contents($tmpPath, $result['binary']);

        try {
            $zip = new ZipArchive;
            $this->assertTrue($zip->open($tmpPath) === true);
            $docXml = (string) $zip->getFromName('word/document.xml');
            $relsXml = (string) $zip->getFromName('word/_rels/document.xml.rels');
            $stylesXml = (string) $zip->getFromName('word/styles.xml');
            $this->assertNotFalse($zip->getFromName('word/media/image1.png'));
            $zip->close();

            $this->assertStringContainsString('မူဝါဒ လမ်းညွှန်', $docXml);
            $this->assertStringContainsString('Pyidaungsu', $stylesXml);
            $this->assertStringContainsString('<w:b/>', $docXml);
            $this->assertStringContainsString('<w:i/>', $docXml);
            $this->assertStringContainsString('DC2626', $docXml);
            $this->assertStringContainsString('<w:tbl>', $docXml);
            $this->assertStringContainsString('<w:drawing>', $docXml);
            $this->assertStringContainsString('https://example.com/policy', $relsXml);

            // Verify DocxExtractor can extract heading & body text for AI indexing
            $extractor = app(DocxExtractor::class);
            $extracted = $extractor->extract($tmpPath);
            $this->assertSame('မူဝါဒ လမ်းညွှန်', $extracted->pages[0]->sectionTitle);
            $this->assertStringContainsString('First bullet item', $extracted->fullText());
            $this->assertStringContainsString('red text', $extracted->fullText());
        } finally {
            @unlink($tmpPath);
        }
    }

    public function test_univer_doc_round_trip_preserves_text_runs_formatting(): void
    {
        $service = app(DocumentPreviewDataService::class);

        $univerDoc = [
            'body' => [
                'dataStream' => "Hello Bold World\rSecond Line\r\n",
                'textRuns' => [
                    [
                        'st' => 6,
                        'ed' => 10,
                        'ts' => [
                            'bl' => 1,
                            'it' => 1,
                            'ul' => ['s' => 1],
                            'cl' => ['rgb' => '#1D4ED8'],
                            'fs' => 14,
                        ],
                    ],
                ],
            ],
        ];

        $binary = $service->buildDocxBinaryFromUniverDoc($univerDoc, 'Fallback');
        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_test_univer_') . '.docx';
        file_put_contents($tmpPath, $binary);

        try {
            $zip = new ZipArchive;
            $this->assertTrue($zip->open($tmpPath) === true);
            $docXml = (string) $zip->getFromName('word/document.xml');
            $stylesXml = (string) $zip->getFromName('word/styles.xml');
            $zip->close();

            $this->assertStringContainsString('Hello ', $docXml);
            $this->assertStringContainsString('Bold', $docXml);
            $this->assertStringContainsString(' World', $docXml);
            $this->assertStringContainsString('<w:b/>', $docXml);
            $this->assertStringContainsString('<w:i/>', $docXml);
            $this->assertStringContainsString('<w:u w:val="single"/>', $docXml);
            $this->assertStringContainsString('1D4ED8', $docXml);
            $this->assertStringContainsString('w:sz w:val="28"', $docXml);
            $this->assertStringContainsString('Pyidaungsu', $stylesXml);
        } finally {
            @unlink($tmpPath);
        }
    }

    public function test_artisan_command_dry_run_makes_no_database_or_storage_changes(): void
    {
        Storage::fake('documents_private');
        Queue::fake();

        $doc = $this->createEditorDocument('Dry Run Policy', '<p>Original rich text content.</p>');

        $this->artisan('documents:convert-richtext-to-docx', [
            '--dry-run' => true,
            '--id' => [$doc->id],
        ])->assertSuccessful();

        $doc->refresh();
        $this->assertSame(CompanyDocument::SOURCE_EDITOR, $doc->source_type);
        $this->assertFalse((bool) $doc->ai_enabled);
        $this->assertFalse((bool) $doc->live_edit_enabled);
        $this->assertNull($doc->current_revision_id);
        $this->assertCount(0, Storage::disk('documents_private')->allFiles());
        Queue::assertNotPushed(ProcessDocumentVersionJob::class);
    }

    public function test_artisan_command_converts_editor_document_in_place_enables_live_edit_and_ai_and_is_idempotent(): void
    {
        Storage::fake('documents_private');
        Queue::fake();

        $originalBody = '<h1>SOP Guide</h1><p>Step 1: Verify customer details.</p>';
        $doc = $this->createEditorDocument('SOP Guide', $originalBody);

        $this->artisan('documents:convert-richtext-to-docx', [
            '--id' => [$doc->id],
        ])->assertSuccessful();

        $doc->refresh();
        $this->assertSame(CompanyDocument::SOURCE_FILE, $doc->source_type);
        $this->assertTrue((bool) $doc->live_edit_enabled);
        $this->assertTrue((bool) $doc->ai_enabled);
        $this->assertSame($originalBody, $doc->body);
        $this->assertNotNull($doc->current_revision_id);

        $rev = $doc->currentRevision;
        $this->assertNotNull($rev);
        $this->assertSame('docx', $rev->file_extension);
        $this->assertTrue((bool) $rev->is_current);
        $this->assertSame('pending', $rev->indexing_status);
        $this->assertTrue(Storage::disk('documents_private')->exists($rev->storage_path));

        Queue::assertPushed(ProcessDocumentVersionJob::class, 1);

        // Second run must be idempotent (skips already converted document)
        $revCountBefore = $doc->revisions()->count();
        $this->artisan('documents:convert-richtext-to-docx', [
            '--id' => [$doc->id],
        ])->assertSuccessful();

        $this->assertSame($revCountBefore, $doc->revisions()->count());
        Queue::assertPushed(ProcessDocumentVersionJob::class, 1);
    }

    protected function createEditorDocument(string $title, string $body): CompanyDocument
    {
        $user = User::query()->orderBy('id')->firstOrFail();
        $dept = Department::query()->orderBy('id')->first();
        $type = CompanyDocumentType::query()->firstOrCreate(['name' => 'General']);

        return CompanyDocument::withoutSyncingToSearch(function () use ($title, $body, $user, $dept, $type): CompanyDocument {
            return CompanyDocument::create([
                'title' => $title,
                'body' => $body,
                'company_document_type_id' => $type->id,
                'department_id' => $dept?->id,
                'owner_id' => $user->id,
                'source_type' => CompanyDocument::SOURCE_EDITOR,
                'status' => CompanyDocument::STATUS_APPROVED,
                'visibility' => CompanyDocument::VISIBILITY_COMPANY,
                'ai_enabled' => false,
                'live_edit_enabled' => false,
                'created_by' => $user->id,
                'updated_by' => $user->id,
            ]);
        });
    }
}
