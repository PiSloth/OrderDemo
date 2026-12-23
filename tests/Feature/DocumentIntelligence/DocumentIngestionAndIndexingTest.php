<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Ingestion\IndexingService;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentEmbedding;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class DocumentIngestionAndIndexingTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('document_intelligence.embeddings.provider', 'gemini');
        config()->set('ai.providers.gemini.api_key', 'AIza-test-embed-key');
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
    }

    private function createUser(): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $dept = Department::firstOrCreate(['name' => 'HR']);

        return User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $dept->id,
            'suspended' => false,
        ]);
    }

    public function test_txt_document_is_extracted_chunked_embedded_and_traceable(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'embedding' => ['values' => [0.1, 0.2, 0.3, 0.4]],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/models/*:batchEmbedContents' => Http::response([
                'embeddings' => [
                    ['values' => [0.1, 0.2, 0.3, 0.4]],
                    ['values' => [0.2, 0.3, 0.4, 0.5]],
                ],
            ], 200),
        ]);

        $user = $this->createUser();
        $content = "# Leave Entitlement\nEmployees receive 12 paid annual leave days per year.\n\n# Approval Process\nSubmit leave requests 3 days in advance via the HR portal.";
        $file = UploadedFile::fake()->createWithContent('hr-leave.txt', $content);

        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'HR Leave Handbook',
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], $file, true);

        $revision = $doc->currentRevision->fresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $revision->indexing_status);
        $this->assertNull($revision->indexing_error);
        $this->assertNotNull($revision->indexed_at);

        $chunks = CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->orderBy('chunk_index')->get();
        $this->assertCount(2, $chunks);
        $this->assertSame('Leave Entitlement', $chunks[0]->section_title);
        $this->assertSame(1, $chunks[0]->page_number);
        $this->assertSame('Approval Process', $chunks[1]->section_title);

        $this->assertSame(2, CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->count());
    }

    public function test_docx_document_preserves_headings_and_indexes_cleanly(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'embedding' => ['values' => [0.5, 0.5, 0.1, 0.2]],
            ], 200),
        ]);

        $tmpDocx = tempnam(sys_get_temp_dir(), 'di_test_') . '.docx';
        $zip = new ZipArchive();
        $zip->open($tmpDocx, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?>
            <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                <w:body>
                    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Expense Reimbursement</w:t></w:r></w:p>
                    <w:p><w:r><w:t>Receipts must be submitted within 14 days of travel.</w:t></w:r></w:p>
                </w:body>
            </w:document>');
        $zip->close();

        $uploaded = new UploadedFile($tmpDocx, 'expense-policy.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', null, true);

        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Expense Policy',
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], $uploaded, true);

        @unlink($tmpDocx);

        $revision = $doc->currentRevision->fresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $revision->indexing_status);

        $chunk = CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->firstOrFail();
        $this->assertSame('Expense Reimbursement', $chunk->section_title);
        $this->assertStringContainsString('14 days', $chunk->content);
    }

    public function test_failed_indexing_rolls_back_partial_chunks_and_never_marks_completed(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'error' => ['message' => 'Embedding service error'],
            ], 500),
        ]);

        $user = $this->createUser();
        $file = UploadedFile::fake()->createWithContent('policy.txt', 'Important company security policy.');

        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Security Policy',
            'status' => CompanyDocument::STATUS_APPROVED,
            'ai_enabled' => true,
        ], $file, true);

        $revision = $doc->currentRevision->fresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_FAILED, $revision->indexing_status);
        $this->assertNotEmpty($revision->indexing_error);
        $this->assertSame(0, CompanyDocumentChunk::where('company_document_revision_id', $revision->id)->count());
        $this->assertSame(0, CompanyDocumentEmbedding::where('company_document_revision_id', $revision->id)->count());
    }

    public function test_reindexing_and_new_version_upload_updates_chunks_cleanly(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/*:embedContent' => Http::response([
                'embedding' => ['values' => [0.2, 0.4, 0.6, 0.8]],
            ], 200),
        ]);

        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'IT Policy',
            'status' => CompanyDocument::STATUS_APPROVED,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('it-v1.txt', 'Password length must be 8 characters.'), true);

        $v1 = $doc->currentRevision->fresh();
        $this->assertSame(1, CompanyDocumentChunk::where('company_document_revision_id', $v1->id)->count());

        // Re-index same revision: no duplicate chunks created
        app(IndexingService::class)->indexRevision($v1);
        $this->assertSame(1, CompanyDocumentChunk::where('company_document_revision_id', $v1->id)->count());

        // Upload v2: v2 gets indexed with new content
        $v2 = app(DocumentVersionService::class)->uploadNewVersion(
            $doc,
            UploadedFile::fake()->createWithContent('it-v2.txt', 'Password length must be 14 characters.'),
            $user,
            CompanyDocument::STATUS_APPROVED,
            'Stronger passwords',
            true
        );

        $v2Fresh = $v2->fresh();
        $this->assertSame(CompanyDocumentRevision::INDEXING_COMPLETED, $v2Fresh->indexing_status);
        $v2Chunk = CompanyDocumentChunk::where('company_document_revision_id', $v2Fresh->id)->firstOrFail();
        $this->assertStringContainsString('14 characters', $v2Chunk->content);
    }

    public function test_non_ai_document_skips_indexing(): void
    {
        Http::fake();

        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Private Non-AI Sheet',
            'status' => CompanyDocument::STATUS_APPROVED,
            'ai_enabled' => false,
        ], UploadedFile::fake()->createWithContent('notes.txt', 'Do not index this.'), true);

        $this->assertSame(CompanyDocumentRevision::INDEXING_SKIPPED, $doc->currentRevision->fresh()->indexing_status);
        Http::assertNothingSent();
    }
}
