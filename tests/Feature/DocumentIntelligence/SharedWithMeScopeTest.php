<?php

namespace Tests\Feature\DocumentIntelligence;

use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class SharedWithMeScopeTest extends TestCase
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

    public function test_explicitly_shared_restricted_files_appear_in_shared_with_me_not_company_drive(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Owner Alice', $deptId, ['di.documents.upload']);
        $recipient = $this->makeEmployee('Recipient Bob', $deptId, []);

        // 1. Company-wide file (should appear in Bob's Company Drive, NOT Shared with me)
        $companyDoc = $this->actingAs($owner)->post('/api/v1/di/documents', [
            'title' => 'Company Handbook',
            'file' => UploadedFile::fake()->createWithContent('handbook.txt', 'Org rules'),
            'visibility' => 'company',
            'status' => 'review',
        ])->assertStatus(201)->json('data.uuid');

        // 2. Restricted file explicitly shared with Bob (should appear in Bob's Shared with me, NOT Company Drive)
        $restrictedDoc = $this->actingAs($owner)->post('/api/v1/di/documents', [
            'title' => 'Private Deal Sheet',
            'file' => UploadedFile::fake()->createWithContent('deal.txt', 'Confidential'),
            'visibility' => 'restricted',
            'status' => 'review',
        ])->assertStatus(201)->json('data.uuid');

        $this->actingAs($owner)->putJson("/api/v1/di/documents/{$restrictedDoc}/permissions", [
            'visibility' => 'restricted',
            'grants' => [
                [
                    'grantee_type' => 'user',
                    'grantee_id' => $recipient->id,
                    'can_view' => true,
                    'can_download' => false,
                    'can_summarize' => false,
                    'can_manage' => false,
                ],
            ],
        ])->assertOk();

        // Check Bob's Company Drive (scope=drive)
        $driveUuids = collect($this->actingAs($recipient)->getJson('/api/v1/di/documents?scope=drive')->assertOk()->json('data'))
            ->pluck('uuid')
            ->all();

        $this->assertContains($companyDoc, $driveUuids);
        $this->assertNotContains($restrictedDoc, $driveUuids);

        // Check Bob's Shared with me (scope=shared)
        $sharedUuids = collect($this->actingAs($recipient)->getJson('/api/v1/di/documents?scope=shared')->assertOk()->json('data'))
            ->pluck('uuid')
            ->all();

        $this->assertContains($restrictedDoc, $sharedUuids);
        $this->assertNotContains($companyDoc, $sharedUuids);
    }
}
