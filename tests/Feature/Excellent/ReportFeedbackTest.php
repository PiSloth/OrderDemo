<?php

namespace Tests\Feature\Excellent;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\Position;
use App\Models\User;
use App\Services\Excellent\ReportFeedbackStore;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Inertia\Testing\AssertableInertia as Assert;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class ReportFeedbackTest extends TestCase
{
    use DatabaseTransactions;

    protected string $tempDir;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tempDir = storage_path('framework/testing/report-feedback-' . uniqid());
        mkdir($this->tempDir, 0755, true);

        $this->app->instance(ReportFeedbackStore::class, new ReportFeedbackStore($this->tempDir, 30));
    }

    protected function tearDown(): void
    {
        if (is_dir($this->tempDir)) {
            foreach (glob($this->tempDir . DIRECTORY_SEPARATOR . '*') ?: [] as $file) {
                @unlink($file);
            }
            @rmdir($this->tempDir);
        }

        parent::tearDown();
    }

    protected function makeUser(string $roleName = 'staff'): User
    {
        $suffix = uniqid();
        $position = Position::create(['name' => 'Pos ' . $suffix]);
        $dept = Department::create(['name' => 'Dept ' . $suffix]);
        $branch = Branch::create(['name' => 'Branch ' . $suffix]);
        $location = Location::create(['name' => 'Location ' . $suffix]);

        $user = User::create([
            'name' => 'User ' . $roleName . ' ' . $suffix,
            'email' => "{$roleName}.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'role' => $roleName,
            'position_id' => $position->id,
            'department_id' => $dept->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'suspended' => false,
        ]);

        if (in_array($roleName, ['super_admin', 'technician'], true)) {
            $role = Role::firstOrCreate(['name' => $roleName, 'guard_name' => 'web']);
            $user->assignRole($role);
        }

        return $user;
    }

    public function test_any_authenticated_user_can_submit_feedback_to_monthly_jsonl_with_30_day_expiry(): void
    {
        $user = $this->makeUser('staff');

        $response = $this->actingAs($user)
            ->postJson('/excellent/dashboard/feedback', [
                'report_key' => 'it.todo.colleague_quota',
                'report_title' => 'Colleague Ticket Performance',
                'module' => 'todo',
                'feedback_type' => 'polish',
                'rating' => 1,
                'comment' => 'ဒီ report မှာ department filter ထပ်ထည့်ပေးပါ',
                'filter_context' => ['start_date' => '2026-12-01', 'end_date' => '2026-12-31'],
            ]);

        $response->assertCreated()
            ->assertJsonPath('feedback.report_key', 'it.todo.colleague_quota')
            ->assertJsonPath('feedback.feedback_type', 'polish')
            ->assertJsonPath('feedback.rating', 1)
            ->assertJsonPath('feedback.status', 'open')
            ->assertJsonPath('feedback.comment', 'ဒီ report မှာ department filter ထပ်ထည့်ပေးပါ');

        $tz = config('app.timezone', 'Asia/Yangon');
        $expectedFile = $this->tempDir . DIRECTORY_SEPARATOR . now()->timezone($tz)->format('Y-m') . '.jsonl';
        $this->assertFileExists($expectedFile);

        $lines = file($expectedFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        $this->assertCount(1, $lines);

        $decoded = json_decode($lines[0], true);
        $this->assertSame('it.todo.colleague_quota', $decoded['report_key']);

        $created = Carbon::parse($decoded['created_at']);
        $expires = Carbon::parse($decoded['expires_at']);
        $this->assertSame(30, (int) round($created->diffInDays($expires)));
    }

    public function test_only_super_admin_and_technician_can_access_inbox_and_update_status(): void
    {
        $staff = $this->makeUser('staff');
        $technician = $this->makeUser('technician');
        $superAdmin = $this->makeUser('super_admin');

        $submit = $this->actingAs($staff)
            ->postJson('/excellent/dashboard/feedback', [
                'report_key' => 'it.erp.third_party_performance',
                'report_title' => 'Third-Party Developer Performance',
                'module' => 'erp_issues',
                'feedback_type' => 'new_report',
                'comment' => 'Add vendor name column',
            ])->assertCreated();

        $feedbackId = $submit->json('feedback.id');

        // Normal staff cannot access inbox, cannot update status, and sees canViewFeedbackInbox = false
        $this->actingAs($staff)->getJson('/excellent/dashboard/feedback')->assertForbidden();
        $this->actingAs($staff)->patchJson("/excellent/dashboard/feedback/{$feedbackId}/status", ['status' => 'planned'])->assertForbidden();
        $this->actingAs($staff)
            ->get('/excellent/dashboard/information-technology')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canViewFeedbackInbox', false));

        // Technician CAN access inbox, filter by report_key, and update status
        $this->actingAs($technician)
            ->get('/excellent/dashboard/information-technology')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canViewFeedbackInbox', true));

        $this->actingAs($technician)
            ->getJson('/excellent/dashboard/feedback?report_key=it.erp.third_party_performance')
            ->assertOk()
            ->assertJsonPath('total_active', 1)
            ->assertJsonPath('retention_days', 30)
            ->assertJsonPath('items.0.id', $feedbackId)
            ->assertJsonPath('summary_by_report.0.report_key', 'it.erp.third_party_performance')
            ->assertJsonPath('summary_by_report.0.new_report_count', 1);

        $this->actingAs($technician)
            ->patchJson("/excellent/dashboard/feedback/{$feedbackId}/status", ['status' => 'planned'])
            ->assertOk()
            ->assertJsonPath('feedback.status', 'planned');

        // Super admin CAN also access inbox and mark done
        $this->actingAs($superAdmin)
            ->patchJson("/excellent/dashboard/feedback/{$feedbackId}/status", ['status' => 'done'])
            ->assertOk()
            ->assertJsonPath('feedback.status', 'done');
    }

    public function test_prune_command_removes_expired_entries_and_deletes_empty_jsonl_files(): void
    {
        $expiredFile = $this->tempDir . DIRECTORY_SEPARATOR . '2025-01.jsonl';
        $expiredRecord = [
            'id' => 'expired-1',
            'report_key' => 'it.todo.issue_categories',
            'report_title' => 'Issue Categories',
            'module' => 'todo',
            'feedback_type' => 'polish',
            'comment' => 'Old feedback',
            'status' => 'open',
            'created_at' => now()->subDays(45)->toIso8601String(),
            'expires_at' => now()->subDays(15)->toIso8601String(),
        ];
        file_put_contents($expiredFile, json_encode($expiredRecord) . PHP_EOL);

        $staff = $this->makeUser('staff');
        $this->actingAs($staff)->postJson('/excellent/dashboard/feedback', [
            'report_key' => 'it.todo.early_closures',
            'report_title' => 'Early Closure Appreciation',
            'module' => 'todo',
            'feedback_type' => 'helpful',
            'rating' => 1,
        ])->assertCreated();

        $this->artisan('report-feedback:prune')->assertSuccessful();

        $this->assertFileDoesNotExist($expiredFile);

        $store = $this->app->make(ReportFeedbackStore::class);
        $list = $store->list();
        $this->assertSame(1, $list['total_active']);
        $this->assertSame('it.todo.early_closures', $list['items'][0]['report_key']);
    }
}
