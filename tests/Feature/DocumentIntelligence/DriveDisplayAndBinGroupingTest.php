<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class DriveDisplayAndBinGroupingTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('documents_private');
    }

    private function makeUser(Department $dept, array $perms = []): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch ' . uniqid()]);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $dept->id,
            'suspended' => false,
        ]);

        foreach ($perms as $perm) {
            Permission::findOrCreate($perm, 'web');
            $user->givePermissionTo($perm);
        }

        return $user;
    }

    public function test_company_drive_root_shows_only_organization_level_items_even_for_admins(): void
    {
        $sales = Department::firstOrCreate(['name' => 'DD Sales ' . uniqid()]);
        $admin = $this->makeUser($sales, ['di.documents.manage', 'di.documents.upload']);
        $staff = $this->makeUser($sales, ['di.documents.upload']);

        $folderService = app(DocumentFolderService::class);

        $orgFolder = $folderService->create($admin, [
            'name' => 'Org Policies',
            'department_id' => $sales->id,
            'general_access' => DrivePermissionResolver::GENERAL_ORGANIZATION,
        ]);
        $deptFolder = $folderService->create($admin, [
            'name' => 'Sales Internal',
            'department_id' => $sales->id,
            'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
        ]);

        $docService = app(DocumentService::class);
        $orgDoc = $docService->createFileDocument($admin, [
            'title' => 'Org Handbook',
            'department_id' => $sales->id,
            'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            'status' => CompanyDocument::STATUS_APPROVED,
        ], UploadedFile::fake()->createWithContent('org.txt', 'org'), false);

        $deptDoc = $docService->createFileDocument($admin, [
            'title' => 'Dept Playbook',
            'department_id' => $sales->id,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
            'status' => CompanyDocument::STATUS_APPROVED,
        ], UploadedFile::fake()->createWithContent('dept.txt', 'dept'), false);

        $childDoc = $docService->createFileDocument($admin, [
            'title' => 'Inside Org Folder Doc',
            'folder_id' => $orgFolder->id,
            'department_id' => $sales->id,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
            'status' => CompanyDocument::STATUS_APPROVED,
        ], UploadedFile::fake()->createWithContent('child.txt', 'child'), false);

        $orgWord = CompanyWordDocument::create([
            'uuid' => (string) Str::uuid(),
            'title' => 'Org SOP Word',
            'content_html' => '<p>org</p>',
            'owner_id' => $admin->id,
            'department_id' => $sales->id,
            'visibility' => CompanyWordDocument::VISIBILITY_COMPANY,
            'general_access' => DrivePermissionResolver::GENERAL_ORGANIZATION,
            'status' => 'active',
        ]);
        $deptWord = CompanyWordDocument::create([
            'uuid' => (string) Str::uuid(),
            'title' => 'Dept SOP Word',
            'content_html' => '<p>dept</p>',
            'owner_id' => $admin->id,
            'department_id' => $sales->id,
            'visibility' => CompanyWordDocument::VISIBILITY_DEPARTMENT,
            'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
            'status' => 'active',
        ]);

        $orgSheet = CompanyKnowledgeSheet::create([
            'uuid' => (string) Str::uuid(),
            'title' => 'Org Directory Sheet',
            'columns_schema' => [],
            'workbook_data' => json_encode(['id' => 'wb1', 'sheets' => []]),
            'owner_id' => $admin->id,
            'department_id' => $sales->id,
            'visibility' => CompanyKnowledgeSheet::VISIBILITY_COMPANY,
            'general_access' => DrivePermissionResolver::GENERAL_ORGANIZATION,
            'status' => 'active',
        ]);
        $deptSheet = CompanyKnowledgeSheet::create([
            'uuid' => (string) Str::uuid(),
            'title' => 'Dept Targets Sheet',
            'columns_schema' => [],
            'workbook_data' => json_encode(['id' => 'wb2', 'sheets' => []]),
            'owner_id' => $admin->id,
            'department_id' => $sales->id,
            'visibility' => CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT,
            'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
            'status' => 'active',
        ]);

        // Folders: scope=drive returns ONLY org folder; scope=my_department returns dept folder
        $driveFolders = collect($this->actingAs($admin)->getJson('/api/v1/di/folders?scope=drive')->assertOk()->json('data'))->pluck('id')->all();
        $this->assertContains($orgFolder->id, $driveFolders);
        $this->assertNotContains($deptFolder->id, $driveFolders);

        $myDeptFolders = collect($this->actingAs($staff)->getJson('/api/v1/di/folders?scope=my_department')->assertOk()->json('data'))->pluck('id')->all();
        $this->assertContains($deptFolder->id, $myDeptFolders);

        // Documents: scope=drive at root returns ONLY org doc (even for admin!)
        foreach ([$admin, $staff] as $actor) {
            $driveDocs = collect($this->actingAs($actor)->getJson('/api/v1/di/documents?scope=drive&root_only=1')->assertOk()->json('data'))->pluck('uuid')->all();
            $this->assertContains($orgDoc->uuid, $driveDocs);
            $this->assertNotContains($deptDoc->uuid, $driveDocs);

            $driveWords = collect($this->actingAs($actor)->getJson('/api/v1/di/word-docs?scope=drive&root_only=1')->assertOk()->json('data'))->pluck('uuid')->all();
            $this->assertContains($orgWord->uuid, $driveWords);
            $this->assertNotContains($deptWord->uuid, $driveWords);

            $driveSheets = collect($this->actingAs($actor)->getJson('/api/v1/di/sheets?scope=drive&root_only=1')->assertOk()->json('data'))->pluck('uuid')->all();
            $this->assertContains($orgSheet->uuid, $driveSheets);
            $this->assertNotContains($deptSheet->uuid, $driveSheets);
        }

        // Inside an opened folder, viewable child doc still appears
        $folderDocs = collect($this->actingAs($staff)->getJson("/api/v1/di/documents?scope=drive&folder_id={$orgFolder->id}")->assertOk()->json('data'))->pluck('uuid')->all();
        $this->assertContains($childDoc->uuid, $folderDocs);
    }

    public function test_bin_excludes_legacy_editor_docs_and_includes_department_fallback(): void
    {
        $dept = Department::firstOrCreate(['name' => 'DD BinDept ' . uniqid()]);
        $admin = $this->makeUser($dept, ['di.documents.manage', 'di.documents.upload']);
        $owner = $this->makeUser($dept, ['di.documents.upload']);

        // Legacy editor article (soft-deleted) -> MUST be excluded from Drive Bin
        $docTypeId = \App\Models\CompanyDocumentType::firstOrCreate(['name' => 'DD Policy ' . uniqid()])->id;
        $legacyDoc = CompanyDocument::withoutSyncingToSearch(function () use ($owner, $dept, $docTypeId) {
            return CompanyDocument::create([
                'uuid' => (string) Str::uuid(),
                'title' => 'Legacy Library Article',
                'body' => '<p>Old wiki page</p>',
                'company_document_type_id' => $docTypeId,
                'source_type' => CompanyDocument::SOURCE_EDITOR,
                'owner_id' => $owner->id,
                'department_id' => $dept->id,
                'status' => CompanyDocument::STATUS_APPROVED,
                'visibility' => CompanyDocument::VISIBILITY_COMPANY,
            ]);
        });
        CompanyDocument::withoutSyncingToSearch(fn () => $legacyDoc->delete());

        // Real Drive file with null department_id -> MUST appear and fall back to owner's department
        $driveFile = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Deleted Drive File',
            'department_id' => null,
            'status' => CompanyDocument::STATUS_APPROVED,
            'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
        ], UploadedFile::fake()->createWithContent('deleted.txt', 'data'), false);
        CompanyDocument::withoutSyncingToSearch(fn () => $driveFile->delete());

        $bin = collect($this->actingAs($admin)->getJson('/api/v1/di/bin')->assertOk()->json('data'));
        $this->assertFalse($bin->contains(fn ($it) => $it['uuid'] === $legacyDoc->uuid));

        $found = $bin->firstWhere('uuid', $driveFile->uuid);
        $this->assertNotNull($found);
        $this->assertSame($dept->id, (int) $found['department_id']);
        $this->assertSame($dept->name, $found['department_name']);
    }

    public function test_index_page_passes_initial_section_and_folder_from_url(): void
    {
        $dept = Department::firstOrCreate(['name' => 'DD Url ' . uniqid()]);
        $user = $this->makeUser($dept, ['di.documents.upload']);

        $this->actingAs($user)
            ->get('/document-intelligence?section=my_department&folder=42')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('initialSection', 'my_department')
                ->where('initialFolderId', 42)
            );
    }
}
