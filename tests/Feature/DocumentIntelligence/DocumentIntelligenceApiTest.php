<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentService;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DocumentIntelligenceApiTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('documents_private');
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-api-di');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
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

    public function test_preview_and_download_enforce_separate_permissions_via_http(): void
    {
        $hr = Department::firstOrCreate(['name' => 'HR']);
        $it = Department::firstOrCreate(['name' => 'IT']);

        $owner = $this->createUser($hr);
        $viewerOnly = $this->createUser($it);
        $outsider = $this->createUser($it);

        $doc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Confidential Policy',
            'department_id' => $hr->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_RESTRICTED,
            'ai_enabled' => false,
            'permissions' => [
                [
                    'grantee_type' => CompanyDocumentPermission::GRANTEE_USER,
                    'grantee_id' => $viewerOnly->id,
                    'can_view' => true,
                    'can_download' => false,
                ],
            ],
        ], UploadedFile::fake()->createWithContent('secret.txt', 'Secret policy body.'), false);

        // Viewer can preview (200) but CANNOT download (403)
        Sanctum::actingAs($viewerOnly);
        $this->get("/api/v1/di/documents/{$doc->uuid}/preview")->assertOk();
        $this->get("/api/v1/di/documents/{$doc->uuid}/download")->assertForbidden();

        // Outsider can neither preview nor download
        Sanctum::actingAs($outsider);
        $this->get("/api/v1/di/documents/{$doc->uuid}/preview")->assertForbidden();
        $this->get("/api/v1/di/documents/{$doc->uuid}/download")->assertForbidden();
    }

    public function test_qa_endpoint_returns_grounded_answer_and_citations(): void
    {
        Http::fake([
            'https://api.openai.com/v1/embeddings' => Http::response([
                'data' => [['embedding' => [0.7, 0.3, 0.2, 0.1]]],
            ], 200),
            'https://api.openai.com/v1/responses' => Http::response([
                'id' => 'resp_api_qa',
                'model' => 'gpt-4.1-mini',
                'status' => 'completed',
                'output_text' => 'Working hours are 9:00 AM to 5:30 PM [SOURCE 1].',
                'usage' => ['input_tokens' => 110, 'output_tokens' => 14],
            ], 200),
        ]);

        $user = $this->createUser();
        $doc = app(DocumentService::class)->createFileDocument($user, [
            'title' => 'Employee Handbook',
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], UploadedFile::fake()->createWithContent('handbook.txt', '# Working Hours\nStandard working hours are 9:00 AM to 5:30 PM Monday to Friday.'), true);

        Sanctum::actingAs($user);

        $this->postJson('/api/v1/di/qa/ask', [
            'question' => 'What are the standard working hours?',
        ])->assertOk()
            ->assertJsonPath('data.insufficient_evidence', false)
            ->assertJsonPath('data.citations.0.document_uuid', $doc->uuid);
    }
}
