<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Ingestion\EmbeddingService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\DocumentIntelligence\Retrieval\HybridSearchService;
use App\Models\Branch;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentChunk;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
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

class GranularActionControlsTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('documents_private');
        config([
            'onlyoffice.enabled' => true,
            'onlyoffice.url' => 'https://docs.example.test',
            'onlyoffice.jwt_secret' => 'test-secret-key-for-granular-controls',
            'onlyoffice.callback_base_url' => 'http://localhost',
            'onlyoffice.storage_disk' => 'documents_private',
        ]);
    }

    private function makeUser(Department $dept, array $perms = []): User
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

        return $user;
    }

    private function createWordDoc(User $owner, Department $dept, array $attrs = []): CompanyWordDocument
    {
        return CompanyWordDocument::create(array_merge([
            'uuid' => (string) Str::uuid(),
            'title' => 'Granular Word ' . uniqid(),
            'content_html' => '<p>Confidential handbook contents.</p>',
            'owner_id' => $owner->id,
            'department_id' => $dept->id,
            'visibility' => CompanyWordDocument::VISIBILITY_RESTRICTED,
            'general_access' => DrivePermissionResolver::GENERAL_RESTRICTED,
            'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
            'status' => 'active',
        ], $attrs));
    }

    private function createSheet(User $owner, Department $dept, array $attrs = []): CompanyKnowledgeSheet
    {
        return CompanyKnowledgeSheet::create(array_merge([
            'uuid' => (string) Str::uuid(),
            'title' => 'Granular Sheet ' . uniqid(),
            'columns_schema' => [],
            'workbook_data' => json_encode([
                'id' => 'wb-1',
                'name' => 'Sheet1',
                'sheetOrder' => ['s1'],
                'sheets' => [
                    's1' => [
                        'id' => 's1',
                        'name' => 'Sheet1',
                        'cellData' => ['0' => ['0' => ['v' => 'Revenue']]],
                    ],
                ],
            ]),
            'owner_id' => $owner->id,
            'department_id' => $dept->id,
            'visibility' => CompanyKnowledgeSheet::VISIBILITY_RESTRICTED,
            'general_access' => DrivePermissionResolver::GENERAL_RESTRICTED,
            'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
            'status' => 'active',
        ], $attrs));
    }

    public function test_independent_onlyoffice_flags_disable_export_print_copy_chat_without_blocking_view(): void
    {
        $dept = Department::firstOrCreate(['name' => 'GC Dept ' . uniqid()]);
        $owner = $this->makeUser($dept, ['di.documents.upload']);
        $viewer = $this->makeUser($dept, []);

        $word = $this->createWordDoc($owner, $dept);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'security_controls' => [
                    'allow_download' => true,
                    'allow_export' => false,
                    'allow_print' => false,
                    'allow_copy' => false,
                    'allow_chat' => false,
                ],
                'grants' => [
                    ['grantee_type' => 'user', 'grantee_id' => $viewer->id, 'role' => 'viewer'],
                ],
            ])
            ->assertOk();

        $res = $this->actingAs($viewer)
            ->getJson("/api/v1/di/onlyoffice/word/{$word->uuid}/config")
            ->assertOk();

        $permissions = $res->json('config.document.permissions');
        $this->assertFalse($permissions['download']);
        $this->assertFalse($permissions['print']);
        $this->assertFalse($permissions['copy']);
        $this->assertFalse($permissions['chat']);
        $this->assertFalse($permissions['edit']);
        $this->assertSame('view', $res->json('config.editorConfig.mode'));
    }

    public function test_viewer_with_review_or_fill_forms_override_opens_onlyoffice_in_edit_mode_without_edit_permission(): void
    {
        $dept = Department::firstOrCreate(['name' => 'GC Review ' . uniqid()]);
        $owner = $this->makeUser($dept, ['di.documents.upload']);
        $reviewer = $this->makeUser($dept, []);
        $filler = $this->makeUser($dept, []);

        $word = $this->createWordDoc($owner, $dept);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'grants' => [
                    [
                        'grantee_type' => 'user',
                        'grantee_id' => $reviewer->id,
                        'role' => 'viewer',
                        'action_permissions' => [
                            'can_review' => true,
                            'can_fill_forms' => false,
                        ],
                    ],
                    [
                        'grantee_type' => 'user',
                        'grantee_id' => $filler->id,
                        'role' => 'viewer',
                        'action_permissions' => [
                            'can_review' => false,
                            'can_fill_forms' => true,
                        ],
                    ],
                ],
            ])
            ->assertOk();

        $revCfg = $this->actingAs($reviewer)
            ->getJson("/api/v1/di/onlyoffice/word/{$word->uuid}/config")
            ->assertOk();
        $this->assertTrue($revCfg->json('config.document.permissions.review'));
        $this->assertFalse($revCfg->json('config.document.permissions.edit'));
        $this->assertSame('edit', $revCfg->json('config.editorConfig.mode'));

        $fillCfg = $this->actingAs($filler)
            ->getJson("/api/v1/di/onlyoffice/word/{$word->uuid}/config")
            ->assertOk();
        $this->assertTrue($fillCfg->json('config.document.permissions.fillForms'));
        $this->assertFalse($fillCfg->json('config.document.permissions.edit'));
        $this->assertSame('edit', $fillCfg->json('config.editorConfig.mode'));
    }

    public function test_folder_security_controls_inherit_to_children_block_actions_and_rag_and_allow_per_user_override(): void
    {
        $dept = Department::firstOrCreate(['name' => 'GC Inherit ' . uniqid()]);
        $owner = $this->makeUser($dept, ['di.documents.upload']);
        $member = $this->makeUser($dept, ['di.documents.upload']);
        $vip = $this->makeUser($dept, ['di.documents.upload']);

        $folder = app(DocumentFolderService::class)->create($owner, [
            'name' => 'Locked Policy Folder',
            'department_id' => $dept->id,
            'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
            'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
            'security_controls' => [
                'allow_download' => true,
                'allow_export' => false,
                'allow_print' => false,
                'allow_copy' => false,
                'allow_duplicate' => false,
                'allow_ai_summarize' => false,
            ],
        ]);

        // Uploaded document inside the locked folder (approved + AI indexed chunk)
        $doc = app(DocumentService::class)->createFileDocument(
            $owner,
            [
                'title' => 'Quarterly Secret Policy ' . uniqid(),
                'folder_id' => $folder->id,
                'department_id' => $dept->id,
                'visibility' => CompanyDocument::VISIBILITY_DEPARTMENT,
                'status' => CompanyDocument::STATUS_APPROVED,
                'ai_enabled' => true,
            ],
            UploadedFile::fake()->createWithContent('policy.xlsx', 'dummy-xlsx-content'),
            false
        );
        $revision = $doc->currentRevision;
        $revision->forceFill([
            'status' => CompanyDocument::STATUS_APPROVED,
            'indexing_status' => CompanyDocumentRevision::INDEXING_COMPLETED,
        ])->save();

        $uniqueToken = 'XQZGRANULAR991';
        CompanyDocumentChunk::create([
            'company_document_id' => $doc->id,
            'company_document_revision_id' => $revision->id,
            'chunk_index' => 0,
            'content' => "Sensitive quarterly bonus formula {$uniqueToken} inside restricted folder.",
            'token_estimate' => 10,
            'content_hash' => sha1($uniqueToken),
        ]);

        $sheet = $this->createSheet($owner, $dept, [
            'folder_id' => $folder->id,
            'visibility' => CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT,
            'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
            'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
        ]);

        $word = $this->createWordDoc($owner, $dept, [
            'folder_id' => $folder->id,
            'visibility' => CompanyWordDocument::VISIBILITY_DEPARTMENT,
            'general_access' => DrivePermissionResolver::GENERAL_DEPARTMENT,
            'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
        ]);

        // Member is blocked by inherited controls
        $this->actingAs($member)
            ->postJson("/api/v1/di/documents/{$doc->uuid}/open-as-live")
            ->assertForbidden();

        $this->actingAs($member)
            ->getJson("/api/v1/di/sheets/{$sheet->uuid}/export-csv")
            ->assertForbidden();

        $this->actingAs($member)
            ->getJson("/api/v1/di/sheets/{$sheet->uuid}/export-xlsx")
            ->assertForbidden();

        $this->actingAs($member)
            ->getJson("/api/v1/di/word-docs/{$word->uuid}/export-docx")
            ->assertForbidden();

        $this->assertFalse(app(DocumentPermissionService::class)->canSummarize($member, $doc->fresh()));

        // Mock EmbeddingService so HybridSearchService runs keyword search deterministically
        $embeddingMock = $this->createMock(EmbeddingService::class);
        $embeddingMock->method('embed')->willThrowException(new \RuntimeException('no-embed'));
        $this->app->instance(EmbeddingService::class, $embeddingMock);

        $hits = app(HybridSearchService::class)->search($member, $uniqueToken, [], 10);
        $this->assertEmpty($hits, 'AI-blocked document must be excluded from HybridSearchService RAG results.');

        // Grant VIP an explicit per-user override on the child doc & sheet
        $this->actingAs($owner)
            ->putJson("/api/v1/di/documents/{$doc->uuid}/permissions", [
                'general_access' => 'department',
                'general_access_role' => 'viewer',
                'grants' => [
                    [
                        'grantee_type' => 'user',
                        'grantee_id' => $vip->id,
                        'role' => 'viewer',
                        'action_permissions' => [
                            'can_print' => true,
                            'can_export' => true,
                        ],
                    ],
                ],
            ])
            ->assertOk();

        $this->actingAs($owner)
            ->putJson("/api/v1/di/sheets/{$sheet->uuid}/permissions", [
                'general_access' => 'department',
                'general_access_role' => 'viewer',
                'grants' => [
                    [
                        'grantee_type' => 'user',
                        'grantee_id' => $vip->id,
                        'role' => 'viewer',
                        'action_permissions' => [
                            'can_print' => true,
                            'can_export' => true,
                        ],
                    ],
                ],
            ])
            ->assertOk();

        $vipAccess = app(DrivePermissionResolver::class)->resolveForUser($vip, $doc->fresh(), DrivePermissionResolver::TYPE_DOCUMENT);
        $this->assertTrue($vipAccess['can_print']);
        $this->assertTrue($vipAccess['can_export']);
        $this->assertFalse($vipAccess['can_copy']);

        // VIP can export CSV even though parent folder blocks export
        $this->actingAs($vip)
            ->get("/api/v1/di/sheets/{$sheet->uuid}/export-csv")
            ->assertOk();
    }

    public function test_apply_restrictions_to_editors_restricts_editors_but_leaves_owner_unrestricted(): void
    {
        $dept = Department::firstOrCreate(['name' => 'GC Editors ' . uniqid()]);
        $owner = $this->makeUser($dept, ['di.documents.upload']);
        $editor = $this->makeUser($dept, ['di.documents.upload']);

        $word = $this->createWordDoc($owner, $dept);

        $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$word->uuid}/permissions", [
                'general_access' => 'restricted',
                'security_controls' => [
                    'allow_export' => false,
                    'allow_print' => false,
                    'allow_copy' => false,
                    'apply_restrictions_to_editors' => true,
                ],
                'grants' => [
                    ['grantee_type' => 'user', 'grantee_id' => $editor->id, 'role' => 'editor'],
                ],
            ])
            ->assertOk();

        $resolver = app(DrivePermissionResolver::class);
        $editorAccess = $resolver->resolveForUser($editor, $word->fresh(), DrivePermissionResolver::TYPE_WORD);
        $this->assertTrue($editorAccess['can_edit']);
        $this->assertFalse($editorAccess['can_export']);
        $this->assertFalse($editorAccess['can_print']);
        $this->assertFalse($editorAccess['can_copy']);

        $ownerAccess = $resolver->resolveForUser($owner, $word->fresh(), DrivePermissionResolver::TYPE_WORD);
        $this->assertTrue($ownerAccess['can_export']);
        $this->assertTrue($ownerAccess['can_print']);
        $this->assertTrue($ownerAccess['can_copy']);
    }

    public function test_public_link_respects_allow_download_false(): void
    {
        $dept = Department::firstOrCreate(['name' => 'GC Public ' . uniqid()]);
        $owner = $this->makeUser($dept, ['di.documents.upload']);

        $doc = app(DocumentService::class)->createFileDocument(
            $owner,
            [
                'title' => 'Public View Only PDF',
                'department_id' => $dept->id,
                'status' => CompanyDocument::STATUS_APPROVED,
            ],
            UploadedFile::fake()->createWithContent('public-view-only.pdf', '%PDF-1.4 sample'),
            false
        );

        $this->actingAs($owner)
            ->putJson("/api/v1/di/documents/{$doc->uuid}/permissions", [
                'general_access' => DrivePermissionResolver::GENERAL_ANYONE_WITH_LINK,
                'general_access_role' => DrivePermissionResolver::ROLE_VIEWER,
                'security_controls' => [
                    'allow_download' => false,
                    'allow_export' => false,
                    'allow_print' => false,
                    'allow_copy' => false,
                ],
                'grants' => [],
            ])
            ->assertOk();

        $token = $doc->fresh()->share_token;
        $this->assertNotEmpty($token);

        // Log out / guest session
        auth()->forgetGuards();

        $this->get("/drive/share/{$token}")->assertOk();
        $this->get("/drive/share/{$token}/download")->assertForbidden();
    }
}
