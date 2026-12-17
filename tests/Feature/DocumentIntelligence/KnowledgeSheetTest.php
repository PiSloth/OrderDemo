<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\Models\Branch;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetActivity;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class KnowledgeSheetTest extends TestCase
{
    use DatabaseTransactions;

    private function createUser(?Department $dept = null, bool $canUpload = true): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);
        $department = $dept ?? Department::firstOrCreate(['name' => 'Operations']);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $department->id,
            'suspended' => false,
        ]);

        if ($canUpload) {
            Permission::firstOrCreate(['name' => 'di.documents.upload', 'guard_name' => 'web']);
            $user->givePermissionTo('di.documents.upload');
        }

        return $user;
    }

    public function test_create_autosave_change_history_and_csv_export(): void
    {
        $owner = $this->createUser();
        $folder = app(DocumentFolderService::class)->create($owner, [
            'name' => 'Daily Trackers',
            'visibility' => 'department',
        ]);

        Sanctum::actingAs($owner);

        $createRes = $this->postJson('/api/v1/di/sheets', [
            'title' => 'Daily Branch Tracker',
            'folder_id' => $folder->id,
            'visibility' => 'department',
        ])->assertCreated();

        $uuid = $createRes->json('data.uuid');
        $this->assertNotEmpty($uuid);
        $this->assertCount(5, $createRes->json('data.rows'));

        $firstRowId = $createRes->json('data.rows.0.id');

        // Auto-save edits to row 1 + add a new row
        $saveRes = $this->putJson("/api/v1/di/sheets/{$uuid}/autosave", [
            'title' => 'Daily Branch Sales Tracker',
            'rows' => [
                [
                    'id' => $firstRowId,
                    'cells' => [
                        'item' => 'Gold Ring',
                        'qty' => 3,
                        'unit_price' => 50000,
                        'total' => 150000,
                        'status' => 'Completed',
                    ],
                ],
                [
                    'id' => null,
                    'cells' => [
                        'item' => 'Necklace',
                        'qty' => 1,
                        'unit_price' => 200000,
                    ],
                ],
            ],
        ])->assertOk()
            ->assertJsonPath('data.title', 'Daily Branch Sales Tracker');

        $this->assertCount(2, $saveRes->json('data.rows'));

        // Activity log should record title rename, cell updates, row addition, and deleted rows
        $this->assertGreaterThanOrEqual(
            4,
            CompanyKnowledgeSheetActivity::whereHas('sheet', fn ($q) => $q->where('uuid', $uuid))->count()
        );

        // Export CSV
        $csvRes = $this->get("/api/v1/di/sheets/{$uuid}/export-csv")->assertOk();
        $csvContent = $csvRes->streamedContent();
        $this->assertStringContainsString('Gold Ring', $csvContent);
        $this->assertStringContainsString('Necklace', $csvContent);
    }

    public function test_sheet_view_vs_edit_permissions_and_isolation(): void
    {
        $ops = Department::firstOrCreate(['name' => 'Operations']);
        $hr = Department::firstOrCreate(['name' => 'HR']);

        $owner = $this->createUser($ops);
        $viewerOnly = $this->createUser($hr, false);
        $editor = $this->createUser($hr, false);
        $outsider = $this->createUser($hr, false);

        Sanctum::actingAs($owner);

        $uuid = $this->postJson('/api/v1/di/sheets', [
            'title' => 'Restricted Budget Sheet',
            'visibility' => 'restricted',
        ])->assertCreated()->json('data.uuid');

        $this->putJson("/api/v1/di/sheets/{$uuid}/permissions", [
            'visibility' => 'restricted',
            'grants' => [
                ['grantee_type' => 'user', 'grantee_id' => $viewerOnly->id, 'can_view' => true, 'can_edit' => false, 'can_manage' => false],
                ['grantee_type' => 'user', 'grantee_id' => $editor->id, 'can_view' => true, 'can_edit' => true, 'can_manage' => false],
            ],
        ])->assertOk();

        // Viewer can read (200) but CANNOT auto-save (403)
        Sanctum::actingAs($viewerOnly);
        $this->getJson("/api/v1/di/sheets/{$uuid}")->assertOk();
        $this->putJson("/api/v1/di/sheets/{$uuid}/autosave", ['title' => 'Hacked'])->assertForbidden();

        // Editor can read AND auto-save (200), CANNOT manage permissions (403)
        Sanctum::actingAs($editor);
        $this->putJson("/api/v1/di/sheets/{$uuid}/autosave", ['title' => 'Updated by Editor'])->assertOk();
        $this->putJson("/api/v1/di/sheets/{$uuid}/permissions", ['grants' => []])->assertForbidden();

        // Outsider gets 403
        Sanctum::actingAs($outsider);
        $this->getJson("/api/v1/di/sheets/{$uuid}")->assertForbidden();
    }
}
