<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Assistant\DocumentAssistant;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Summarization\DocumentSummarizer;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\Position;
use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DocumentSummarizationAndRagTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-di-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);
        config()->set('document_intelligence.embeddings.provider', 'openai');
    }

    private function createUser(?Department $dept = null): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $department = $dept ?? Department::firstOrCreate(['name' => 'HR']);

        return User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $department->id,
            'suspended' => false,
        ]);
    }

    public function test_authorized_user_can_summarize_and_unauthorized_user_is_blocked(): void
    {
        $hrDept = Department::firstOrCreate(['name' => 'HR']);
        $salesDept = Department::firstOrCreate(['name' => 'Sales']);

        $owner = $this->createUser($hrDept);
        $hrPeer = $this->createUser($hrDept);
        $outsider = $this->createUser($salesDept);

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.8, 0.2, 0.1, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_sum_doc',
                'model' => 'gpt-4.1-mini',
                'status' => 'completed',
                'output_text' => 'Short summary of HR Onboarding Guide (v1): New hires complete safety orientation on day 1.',
                'usage' => ['input_tokens' => 95, 'output_tokens' => 24],
            ], 200),
        ]);

        $doc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'HR Onboarding Guide',
            'department_id' => $hrDept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('onboarding.txt', 'New hires complete safety orientation on day 1.'), true);

        $summary = app(DocumentSummarizer::class)->summarize($hrPeer, $doc, DocumentSummarizer::MODE_SHORT);
        $this->assertSame($doc->uuid, $summary->documentUuid);
        $this->assertSame(1, $summary->versionNumber);
        $this->assertStringContainsString('safety orientation', $summary->summary);

        $this->expectException(AuthorizationException::class);
        app(DocumentSummarizer::class)->summarize($outsider, $doc, DocumentSummarizer::MODE_SHORT);
    }

    public function test_rag_qa_returns_validated_citations_and_blocks_unauthorized_chunks(): void
    {
        $hrDept = Department::firstOrCreate(['name' => 'HR']);
        $itDept = Department::firstOrCreate(['name' => 'IT']);

        $hrOwner = $this->createUser($hrDept);
        $hrPeer = $this->createUser($hrDept);
        $itOutsider = $this->createUser($itDept);

        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.9, 0.1, 0.0, 0.0]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_rag_1',
                'model' => 'gpt-4.1-mini',
                'status' => 'completed',
                // Deliberately includes a hallucinated [SOURCE 99] which CitationBuilder MUST strip
                'output_text' => 'Employees receive 15 days of medical leave per year [SOURCE 1] [SOURCE 99].',
                'usage' => ['input_tokens' => 140, 'output_tokens' => 18],
            ], 200),
        ]);

        $doc = app(DocumentService::class)->createFileDocument($hrOwner, [
            'title' => 'Medical Leave Policy',
            'department_id' => $hrDept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('medical.txt', "# Medical Leave\nEmployees receive 15 days of medical leave per year with a clinic certificate."), true);

        $assistant = app(DocumentAssistant::class);

        // 1. Authorized HR peer gets grounded answer with ONLY verified [SOURCE 1] citation
        $answer = $assistant->ask($hrPeer, 'How many medical leave days do employees get?');
        $this->assertFalse($answer['insufficient_evidence']);
        $this->assertStringContainsString('15 days', $answer['answer']);
        $this->assertCount(1, $answer['citations']);
        $this->assertSame($doc->uuid, $answer['citations'][0]['document_uuid']);
        $this->assertSame(1, $answer['citations'][0]['version']);
        $this->assertSame('Medical Leave', $answer['citations'][0]['section_title']);

        // 2. Unauthorized IT outsider gets insufficient evidence and ZERO citations (no AI call for answer)
        $outsiderAnswer = $assistant->ask($itOutsider, 'How many medical leave days do employees get?');
        $this->assertTrue($outsiderAnswer['insufficient_evidence']);
        $this->assertSame([], $outsiderAnswer['citations']);

        // 3. Conversation ownership isolation: IT outsider cannot reuse HR peer's conversation UUID
        $this->expectException(ModelNotFoundException::class);
        $assistant->ask($itOutsider, 'Follow up', $answer['conversation_uuid']);
    }
}
