<?php

namespace Tests\Feature\DocumentIntelligence;

use App\Models\Branch;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SheetCollaborationTest extends TestCase
{
    use DatabaseTransactions;

    protected function makeUser(Department $dept, Branch $branch, Position $pos): User
    {
        return User::create([
            'name' => 'Sheet Collab ' . uniqid(),
            'email' => 'collab_' . uniqid() . '@example.test',
            'password' => Hash::make('password'),
            'department_id' => $dept->id,
            'branch_id' => $branch->id,
            'position_id' => $pos->id,
            'suspended' => false,
        ]);
    }

    public function test_presence_tracks_multiple_users_and_autosave_detects_concurrent_version_conflicts(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Collab Dept ' . uniqid()]);
        $otherDept = Department::firstOrCreate(['name' => 'Other Dept ' . uniqid()]);
        $branch = Branch::firstOrCreate(['name' => 'Collab Branch ' . uniqid()]);
        $pos = Position::firstOrCreate(['name' => 'Staff']);

        $userA = $this->makeUser($dept, $branch, $pos);
        $userB = $this->makeUser($dept, $branch, $pos);
        $outsider = $this->makeUser($otherDept, $branch, $pos);

        $sheet = CompanyKnowledgeSheet::create([
            'uuid' => (string) Str::uuid(),
            'title' => 'Shared Operations Sheet',
            'columns_schema' => [['key' => 'item', 'label' => 'Item']],
            'visibility' => CompanyKnowledgeSheet::VISIBILITY_DEPARTMENT,
            'department_id' => $dept->id,
            'owner_id' => $userA->id,
            'created_by' => $userA->id,
            'updated_by' => $userA->id,
            'status' => 'active',
        ]);

        // 1. Outsider is forbidden from presence
        Sanctum::actingAs($outsider);
        $this->postJson("/api/v1/di/sheets/{$sheet->uuid}/presence", ['mode' => 'viewing'])
            ->assertStatus(403);

        // 2. User A and User B both join presence
        Sanctum::actingAs($userA);
        $this->postJson("/api/v1/di/sheets/{$sheet->uuid}/presence", ['mode' => 'editing'])
            ->assertOk();

        Sanctum::actingAs($userB);
        $presenceRes = $this->postJson("/api/v1/di/sheets/{$sheet->uuid}/presence", ['mode' => 'viewing'])
            ->assertOk();

        $participants = $presenceRes->json('participants');
        $this->assertCount(2, $participants);
        $staleVersion = $presenceRes->json('version');
        $this->assertNotEmpty($staleVersion);

        // 3. User A saves a newer change (advance timestamp by 2s so ISO version differs)
        $this->travel(2)->seconds();
        Sanctum::actingAs($userA);
        $saveA = $this->putJson("/api/v1/di/sheets/{$sheet->uuid}/autosave", [
            'title' => 'Updated by User A',
            'expected_version' => $staleVersion,
        ])->assertOk();

        $newVersion = $saveA->json('version');
        $this->assertNotSame($staleVersion, $newVersion);

        // 4. User B attempts to save with staleVersion -> 409 Conflict (no silent overwrite!)
        Sanctum::actingAs($userB);
        $this->putJson("/api/v1/di/sheets/{$sheet->uuid}/autosave", [
            'title' => 'Conflicting edit by User B',
            'expected_version' => $staleVersion,
        ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'version_conflict')
            ->assertJsonPath('updated_by_id', $userA->id);

        // Confirm User A's title was preserved
        $this->assertSame('Updated by User A', $sheet->fresh()->title);

        // 5. User B explicitly chooses force_overwrite -> succeeds
        $this->putJson("/api/v1/di/sheets/{$sheet->uuid}/autosave", [
            'title' => 'Forced edit by User B',
            'expected_version' => $staleVersion,
            'force_overwrite' => true,
        ])->assertOk();

        $this->assertSame('Forced edit by User B', $sheet->fresh()->title);
    }
}
