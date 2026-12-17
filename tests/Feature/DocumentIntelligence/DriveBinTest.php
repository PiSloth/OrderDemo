<?php

namespace Tests\Feature\DocumentIntelligence;

use App\Models\CompanyDocument;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class DriveBinTest extends TestCase
{
    use DatabaseTransactions;

    protected function makeEmployee(string $name, ?int $departmentId = null, array $perms = []): User
    {
        $positionId = DB::table('positions')->value('id') ?? 1;
        $user = User::factory()->create([
            'name' => $name,
            'department_id' => $departmentId,
            'position_id' => $positionId,
            'suspended' => false,
        ]);

        foreach ($perms as $perm) {
            Permission::findOrCreate($perm, 'web');
            $user->givePermissionTo($perm);
        }

        return $user;
    }

    public function test_owner_can_move_own_file_to_bin_and_non_owner_cannot(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('File Creator', $deptId, ['di.documents.upload']);
        $coworker = $this->makeEmployee('Dept Coworker', $deptId, ['di.documents.upload']);

        $upload = $this->actingAs($owner)->post('/api/v1/di/documents', [
            'title' => 'Quarterly Branch Report',
            'file' => UploadedFile::fake()->createWithContent('report.txt', 'Branch sales summary'),
            'visibility' => 'department',
            'status' => 'review',
        ]);
        $upload->assertStatus(201);
        $uuid = $upload->json('data.uuid');

        // Coworker in same department CANNOT delete owner's file
        $this->actingAs($coworker)->deleteJson("/api/v1/di/documents/{$uuid}")->assertStatus(403);

        // Owner CAN delete own file -> moves to Bin (soft-deleted)
        $this->actingAs($owner)->deleteJson("/api/v1/di/documents/{$uuid}")->assertOk();

        $this->assertSoftDeleted('company_documents', ['uuid' => $uuid]);

        // Normal user (even the owner) CANNOT access Admin Bin
        $this->actingAs($owner)->getJson('/api/v1/di/bin')->assertStatus(403);
        $this->actingAs($owner)->postJson("/api/v1/di/bin/file/{$uuid}/restore")->assertStatus(403);
        $this->actingAs($owner)->deleteJson("/api/v1/di/bin/file/{$uuid}/force")->assertStatus(403);
    }

    public function test_admin_can_list_restore_and_permanently_delete_bin_items(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Doc Author', $deptId, ['di.documents.upload']);
        $admin = $this->makeEmployee('Drive Admin', $deptId, ['di.documents.manage']);

        // Create and delete a Word Doc + a File
        $wordRes = $this->actingAs($owner)->postJson('/api/v1/di/word-docs', [
            'title' => 'Draft Meeting Notes',
            'visibility' => 'department',
        ]);
        $wordRes->assertStatus(201);
        $wordUuid = $wordRes->json('data.uuid');

        $this->actingAs($owner)->deleteJson("/api/v1/di/word-docs/{$wordUuid}")->assertOk();

        // Admin sees item in Bin
        $binList = $this->actingAs($admin)->getJson('/api/v1/di/bin');
        $binList->assertOk();
        $uuids = collect($binList->json('data'))->pluck('uuid')->all();
        $this->assertContains($wordUuid, $uuids);

        // Admin restores item from Bin
        $this->actingAs($admin)->postJson("/api/v1/di/bin/word/{$wordUuid}/restore")->assertOk();
        $this->assertDatabaseHas('company_word_documents', [
            'uuid' => $wordUuid,
            'deleted_at' => null,
        ]);

        // Delete again, then Admin permanently deletes it
        $this->actingAs($owner)->deleteJson("/api/v1/di/word-docs/{$wordUuid}")->assertOk();
        $this->actingAs($admin)->deleteJson("/api/v1/di/bin/word/{$wordUuid}/force")->assertOk();
        $this->assertDatabaseMissing('company_word_documents', ['uuid' => $wordUuid]);
    }
}
