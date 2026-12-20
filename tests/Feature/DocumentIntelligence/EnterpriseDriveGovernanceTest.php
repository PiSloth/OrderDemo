<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDriveAccessRequest;
use App\Models\DocumentIntelligence\CompanyDriveAuditLog;
use App\Models\DocumentIntelligence\CompanyDrivePolicyRule;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Position;
use App\Models\User;
use App\Services\Notifications\NotificationAggregatorService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class EnterpriseDriveGovernanceTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('documents_private');
        DrivePolicyService::flushCache();
        app(DrivePermissionResolver::class)->flushCache();
        config([
            'onlyoffice.enabled' => true,
            'onlyoffice.url' => 'https://docs.example.test',
            'onlyoffice.jwt_secret' => 'test-secret-key-for-enterprise-governance',
            'onlyoffice.callback_base_url' => 'http://localhost',
            'onlyoffice.storage_disk' => 'documents_private',
        ]);
    }

    private function makeUser(Department $dept, ?Branch $branch = null, array $perms = [], array $attrs = []): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch ??= Branch::firstOrCreate(['name' => 'Main Branch ' . uniqid()]);

        $user = User::factory()->create(array_merge([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $dept->id,
            'password' => Hash::make('secret123'),
            'suspended' => false,
        ], $attrs));

        foreach ($perms as $perm) {
            Permission::findOrCreate($perm, 'web');
            $user->givePermissionTo($perm);
        }

        return $user;
    }

    private function makeWord(User $owner, Department $dept, array $attrs = []): CompanyWordDocument
    {
        return CompanyWordDocument::create(array_merge([
            'uuid' => (string) Str::uuid(),
            'title' => 'Gov Word ' . uniqid(),
            'content_html' => '<p>Governance test body.</p>',
            'owner_id' => $owner->id,
            'department_id' => $dept->id,
            'visibility' => CompanyWordDocument::VISIBILITY_RESTRICTED,
            'general_access' => DrivePermissionResolver::GENERAL_RESTRICTED,
            'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
            'status' => 'active',
        ], $attrs));
    }

    public function test_expiring_grants_revoke_access_automatically_after_expiry(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov Exp ' . uniqid()]);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);
        $activeUser = $this->makeUser($dept);
        $expiredUser = $this->makeUser($dept);

        $word = $this->makeWord($owner, $dept);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'grants' => [
                    [
                        'grantee_type' => 'user',
                        'grantee_id' => $activeUser->id,
                        'role' => 'viewer',
                        'expires_at' => now()->addDays(5)->toISOString(),
                    ],
                    [
                        'grantee_type' => 'user',
                        'grantee_id' => $expiredUser->id,
                        'role' => 'viewer',
                        'expires_at' => now()->subMinute()->toISOString(),
                    ],
                ],
            ])
            ->assertOk();

        $this->actingAs($activeUser)->getJson("/api/v1/di/word-docs/{$word->uuid}")->assertOk();
        $this->actingAs($expiredUser)->getJson("/api/v1/di/word-docs/{$word->uuid}")->assertForbidden();
    }

    public function test_hardened_share_link_passcode_max_views_max_downloads_expiry_and_rotation(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov Link ' . uniqid()]);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);

        $doc = app(DocumentService::class)->createFileDocument(
            $owner,
            [
                'title' => 'Hardened PDF',
                'department_id' => $dept->id,
                'status' => CompanyDocument::STATUS_APPROVED,
            ],
            UploadedFile::fake()->createWithContent('hardened.pdf', '%PDF-1.4 content'),
            false
        );

        $this->actingAs($owner)
            ->putJson("/api/v1/di/documents/{$doc->uuid}/permissions", [
                'general_access' => DrivePermissionResolver::GENERAL_ANYONE_WITH_LINK,
                'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
                'share_link_passcode' => 'PIN987',
                'share_link_max_views' => 2,
                'share_link_max_downloads' => 1,
                'share_link_expires_at' => now()->addDays(3)->toISOString(),
                'grants' => [],
            ])
            ->assertOk();

        $oldToken = $doc->fresh()->share_token;
        auth()->forgetGuards();

        // Guest sees passcode gate until unlocked
        $this->get("/drive/share/{$oldToken}")->assertOk()
            ->assertInertia(fn ($page) => $page->where('requiresPasscode', true));

        // Wrong passcode fails
        $this->postJson("/drive/share/{$oldToken}/unlock", ['passcode' => 'WRONG'])->assertStatus(422);

        // Right passcode unlocks
        $this->postJson("/drive/share/{$oldToken}/unlock", ['passcode' => 'PIN987'])->assertOk();

        // Visit 1 & 2 succeed; Visit 3 blocked by max_views
        $this->get("/drive/share/{$oldToken}")->assertOk()
            ->assertInertia(fn ($page) => $page->where('requiresPasscode', false));
        $this->get("/drive/share/{$oldToken}")->assertOk();
        $this->get("/drive/share/{$oldToken}")->assertForbidden();

        // Reset views and test max downloads = 1
        \Illuminate\Support\Facades\DB::table('company_documents')->where('id', $doc->id)->update(['share_link_views_count' => 0]);
        $this->get("/drive/share/{$oldToken}/download")->assertOk();
        $this->get("/drive/share/{$oldToken}/download")->assertForbidden();

        // Rotate link invalidates old token & resets counters
        $rotate = $this->actingAs($owner)
            ->postJson("/api/v1/di/governance/document/{$doc->uuid}/rotate-link")
            ->assertOk();
        $newToken = $rotate->json('data.share_token');
        $this->assertNotSame($oldToken, $newToken);
        $this->assertSame(0, (int) $doc->fresh()->share_link_views_count);
        $this->assertSame(0, (int) $doc->fresh()->share_link_downloads_count);

        // Expired link blocks guest
        \Illuminate\Support\Facades\DB::table('company_documents')->where('id', $doc->id)->update(['share_link_expires_at' => now()->subMinute()]);
        auth()->forgetGuards();
        $this->get("/drive/share/{$newToken}")->assertForbidden();
    }

    public function test_branch_and_ip_cidr_restrictions_block_unauthorized_viewers(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov Geo ' . uniqid()]);
        $hq = Branch::firstOrCreate(['name' => 'HQ Branch ' . uniqid()]);
        $otherBranch = Branch::firstOrCreate(['name' => 'Remote Branch ' . uniqid()]);

        $owner = $this->makeUser($dept, $hq, ['di.documents.upload']);
        $hqUser = $this->makeUser($dept, $hq);
        $remoteUser = $this->makeUser($dept, $otherBranch);

        $word = $this->makeWord($owner, $dept);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
                'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
                'allowed_branch_ids' => [$hq->id],
                'allowed_ip_cidrs' => ['10.20.0.0/16'],
                'grants' => [],
            ])
            ->assertOk();

        // Remote branch user denied even from allowed IP
        $this->actingAs($remoteUser)
            ->withServerVariables(['REMOTE_ADDR' => '10.20.1.5'])
            ->getJson("/api/v1/di/word-docs/{$word->uuid}")
            ->assertForbidden();

        // HQ user from disallowed IP denied
        $this->actingAs($hqUser)
            ->withServerVariables(['REMOTE_ADDR' => '192.168.1.9'])
            ->getJson("/api/v1/di/word-docs/{$word->uuid}")
            ->assertForbidden();

        // HQ user from allowed IP permitted
        $this->actingAs($hqUser)
            ->withServerVariables(['REMOTE_ADDR' => '10.20.5.42'])
            ->getJson("/api/v1/di/word-docs/{$word->uuid}")
            ->assertOk();

        // Owner always bypasses branch/IP restrictions
        $this->actingAs($owner)
            ->withServerVariables(['REMOTE_ADDR' => '203.0.113.5'])
            ->getJson("/api/v1/di/word-docs/{$word->uuid}")
            ->assertOk();
    }

    public function test_editors_can_share_delegation_lock(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov ShareLock ' . uniqid()]);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);
        $editor = $this->makeUser($dept, null, ['di.documents.upload']);
        $other = $this->makeUser($dept);

        $word = $this->makeWord($owner, $dept);

        // Default editors_can_share = false -> editor gets 403
        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'editors_can_share' => false,
                'grants' => [['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor']],
            ])
            ->assertOk();

        $this->actingAs($editor)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'grants' => [
                    ['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor'],
                    ['grantee_type' => 'user', 'grantee_id' => $other->id, 'role' => 'viewer'],
                ],
            ])
            ->assertForbidden();

        // Turn editors_can_share = true -> editor can now share
        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'editors_can_share' => true,
                'grants' => [['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor']],
            ])
            ->assertOk();

        $this->actingAs($editor)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'grants' => [
                    ['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor'],
                    ['grantee_type' => 'user', 'grantee_id' => $other->id, 'role' => 'viewer'],
                ],
            ])
            ->assertOk();

        $this->actingAs($other)->getJson("/api/v1/di/word-docs/{$word->uuid}")->assertOk();
    }

    public function test_access_request_workflow_integrates_with_notification_center_and_grants_access(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov Req ' . uniqid()]);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);
        $requester = $this->makeUser($dept);

        $word = $this->makeWord($owner, $dept);

        $this->actingAs($requester)->getJson("/api/v1/di/word-docs/{$word->uuid}")->assertForbidden();

        $reqRes = $this->actingAs($requester)
            ->postJson('/api/v1/di/access-requests', [
                'item_type' => 'word',
                'item_identifier' => $word->uuid,
                'requested_role' => 'viewer',
                'message' => 'Need to review for Q4 audit',
            ])
            ->assertCreated();

        $reqId = $reqRes->json('data.id');

        // Shows up in NotificationAggregatorService for the owner
        $feed = app(NotificationAggregatorService::class)->getFeed($owner, ['module' => 'drive']);
        $this->assertGreaterThanOrEqual(1, $feed['meta']['total']);
        $this->assertTrue(collect($feed['items'])->contains(fn ($it) => ($it['subject']['request_id'] ?? null) === $reqId));

        // Owner approves with viewer role + expiry
        $this->actingAs($owner)
            ->postJson("/api/v1/di/access-requests/{$reqId}/approve", [
                'role' => 'viewer',
                'expires_at' => now()->addDays(7)->toISOString(),
            ])
            ->assertOk();

        $this->assertSame(CompanyDriveAccessRequest::STATUS_APPROVED, CompanyDriveAccessRequest::find($reqId)->status);
        $this->actingAs($requester)->getJson("/api/v1/di/word-docs/{$word->uuid}")->assertOk();
    }

    public function test_strictly_confidential_label_cascades_enforces_watermark_and_requires_reauth(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov Conf ' . uniqid()]);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);
        $editor = $this->makeUser($dept, null, ['di.documents.upload']);

        $folder = app(DocumentFolderService::class)->create($owner, [
            'name' => 'Board Vault',
            'department_id' => $dept->id,
            'general_access' => DrivePermissionResolver::GENERAL_RESTRICTED,
        ]);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/folders/{$folder->id}/permissions", [
                'sensitivity_label' => 'strictly_confidential',
                'grants' => [['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor']],
            ])
            ->assertOk();

        $word = $this->makeWord($owner, $dept, ['folder_id' => $folder->id]);

        // Public link cannot be enabled on confidential/strictly confidential item
        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => DrivePermissionResolver::GENERAL_ANYONE_WITH_LINK,
                'grants' => [],
            ])
            ->assertStatus(422);

        $access = app(DrivePermissionResolver::class)->resolveForUser($editor, $word->fresh(), DrivePermissionResolver::TYPE_WORD);
        $this->assertSame('strictly_confidential', $access['sensitivity_label']);
        $this->assertTrue($access['watermark_enabled']);
        $this->assertTrue($access['require_reauth']);
        $this->assertFalse($access['can_download']);
        $this->assertFalse($access['can_export']);
        $this->assertFalse($access['can_print']);
        $this->assertFalse($access['can_copy']);
        $this->assertFalse($access['can_summarize']);

        // Re-auth required (423) until password confirmed
        $this->actingAs($editor)
            ->getJson("/api/v1/di/word-docs/{$word->uuid}")
            ->assertStatus(423)
            ->assertJsonPath('requires_reauth', true);

        $this->actingAs($editor)
            ->postJson('/api/v1/di/governance/reauth', ['password' => 'secret123'])
            ->assertOk();

        $this->actingAs($editor)
            ->getJson("/api/v1/di/word-docs/{$word->uuid}")
            ->assertOk()
            ->assertJsonPath('data.watermark.enabled', true);
    }

    public function test_file_lock_freezes_edits_and_forces_onlyoffice_view_mode(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov Lock ' . uniqid()]);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);
        $editor = $this->makeUser($dept, null, ['di.documents.upload']);

        $word = $this->makeWord($owner, $dept);
        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'grants' => [['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor']],
            ])
            ->assertOk();

        // Lock item
        $this->actingAs($owner)
            ->postJson("/api/v1/di/governance/word/{$word->uuid}/lock", [
                'is_locked' => true,
                'lock_reason' => 'Signed Contract v1',
            ])
            ->assertOk();

        // AutoSave returns 423 Locked
        $this->actingAs($editor)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/autosave", ['content_html' => '<p>Tampered</p>'])
            ->assertStatus(423);

        // OnlyOffice opens in view mode even for editor
        $this->actingAs($editor)
            ->getJson("/api/v1/di/onlyoffice/word/{$word->uuid}/config")
            ->assertOk()
            ->assertJsonPath('config.editorConfig.mode', 'view');

        // Unlock restores editing
        $this->actingAs($owner)
            ->postJson("/api/v1/di/governance/word/{$word->uuid}/lock", ['is_locked' => false])
            ->assertOk();

        $this->actingAs($editor)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/autosave", ['content_html' => '<p>Updated</p>'])
            ->assertOk();
    }

    public function test_admin_policy_ceilings_override_owner_and_block_public_links(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Gov HR ' . uniqid()]);
        $admin = $this->makeUser($dept, null, ['di.documents.manage']);
        $owner = $this->makeUser($dept, null, ['di.documents.upload']);
        $viewer = $this->makeUser($dept);

        $this->actingAs($admin)
            ->putJson('/api/v1/di/admin/policies', [
                'scope_type' => 'department',
                'department_id' => $dept->id,
                'block_anyone_with_link' => true,
                'disable_viewer_print' => true,
                'enforce_watermark' => true,
                'max_public_link_days' => 14,
            ])
            ->assertOk();

        $word = $this->makeWord($owner, $dept);

        // Owner cannot enable Anyone with the link
        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => DrivePermissionResolver::GENERAL_ANYONE_WITH_LINK,
                'grants' => [],
            ])
            ->assertStatus(422);

        // Even with allow_print=true on owner settings, policy overrides viewer
        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'security_controls' => ['allow_print' => true],
                'grants' => [['grantee_type' => 'user', 'grantee_id' => $viewer->id, 'role' => 'viewer']],
            ])
            ->assertOk();

        $access = app(DrivePermissionResolver::class)->resolveForUser($viewer, $word->fresh(), DrivePermissionResolver::TYPE_WORD);
        $this->assertFalse($access['can_print']);
        $this->assertTrue($access['watermark_enabled']);
    }

    public function test_audit_trail_client_events_csv_export_and_offboarding_transfer(): void
    {
        $oldDept = Department::firstOrCreate(['name' => 'Gov Old ' . uniqid()]);
        $newDept = Department::firstOrCreate(['name' => 'Gov New ' . uniqid()]);
        $admin = $this->makeUser($newDept, null, ['di.documents.manage']);
        $suspendedOwner = $this->makeUser($oldDept, null, ['di.documents.upload'], ['suspended' => true]);
        $targetManager = $this->makeUser($oldDept, null, ['di.documents.upload']);

        $word = $this->makeWord($suspendedOwner, $oldDept);

        // Client event audit
        $this->actingAs($admin)
            ->postJson('/api/v1/di/audit/client-event', [
                'event' => 'copy_blocked',
                'item_type' => 'word',
                'item_identifier' => $word->uuid,
            ])
            ->assertOk();

        $this->actingAs($admin)->getJson("/api/v1/di/word-docs/{$word->uuid}")->assertOk();

        // Item security log shows view & copy_blocked
        $itemLogs = collect($this->actingAs($admin)->getJson("/api/v1/di/audit/word/{$word->uuid}")->assertOk()->json('data'));
        $this->assertTrue($itemLogs->contains(fn ($l) => $l['event'] === 'copy_blocked' && $l['status'] === 'blocked'));
        $this->assertTrue($itemLogs->contains(fn ($l) => $l['event'] === 'view'));

        // Admin audit CSV export
        $this->actingAs($admin)->get('/api/v1/di/admin/audit/export')
            ->assertOk()
            ->assertHeader('Content-Type', 'text/csv; charset=UTF-8');

        // Offboarding report flags suspended owner
        $flagged = collect($this->actingAs($admin)->getJson('/api/v1/di/admin/offboarding/flagged')->assertOk()->json('data'));
        $entry = $flagged->firstWhere('user_id', $suspendedOwner->id);
        $this->assertNotNull($entry);
        $this->assertTrue($entry['is_suspended']);
        $this->assertGreaterThanOrEqual(1, $entry['counts']['word_docs']);

        // Bulk ownership transfer
        $this->actingAs($admin)
            ->postJson('/api/v1/di/admin/offboarding/transfer', [
                'from_user_id' => $suspendedOwner->id,
                'to_user_id' => $targetManager->id,
            ])
            ->assertOk()
            ->assertJsonPath('data.word_docs', 1);

        $this->assertSame($targetManager->id, (int) $word->fresh()->owner_id);
        $this->assertTrue(CompanyDriveAuditLog::where('event', 'ownership_transferred')->exists());
    }
}
