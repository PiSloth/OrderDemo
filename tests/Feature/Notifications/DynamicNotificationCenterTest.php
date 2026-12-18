<?php

namespace Tests\Feature\Notifications;

use App\Models\Branch;
use App\Models\Category;
use App\Models\Design;
use App\Models\Grade;
use App\Models\Order;
use App\Models\Position;
use App\Models\Priority;
use App\Models\Quality;
use App\Models\Status;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class DynamicNotificationCenterTest extends TestCase
{
    use DatabaseTransactions;

    protected Branch $testBranch;
    protected int $categoryId;
    protected int $gradeId;
    protected int $designId;
    protected int $qualityId;
    protected int $priorityId;
    protected int $positionId;

    protected function setUp(): void
    {
        parent::setUp();

        app()[PermissionRegistrar::class]->forgetCachedPermissions();

        foreach ([
            'order.draft',
            'order.confirm',
            'order.request',
            'order.approve',
            'order.ordered',
            'order.arrive',
            'order.close',
            'order.cancel',
        ] as $perm) {
            Permission::firstOrCreate(['name' => $perm, 'guard_name' => 'web']);
        }

        Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);

        // Ensure statuses 1..8 exist
        for ($i = 1; $i <= 8; $i++) {
            Status::firstOrCreate(['id' => $i], ['name' => "Status {$i}"]);
        }

        $this->testBranch = Branch::create(['name' => 'Test Notif Branch ' . uniqid()]);
        $this->categoryId = (int) (Category::value('id') ?? Category::create(['name' => 'Test Cat'])->id);
        $this->gradeId = (int) (Grade::value('id') ?? Grade::create(['name' => 'Test Grade'])->id);
        $this->designId = (int) (Design::value('id') ?? Design::create(['name' => 'Test Design'])->id);
        $this->qualityId = (int) (Quality::value('id') ?? Quality::create(['name' => 'Test Quality'])->id);
        $this->priorityId = (int) (Priority::value('id') ?? Priority::create(['name' => 'Normal'])->id);
        $this->positionId = (int) (Position::value('id') ?? Position::create(['name' => 'Staff'])->id);
    }

    protected function makeUser(array $permissions = [], bool $superAdmin = false): User
    {
        $user = User::create([
            'name' => 'Notif Test User ' . uniqid(),
            'email' => 'notif_' . uniqid() . '@example.test',
            'password' => Hash::make('password'),
            'branch_id' => $this->testBranch->id,
            'position_id' => $this->positionId,
        ]);

        if ($superAdmin) {
            $user->assignRole('super_admin');
        }

        if (!empty($permissions)) {
            $user->givePermissionTo($permissions);
        }

        return $user;
    }

    protected function makeOrder(
        User $creator,
        int $statusId,
        Carbon $createdAt,
        bool $isScheduled = false,
        ?string $detail = null
    ): Order {
        $order = Order::create([
            'user_id' => $creator->id,
            'category_id' => $this->categoryId,
            'grade_id' => $this->gradeId,
            'branch_id' => $this->testBranch->id,
            'status_id' => $statusId,
            'design_id' => $this->designId,
            'quality_id' => $this->qualityId,
            'priority_id' => $this->priorityId,
            'detail' => $detail ?? "Test Order Status {$statusId}",
            'weight' => '1.5',
            'size' => 'M',
            'qty' => 2,
            'counterstock' => 0,
            'sell_rate' => 0,
            'note' => 'Automated test order',
            'is_scheduled' => $isScheduled,
            'scheduled_for' => $isScheduled ? now()->addDays(2) : null,
        ]);

        // Set exact created_at without altering updated_at logic
        Order::where('id', $order->id)->update([
            'created_at' => $createdAt->toDateTimeString(),
            'updated_at' => $createdAt->toDateTimeString(),
        ]);

        return $order->fresh();
    }

    public function test_unauthenticated_users_cannot_access_notification_endpoints(): void
    {
        $this->get('/notifications')->assertRedirect('/login');
        $this->getJson('/notifications/feed')->assertStatus(401);
        $this->getJson('/notifications/counts')->assertStatus(401);
        $this->getJson('/notifications/summary')->assertStatus(401);
    }

    public function test_user_without_order_permissions_sees_zero_notifications(): void
    {
        $creator = $this->makeUser();
        $this->makeOrder($creator, 3, now()->subDays(5));

        $noPermUser = $this->makeUser([]);

        $this->actingAs($noPermUser)
            ->getJson('/notifications/counts?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->assertJson([
                'total_actionable' => 0,
                'by_module' => ['order' => 0],
            ]);

        $this->actingAs($noPermUser)
            ->getJson('/notifications/feed?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->assertJsonPath('meta.total', 0)
            ->assertJsonCount(0, 'items');
    }

    public function test_permission_based_visibility_restricts_statuses_to_authorized_actions(): void
    {
        $creator = $this->makeUser();
        $this->makeOrder($creator, 1, now()->subHours(5)); // Needs order.confirm
        $this->makeOrder($creator, 3, now()->subDays(2));  // Needs order.approve
        $this->makeOrder($creator, 3, now()->subDays(8));  // Needs order.approve
        $this->makeOrder($creator, 5, now()->subDays(4));  // Needs order.arrive

        $approver = $this->makeUser(['order.approve']);

        $summaryRes = $this->actingAs($approver)
            ->getJson('/notifications/summary?branch_id=' . $this->testBranch->id)
            ->assertOk();

        $summaryRes->assertJsonPath('total_actionable', 2);
        $statuses = $summaryRes->json('modules.order.statuses');
        $this->assertCount(1, $statuses);
        $this->assertSame(3, $statuses[0]['status_id']);
        $this->assertSame(2, $statuses[0]['count']);

        // Attempting to filter an unauthorized status returns 0 items
        $this->actingAs($approver)
            ->getJson('/notifications/feed?branch_id=' . $this->testBranch->id . '&status_id=1')
            ->assertOk()
            ->assertJsonPath('meta.total', 0)
            ->assertJsonCount(0, 'items');
    }

    public function test_closed_canceled_and_scheduled_orders_are_excluded(): void
    {
        $admin = $this->makeUser([], true);

        $this->makeOrder($admin, 2, now()->subDays(2), false); // Active -> included
        $this->makeOrder($admin, 7, now()->subDays(10), false); // Closed -> excluded
        $this->makeOrder($admin, 8, now()->subDays(10), false); // Canceled -> excluded
        $this->makeOrder($admin, 2, now()->subDays(10), true);  // Scheduled -> excluded

        $this->actingAs($admin)
            ->getJson('/notifications/counts?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->assertJsonPath('total_actionable', 1)
            ->assertJsonPath('by_category.pending_request', 1);
    }

    public function test_delay_time_buckets_grouping_priority_and_action_urls(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 12:00:00'));

        try {
            $admin = $this->makeUser([], true);

            // Create 4 orders in status 3 across all 4 delay buckets
            $this->makeOrder($admin, 3, now()->subHours(6));    // within_24h (normal)
            $this->makeOrder($admin, 3, now()->subDays(2));     // 1_to_3_days (medium)
            $this->makeOrder($admin, 3, now()->subDays(5));     // 3_to_7_days (high)
            $this->makeOrder($admin, 3, now()->subDays(10));    // over_7_days (urgent)
            $this->makeOrder($admin, 3, now()->subDays(12));    // over_7_days (urgent)

            $res = $this->actingAs($admin)
                ->getJson('/notifications/summary?branch_id=' . $this->testBranch->id)
                ->assertOk();

            $res->assertJsonPath('total_actionable', 5)
                ->assertJsonPath('by_priority.urgent', 2)
                ->assertJsonPath('by_priority.high', 1)
                ->assertJsonPath('by_priority.medium', 1)
                ->assertJsonPath('by_priority.normal', 1);

            $status3 = collect($res->json('modules.order.statuses'))
                ->firstWhere('status_id', 3);

            $this->assertNotNull($status3);
            $this->assertSame(5, $status3['count']);
            $this->assertSame('/order/approvals', $status3['workflow_url']);

            $groupsByKey = collect($status3['delay_groups'])->keyBy('key');
            $this->assertSame(2, $groupsByKey['over_7_days']['count']);
            $this->assertSame(1, $groupsByKey['3_to_7_days']['count']);
            $this->assertSame(1, $groupsByKey['1_to_3_days']['count']);
            $this->assertSame(1, $groupsByKey['within_24h']['count']);

            // Verify clickable group action_url contains status_id and date filters
            $this->assertStringContainsString('/order/list?', $groupsByKey['over_7_days']['action_url']);
            $this->assertStringContainsString('status_id=3', $groupsByKey['over_7_days']['action_url']);
            $this->assertStringContainsString('date_to=2026-12-11', $groupsByKey['over_7_days']['action_url']);

            $this->assertStringContainsString('date_from=2026-12-11', $groupsByKey['3_to_7_days']['action_url']);
            $this->assertStringContainsString('date_to=2026-12-15', $groupsByKey['3_to_7_days']['action_url']);
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_feed_dto_structure_filtering_sorting_pagination_and_no_duplicates(): void
    {
        $admin = $this->makeUser([], true);

        $o1 = $this->makeOrder($admin, 1, now()->subDays(9), false, 'Oldest Order');
        $o2 = $this->makeOrder($admin, 4, now()->subDays(4), false, 'Mid Order');
        $o3 = $this->makeOrder($admin, 6, now()->subHours(3), false, 'Newest Order');

        // Page 1 (per_page=2, default sort=oldest)
        $page1 = $this->actingAs($admin)
            ->getJson('/notifications/feed?branch_id=' . $this->testBranch->id . '&per_page=2&page=1')
            ->assertOk()
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.current_page', 1)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonCount(2, 'items');

        $first = $page1->json('items.0');
        $this->assertSame("order:{$o1->id}:status:1", $first['id']);
        $this->assertSame('order', $first['module']);
        $this->assertSame('pending_confirm', $first['category']);
        $this->assertSame('urgent', $first['priority']);
        $this->assertSame("/order/orders/{$o1->id}", $first['action_url']);
        $this->assertTrue($first['is_actionable']);
        $this->assertSame($admin->id, $first['actor']['id']);
        $this->assertSame($o1->id, $first['subject']['id']);

        // Page 2
        $page2 = $this->actingAs($admin)
            ->getJson('/notifications/feed?branch_id=' . $this->testBranch->id . '&per_page=2&page=2')
            ->assertOk()
            ->assertJsonCount(1, 'items');

        $this->assertSame("order:{$o3->id}:status:6", $page2->json('items.0.id'));

        // Filter by priority=high (3_to_7_days -> only $o2)
        $filtered = $this->actingAs($admin)
            ->getJson('/notifications/feed?branch_id=' . $this->testBranch->id . '&priority=high')
            ->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonCount(1, 'items');

        $this->assertSame("order:{$o2->id}:status:4", $filtered->json('items.0.id'));
    }

    public function test_count_consistency_across_counts_summary_and_feed_endpoints(): void
    {
        $admin = $this->makeUser([], true);

        $this->makeOrder($admin, 1, now()->subHours(2));
        $this->makeOrder($admin, 2, now()->subDays(2));
        $this->makeOrder($admin, 3, now()->subDays(6));
        $this->makeOrder($admin, 5, now()->subDays(11));

        $countsTotal = $this->actingAs($admin)
            ->getJson('/notifications/counts?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->json('total_actionable');

        $summaryTotal = $this->actingAs($admin)
            ->getJson('/notifications/summary?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->json('total_actionable');

        $feedTotal = $this->actingAs($admin)
            ->getJson('/notifications/feed?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->json('meta.total');

        $this->assertSame(4, $countsTotal);
        $this->assertSame($countsTotal, $summaryTotal);
        $this->assertSame($countsTotal, $feedTotal);
    }

    public function test_notification_center_inertia_page_renders_successfully(): void
    {
        $admin = $this->makeUser([], true);
        $this->makeOrder($admin, 3, now()->subDays(4));

        $this->actingAs($admin)
            ->get('/notifications?branch_id=' . $this->testBranch->id)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Notifications/Index')
                ->where('counts.total_actionable', 1)
                ->has('summary.modules.order.statuses', 6)
                ->has('feed.items', 1)
            );
    }
}
