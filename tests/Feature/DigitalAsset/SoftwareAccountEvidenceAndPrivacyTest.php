<?php

namespace Tests\Feature\DigitalAsset;

use App\Models\DigitalAsset\SoftwareAccount;
use App\Models\DigitalAsset\SoftwarePlatform;
use App\Models\DigitalAsset\SoftwarePropertyDefinition;
use App\Models\User;
use App\Services\DigitalAsset\SoftwareAccountEvidenceService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use InvalidArgumentException;
use Tests\TestCase;

class SoftwareAccountEvidenceAndPrivacyTest extends TestCase
{
    use DatabaseTransactions;

    protected User $user;
    protected SoftwarePlatform $platform;
    protected SoftwareAccount $account;
    protected SoftwarePropertyDefinition $propertyDef;
    protected SoftwareAccountEvidenceService $evidenceService;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');

        $this->user = User::factory()->create(['role' => 'admin', 'suspended' => false]);
        $this->platform = SoftwarePlatform::create([
            'code' => 'plat_evi_' . uniqid(),
            'name' => 'Evidence Platform',
            'status' => 'active',
        ]);
        $this->account = SoftwareAccount::create([
            'software_platform_id' => $this->platform->id,
            'account_name' => 'Evidence Account',
            'username' => 'evi@company.test',
            'properties' => [],
            'created_by' => $this->user->id,
        ]);
        $this->propertyDef = SoftwarePropertyDefinition::create([
            'software_platform_id' => $this->platform->id,
            'code' => 'two_factor_auth_' . uniqid(),
            'label' => '2FA Config Screenshot',
            'data_type' => 'boolean',
            'evidence_required' => true,
            'evidence_types' => ['image/png', 'image/jpeg', 'application/pdf'],
            'is_active' => true,
        ]);
        $this->evidenceService = app(SoftwareAccountEvidenceService::class);
    }

    public function test_uploading_evidence_stores_privately_with_sha256_hash(): void
    {
        $file = UploadedFile::fake()->create('2fa_screenshot.png', 500, 'image/png');

        $evidence = $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: $file,
            uploadedByUserId: $this->user->id
        );

        $this->assertEquals('local', $evidence->storage_disk);
        $this->assertNotEmpty($evidence->sha256_hash);
        $this->assertEquals(64, strlen($evidence->sha256_hash));
        $this->assertEquals('pending', $evidence->status);

        // Verify storage file exists on private disk
        Storage::disk('local')->assertExists($evidence->file_path);
    }

    public function test_verifying_evidence_acceptance_and_rejection(): void
    {
        $file = UploadedFile::fake()->create('proof.pdf', 300, 'application/pdf');
        $evidence = $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: $file,
            uploadedByUserId: $this->user->id
        );

        $verifier = User::factory()->create(['role' => 'admin', 'suspended' => false]);

        $verified = $this->evidenceService->verifyEvidence(
            evidence: $evidence,
            status: 'accepted',
            verifierUserId: $verifier->id,
            reviewNotes: 'Verified compliant with SecOps standards'
        );

        $this->assertEquals('accepted', $verified->status);
        $this->assertEquals($verifier->id, $verified->verified_by);
        $this->assertNotNull($verified->verified_at);
    }

    public function test_rejects_unpermitted_file_mimes(): void
    {
        $file = UploadedFile::fake()->create('script.exe', 100, 'application/x-msdownload');

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage("not permitted for this evidence");

        $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: $file,
            uploadedByUserId: $this->user->id
        );
    }

    public function test_accounts_index_exposes_pending_evidence_stats_and_filters_pending_accounts(): void
    {
        $role = \Spatie\Permission\Models\Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $this->user->assignRole($role);

        $acceptedOnlyAccount = SoftwareAccount::create([
            'software_platform_id' => $this->platform->id,
            'account_name' => 'Accepted Only Account ' . uniqid(),
            'username' => 'accepted@company.test',
            'properties' => [],
            'created_by' => $this->user->id,
        ]);

        // Account 1: 1 pending + 1 accepted evidence
        $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: UploadedFile::fake()->create('pending_proof.png', 200, 'image/png'),
            uploadedByUserId: $this->user->id
        );
        $acceptedOnAcc1 = $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: UploadedFile::fake()->create('accepted_proof.png', 200, 'image/png'),
            uploadedByUserId: $this->user->id
        );
        $this->evidenceService->verifyEvidence($acceptedOnAcc1, 'accepted', $this->user->id);

        // Account 2: only accepted evidence
        $acceptedOnAcc2 = $this->evidenceService->uploadEvidence(
            account: $acceptedOnlyAccount,
            definition: $this->propertyDef,
            file: UploadedFile::fake()->create('accepted_only.pdf', 200, 'application/pdf'),
            uploadedByUserId: $this->user->id
        );
        $this->evidenceService->verifyEvidence($acceptedOnAcc2, 'accepted', $this->user->id);

        $response = $this->actingAs($this->user)->get('/digital-assets/accounts?evidence_status=pending');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('DigitalAsset/Accounts/Index')
            ->where('permissions.canVerifyEvidence', true)
            ->where('filters.evidence_status', 'pending')
            ->where('stats.pending_evidence_accounts', fn ($count) => $count >= 1)
            ->where('stats.pending_evidence_count', fn ($count) => $count >= 1)
            ->where('accounts.data', function ($rows) use ($acceptedOnlyAccount) {
                $collection = collect($rows);
                $hasPendingAcc = $collection->firstWhere('id', $this->account->id);
                if (!$hasPendingAcc) {
                    return false;
                }
                if ($collection->firstWhere('id', $acceptedOnlyAccount->id)) {
                    return false;
                }
                return ($hasPendingAcc['pending_evidence_count'] ?? 0) === 1
                    && count($hasPendingAcc['pending_evidence'] ?? []) === 1
                    && ($hasPendingAcc['pending_evidence'][0]['original_filename'] ?? '') === 'pending_proof.png';
            })
        );
    }

    public function test_approving_evidence_removes_account_from_pending_evidence_filter(): void
    {
        $role = \Spatie\Permission\Models\Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $this->user->assignRole($role);

        $evidence = $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: UploadedFile::fake()->create('verify_me.png', 150, 'image/png'),
            uploadedByUserId: $this->user->id
        );

        $this->actingAs($this->user)
            ->post("/digital-assets/evidence/{$evidence->id}/verify", [
                'status' => 'accepted',
                'review_notes' => 'Approved from accounts catalog',
            ])
            ->assertRedirect();

        $this->assertEquals('accepted', $evidence->fresh()->status);

        $response = $this->actingAs($this->user)->get('/digital-assets/accounts?evidence_status=pending');
        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('DigitalAsset/Accounts/Index')
            ->where('accounts.data', fn ($rows) => collect($rows)->firstWhere('id', $this->account->id) === null)
        );
    }

    public function test_evidence_preview_serves_image_inline_and_requires_authorization(): void
    {
        $role = \Spatie\Permission\Models\Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $this->user->assignRole($role);

        $evidence = $this->evidenceService->uploadEvidence(
            account: $this->account,
            definition: $this->propertyDef,
            file: UploadedFile::fake()->create('inline_proof.png', 150, 'image/png'),
            uploadedByUserId: $this->user->id
        );

        $response = $this->actingAs($this->user)
            ->get("/digital-assets/evidence/{$evidence->id}/preview");

        $response->assertOk();
        $this->assertStringContainsString('inline', (string) $response->headers->get('content-disposition'));
        $this->assertStringStartsWith('image/png', (string) $response->headers->get('content-type'));

        // Unauthorized non-PIC user gets 403
        $unauthorized = User::factory()->create(['role' => 'user', 'suspended' => false]);
        $this->actingAs($unauthorized)
            ->get("/digital-assets/evidence/{$evidence->id}/preview")
            ->assertForbidden();
    }
}
