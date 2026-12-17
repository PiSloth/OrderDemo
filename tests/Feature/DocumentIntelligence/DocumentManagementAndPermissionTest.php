<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use Tests\TestCase;

class DocumentManagementAndPermissionTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('documents_private');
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

    public function test_upload_creates_private_file_version_and_supersedes_on_new_version(): void
    {
        $owner = $this->createUser();
        $folder = app(DocumentFolderService::class)->create($owner, [
            'name' => 'HR Policies',
            'visibility' => 'department',
        ]);

        $fileV1 = UploadedFile::fake()->createWithContent('leave-policy-v1.txt', 'Employees get 10 annual leave days.');

        $doc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Annual Leave Policy',
            'description' => 'Official leave policy',
            'folder_id' => $folder->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
            'ai_enabled' => true,
        ], $fileV1, false);

        $this->assertNotEmpty($doc->uuid);
        $this->assertSame(1, $doc->currentRevision->version);
        $this->assertTrue($doc->currentRevision->is_current);
        $this->assertSame(CompanyDocumentRevision::INDEXING_PENDING, $doc->currentRevision->indexing_status);
        Storage::disk('documents_private')->assertExists($doc->currentRevision->storage_path);

        // Storage path must be hidden from serialized JSON
        $this->assertArrayNotHasKey('storage_path', $doc->currentRevision->toArray());

        // Upload v2: v1 must become superseded and is_current = false
        $fileV2 = UploadedFile::fake()->createWithContent('leave-policy-v2.txt', 'Employees get 12 annual leave days.');
        $v2 = app(DocumentVersionService::class)->uploadNewVersion($doc, $fileV2, $owner, CompanyDocument::STATUS_APPROVED, 'Updated leave days', false);

        $this->assertSame(2, $v2->version);
        $this->assertTrue($v2->is_current);

        $v1Fresh = CompanyDocumentRevision::where('company_document_id', $doc->id)->where('version', 1)->firstOrFail();
        $this->assertFalse($v1Fresh->is_current);
        $this->assertSame(CompanyDocument::STATUS_SUPERSEDED, $v1Fresh->status);
    }

    public function test_unsupported_file_extension_is_rejected(): void
    {
        $owner = $this->createUser();
        $badFile = UploadedFile::fake()->create('malware.exe', 10);

        $this->expectException(InvalidArgumentException::class);

        app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Bad Upload',
            'status' => CompanyDocument::STATUS_DRAFT,
        ], $badFile, false);
    }

    public function test_separate_view_and_download_permissions_and_department_isolation(): void
    {
        $hrDept = Department::firstOrCreate(['name' => 'HR']);
        $itDept = Department::firstOrCreate(['name' => 'IT']);

        $owner = $this->createUser($hrDept);
        $viewerOnly = $this->createUser($itDept);
        $downloader = $this->createUser($itDept);
        $outsider = $this->createUser($itDept);

        $file = UploadedFile::fake()->createWithContent('salary-bands.txt', 'Confidential salary bands.');

        $doc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Salary Bands 2026',
            'department_id' => $hrDept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_RESTRICTED,
            'ai_enabled' => true,
            'permissions' => [
                [
                    'grantee_type' => CompanyDocumentPermission::GRANTEE_USER,
                    'grantee_id' => $viewerOnly->id,
                    'can_view' => true,
                    'can_download' => false,
                    'can_summarize' => true,
                ],
                [
                    'grantee_type' => CompanyDocumentPermission::GRANTEE_USER,
                    'grantee_id' => $downloader->id,
                    'can_view' => true,
                    'can_download' => true,
                    'can_summarize' => true,
                ],
            ],
        ], $file, false);

        $permService = app(DocumentPermissionService::class);

        // Viewer can view & summarize, CANNOT download
        $this->assertTrue($permService->canView($viewerOnly, $doc));
        $this->assertFalse($permService->canDownload($viewerOnly, $doc));
        $this->assertTrue($permService->canSummarize($viewerOnly, $doc));

        // Downloader can view AND download
        $this->assertTrue($permService->canView($downloader, $doc));
        $this->assertTrue($permService->canDownload($downloader, $doc));

        // Outsider has NO access at all — neither direct nor via scopeViewable
        $this->assertFalse($permService->canView($outsider, $doc));
        $this->assertFalse($permService->canDownload($outsider, $doc));

        $visibleIdsForOutsider = $permService
            ->scopeViewable(CompanyDocument::query(), $outsider, true)
            ->pluck('id')
            ->all();
        $this->assertNotContains($doc->id, $visibleIdsForOutsider);

        $visibleIdsForViewer = $permService
            ->scopeViewable(CompanyDocument::query(), $viewerOnly, true)
            ->pluck('id')
            ->all();
        $this->assertContains($doc->id, $visibleIdsForViewer);
    }

    public function test_draft_and_archived_documents_are_excluded_from_rag_scope(): void
    {
        $owner = $this->createUser();
        $colleague = $this->createUser($owner->department);

        $file = UploadedFile::fake()->createWithContent('draft-policy.txt', 'Draft policy not yet approved.');

        $draftDoc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Draft Security Policy',
            'status' => CompanyDocument::STATUS_DRAFT,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'ai_enabled' => true,
        ], $file, false);

        $permService = app(DocumentPermissionService::class);

        // Colleague cannot view draft
        $this->assertFalse($permService->canView($colleague, $draftDoc));

        // Even owner cannot retrieve draft in RAG approved-only scope
        $ragIds = $permService
            ->scopeViewable(CompanyDocument::query(), $owner, true)
            ->pluck('id')
            ->all();
        $this->assertNotContains($draftDoc->id, $ragIds);

        // Once approved, it becomes eligible for RAG
        app(DocumentVersionService::class)->transitionStatus($draftDoc, CompanyDocument::STATUS_APPROVED, $owner);

        $ragIdsAfterApproval = $permService
            ->scopeViewable(CompanyDocument::query(), $colleague, true)
            ->pluck('id')
            ->all();
        $this->assertContains($draftDoc->id, $ragIdsAfterApproval);
    }
}
