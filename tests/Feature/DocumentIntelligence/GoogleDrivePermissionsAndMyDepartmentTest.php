<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class GoogleDrivePermissionsAndMyDepartmentTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('documents_private');
        config([
            'onlyoffice.enabled' => true,
            'onlyoffice.url' => 'https://docs.example.test',
            'onlyoffice.jwt_secret' => 'test-secret-key-for-google-drive-perms',
            'onlyoffice.callback_base_url' => 'http://localhost',
            'onlyoffice.storage_disk' => 'documents_private',
        ]);
    }

    private function makeUser(Department $dept, array $perms = [], ?string $roleName = null): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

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

        if ($roleName !== null) {
            $role = Role::findOrCreate($roleName, 'web');
            $user->assignRole($role);
        }

        return $user;
    }

    public function test_my_department_scope_returns_only_active_users_department_folders_in_permission_scope(): void
    {
        $sales = Department::firstOrCreate(['name' => 'GD Sales ' . uniqid()]);
        $hr = Department::firstOrCreate(['name' => 'GD HR ' . uniqid()]);

        $salesOwner = $this->makeUser($sales, ['di.documents.upload']);
        $salesColleague = $this->makeUser($sales, []);
        $hrOwner = $this->makeUser($hr, ['di.documents.upload']);
        $salesAdmin = $this->makeUser($sales, ['di.documents.manage']);

        $folderService = app(DocumentFolderService::class);

        $salesDeptFolder = $folderService->create($salesOwner, [
            'name' => 'Sales Playbooks',
            'department_id' => $sales->id,
            'general_access' => CompanyDocumentFolder::GENERAL_ACCESS_DEPARTMENT,
            'general_access_role' => CompanyDocumentFolder::ROLE_VIEWER,
        ]);

        $salesRestrictedFolder = $folderService->create($salesOwner, [
            'name' => 'Sales Exec Bonus (Restricted)',
            'department_id' => $sales->id,
            'general_access' => CompanyDocumentFolder::GENERAL_ACCESS_RESTRICTED,
        ]);

        $salesSharedRestrictedFolder = $folderService->create($salesOwner, [
            'name' => 'Sales VIP Accounts',
            'department_id' => $sales->id,
            'general_access' => CompanyDocumentFolder::GENERAL_ACCESS_RESTRICTED,
        ]);
        $folderService->syncPermissions($salesSharedRestrictedFolder, [
            'grants' => [
                ['grantee_type' => 'user', 'grantee_id' => $salesColleague->id, 'role' => 'viewer'],
            ],
        ], $salesOwner);

        $hrDeptFolder = $folderService->create($hrOwner, [
            'name' => 'HR Confidential',
            'department_id' => $hr->id,
            'general_access' => CompanyDocumentFolder::GENERAL_ACCESS_ORGANIZATION,
        ]);

        // Colleague in Sales sees ONLY Sales folders they have permission for
        $colleagueIds = collect(
            $this->actingAs($salesColleague)->getJson('/api/v1/di/folders?scope=my_department')->assertOk()->json('data')
        )->pluck('id')->all();

        $this->assertContains($salesDeptFolder->id, $colleagueIds);
        $this->assertContains($salesSharedRestrictedFolder->id, $colleagueIds);
        $this->assertNotContains($salesRestrictedFolder->id, $colleagueIds);
        $this->assertNotContains($hrDeptFolder->id, $colleagueIds);

        // Even a global manager only gets their OWN department in scope=my_department
        $adminIds = collect(
            $this->actingAs($salesAdmin)->getJson('/api/v1/di/folders?scope=my_department')->assertOk()->json('data')
        )->pluck('id')->all();

        $this->assertContains($salesDeptFolder->id, $adminIds);
        $this->assertContains($salesRestrictedFolder->id, $adminIds);
        $this->assertNotContains($hrDeptFolder->id, $adminIds);
    }

    public function test_people_and_groups_roles_viewer_commenter_editor_and_onlyoffice_comment_mode(): void
    {
        $eng = Department::firstOrCreate(['name' => 'GD Eng ' . uniqid()]);
        $ops = Department::firstOrCreate(['name' => 'GD Ops ' . uniqid()]);
        $roleName = 'reviewers_' . uniqid();

        $owner = $this->makeUser($eng, ['di.documents.upload']);
        $viewer = $this->makeUser($ops, []);
        $commenter = $this->makeUser($ops, [], $roleName);
        $editor = $this->makeUser($ops, ['di.documents.upload']);
        $reviewerRole = Role::findOrCreate($roleName, 'web');

        $folder = app(DocumentFolderService::class)->create($owner, [
            'name' => 'Product Specs',
            'department_id' => $eng->id,
            'general_access' => 'restricted',
        ]);

        // Share folder with User (Viewer), Role Group (Commenter), and User (Editor)
        $this->actingAs($owner)->putJson("/api/v1/di/folders/{$folder->id}/permissions", [
            'general_access' => 'restricted',
            'grants' => [
                ['grantee_type' => 'user', 'grantee_id' => $viewer->id, 'role' => 'viewer'],
                ['grantee_type' => 'role', 'grantee_id' => $reviewerRole->id, 'role' => 'commenter'],
                ['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor'],
            ],
        ])->assertOk();

        // Create a Word document inside the folder (inherits permissions!)
        $wordRes = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'API Architecture Spec',
            'folder_id' => $folder->id,
            'general_access' => 'restricted',
        ])->assertCreated();
        $wordUuid = $wordRes->json('data.uuid');

        // Viewer: can view, CANNOT comment (403), CANNOT edit (403)
        $this->actingAs($viewer)->getJson("/api/v1/di/word-docs/{$wordUuid}")->assertOk();
        $this->actingAs($viewer)->postJson("/api/v1/di/comments/word/{$wordUuid}", ['body' => 'Nope'])->assertForbidden();
        $this->actingAs($viewer)->putJson("/api/v1/di/word-docs/{$wordUuid}/autosave", ['title' => 'Hack'])->assertForbidden();

        // Commenter (via Role Group): can view, CAN comment (201), CANNOT edit (403), gets OnlyOffice comment-only mode
        $this->actingAs($commenter)->getJson("/api/v1/di/word-docs/{$wordUuid}")->assertOk();
        $commentRes = $this->actingAs($commenter)->postJson("/api/v1/di/comments/word/{$wordUuid}", ['body' => 'Please clarify rate limits.'])->assertCreated();
        $commentId = $commentRes->json('data.id');
        $this->actingAs($commenter)->patchJson("/api/v1/di/comments/{$commentId}/resolve")->assertOk();
        $this->actingAs($commenter)->putJson("/api/v1/di/word-docs/{$wordUuid}/autosave", ['title' => 'Hack'])->assertForbidden();

        $ooCommentConfig = $this->actingAs($commenter)->getJson("/api/v1/di/onlyoffice/word/{$wordUuid}/config")->assertOk();
        $ooCommentConfig->assertJsonPath('config.document.permissions.edit', false)
            ->assertJsonPath('config.document.permissions.comment', true)
            ->assertJsonPath('config.editorConfig.mode', 'edit');

        // Editor: can view, comment, edit Word doc, AND create a subfolder inside the Editor folder
        $this->actingAs($editor)->putJson("/api/v1/di/word-docs/{$wordUuid}/autosave", ['title' => 'API Architecture Spec v2'])->assertOk();
        $this->actingAs($editor)->postJson('/api/v1/di/folders', [
            'name' => 'Nested Specs',
            'parent_id' => $folder->id,
        ])->assertCreated();

        // Viewer CANNOT create subfolder inside Viewer folder
        $viewerWithUpload = $this->makeUser($ops, ['di.documents.upload']);
        $this->actingAs($owner)->putJson("/api/v1/di/folders/{$folder->id}/permissions", [
            'general_access' => 'restricted',
            'grants' => [
                ['grantee_type' => 'user', 'grantee_id' => $viewerWithUpload->id, 'role' => 'viewer'],
            ],
        ])->assertOk();
        $this->actingAs($viewerWithUpload)->postJson('/api/v1/di/folders', [
            'name' => 'Unauthorized Subfolder',
            'parent_id' => $folder->id,
        ])->assertForbidden();
    }

    public function test_general_access_anyone_with_link_vs_restricted(): void
    {
        $dept = Department::firstOrCreate(['name' => 'GD Link ' . uniqid()]);
        $owner = $this->makeUser($dept, ['di.documents.upload']);

        $publicDoc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Public Release Notes',
            'department_id' => $dept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'general_access' => CompanyDocument::GENERAL_ACCESS_ANYONE_WITH_LINK,
            'general_access_role' => CompanyDocument::ROLE_VIEWER,
        ], UploadedFile::fake()->createWithContent('release.txt', 'Version 2.0 release notes'), false);

        $restrictedDoc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Internal Audit Secret',
            'department_id' => $dept->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'general_access' => CompanyDocument::GENERAL_ACCESS_RESTRICTED,
        ], UploadedFile::fake()->createWithContent('audit.txt', 'Top secret'), false);

        // Unauthenticated guest CAN view & download Anyone with the link file
        $this->get("/drive/share/{$publicDoc->share_token}")->assertOk();
        $this->get("/drive/share/{$publicDoc->share_token}/download")->assertOk();

        // Unauthenticated guest is BLOCKED (403) on Restricted file
        $this->get("/drive/share/{$restrictedDoc->share_token}")->assertForbidden();
        $this->get("/drive/share/{$restrictedDoc->share_token}/download")->assertForbidden();
    }

    public function test_inheritance_limited_access_and_explicit_override_over_access_removed_list(): void
    {
        $eng = Department::firstOrCreate(['name' => 'GD Inherit Eng ' . uniqid()]);
        $other = Department::firstOrCreate(['name' => 'GD Inherit Other ' . uniqid()]);

        $owner = $this->makeUser($eng, ['di.documents.upload']);
        $alice = $this->makeUser($eng, []);
        $bob = $this->makeUser($other, []);

        $folderService = app(DocumentFolderService::class);
        $resolver = app(DrivePermissionResolver::class);

        // 1. Parent folder shared with Alice (viewer) and Bob (viewer)
        $parent = $folderService->create($owner, [
            'name' => 'Parent Project',
            'department_id' => $eng->id,
            'general_access' => 'restricted',
        ]);
        $folderService->syncPermissions($parent, [
            'grants' => [
                ['grantee_type' => 'user', 'grantee_id' => $alice->id, 'role' => 'viewer'],
                ['grantee_type' => 'user', 'grantee_id' => $bob->id, 'role' => 'viewer'],
            ],
        ], $owner);

        // 2. Child subfolder inherits Alice & Bob
        $child = $folderService->create($owner, [
            'name' => 'Subfolder Finance',
            'parent_id' => $parent->id,
            'department_id' => $eng->id,
            'general_access' => 'restricted',
        ]);
        $nestedDoc = app(DocumentService::class)->createFileDocument($owner, [
            'title' => 'Budget Q4',
            'folder_id' => $child->id,
            'department_id' => $eng->id,
            'status' => CompanyDocument::STATUS_APPROVED,
            'general_access' => 'restricted',
        ], UploadedFile::fake()->createWithContent('budget.txt', 'Q4 budget figures'), false);

        $this->assertTrue($resolver->resolveForUser($alice, $child, 'folder')['can_view']);
        $this->assertTrue($resolver->resolveForUser($bob, $nestedDoc, 'document')['can_view']);

        // 3. Add Bob to child's access_removals (no override) -> Bob loses access to child AND nestedDoc
        $folderService->syncPermissions($child, [
            'general_access' => 'restricted',
            'limited_access' => false,
            'grants' => [],
            'access_removals' => [
                ['grantee_type' => 'user', 'grantee_id' => $bob->id],
            ],
        ], $owner);

        $this->assertFalse($resolver->resolveForUser($bob, $child, 'folder')['can_view']);
        $this->assertFalse($resolver->resolveForUser($bob, $nestedDoc, 'document')['can_view']);
        $this->assertTrue($resolver->resolveForUser($alice, $child, 'folder')['can_view']);

        // 4. Add Alice to child's access_removals BUT grant Alice's Department group explicitly in People with access!
        // Google Drive rule: explicit group membership overrides Access removed list!
        $folderService->syncPermissions($child, [
            'general_access' => 'restricted',
            'limited_access' => false,
            'grants' => [
                ['grantee_type' => 'department', 'grantee_id' => $eng->id, 'role' => 'commenter'],
            ],
            'access_removals' => [
                ['grantee_type' => 'user', 'grantee_id' => $alice->id],
                ['grantee_type' => 'user', 'grantee_id' => $bob->id],
            ],
        ], $owner);

        $aliceAccess = $resolver->resolveForUser($alice, $child, 'folder');
        $this->assertTrue($aliceAccess['can_view']);
        $this->assertTrue($aliceAccess['can_comment']);

        // API inspect endpoint surfaces `still_has_access_via` warning for Alice
        $inspectRes = $this->actingAs($owner)->getJson("/api/v1/di/folders/{$child->id}")->assertOk();
        $removals = collect($inspectRes->json('data.permission_state.access_removals'));
        $aliceRemoval = $removals->firstWhere('grantee_id', $alice->id);
        $this->assertNotNull($aliceRemoval);
        $this->assertNotEmpty($aliceRemoval['still_has_access_via']);
        $this->assertStringContainsString('Department group', implode(' ', $aliceRemoval['still_has_access_via']));

        // 5. Turn on limited_access = true AND set General Access = 'organization' (Viewer)
        // General Access overrides limited_access so Bob regains view access!
        $folderService->syncPermissions($child, [
            'general_access' => 'organization',
            'general_access_role' => 'viewer',
            'limited_access' => true,
            'grants' => [],
            'access_removals' => [
                ['grantee_type' => 'user', 'grantee_id' => $bob->id],
            ],
        ], $owner);

        $this->assertTrue($resolver->resolveForUser($bob, $child, 'folder')['can_view']);
        $inspectOrg = $this->actingAs($owner)->getJson("/api/v1/di/folders/{$child->id}")->assertOk();
        $bobRemoval = collect($inspectOrg->json('data.permission_state.access_removals'))->firstWhere('grantee_id', $bob->id);
        $this->assertNotEmpty($bobRemoval['still_has_access_via']);
        $this->assertStringContainsString('Your Organization', implode(' ', $bobRemoval['still_has_access_via']));
    }
}
