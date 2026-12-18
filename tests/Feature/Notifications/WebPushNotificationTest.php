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
use App\Models\WebPushSubscription;
use App\Services\Notifications\WebPushService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Hash;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class WebPushNotificationTest extends TestCase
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

        foreach (['order.confirm', 'order.request', 'order.approve', 'order.ordered', 'order.arrive', 'order.close'] as $perm) {
            Permission::firstOrCreate(['name' => $perm, 'guard_name' => 'web']);
        }
        Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        for ($i = 1; $i <= 8; $i++) {
            Status::firstOrCreate(['id' => $i], ['name' => "Status {$i}"]);
        }

        $this->testBranch = Branch::create(['name' => 'Push Test Branch ' . uniqid()]);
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
            'name' => 'Push User ' . uniqid(),
            'email' => 'push_' . uniqid() . '@example.test',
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

    protected function makeOrder(User $creator, int $statusId, Carbon $createdAt): Order
    {
        $order = Order::create([
            'user_id' => $creator->id,
            'category_id' => $this->categoryId,
            'grade_id' => $this->gradeId,
            'branch_id' => $this->testBranch->id,
            'status_id' => $statusId,
            'design_id' => $this->designId,
            'quality_id' => $this->qualityId,
            'priority_id' => $this->priorityId,
            'detail' => "Push Test Order {$statusId}",
            'weight' => '1.0',
            'size' => 'M',
            'qty' => 1,
            'counterstock' => 0,
            'sell_rate' => 0,
            'note' => 'Push test',
            'is_scheduled' => false,
        ]);

        Order::where('id', $order->id)->update([
            'created_at' => $createdAt->toDateTimeString(),
            'updated_at' => $createdAt->toDateTimeString(),
        ]);

        return $order->fresh();
    }

    public function test_push_subscription_lifecycle_endpoints(): void
    {
        $this->getJson('/notifications/push/status')->assertStatus(401);

        $user = $this->makeUser(['order.approve']);
        $endpoint = 'https://fcm.googleapis.com/fcm/send/test-' . uniqid();

        $this->actingAs($user)
            ->postJson('/notifications/push/subscribe', [
                'endpoint' => $endpoint,
                'keys' => [
                    'p256dh' => 'test-p256dh-key',
                    'auth' => 'test-auth-token',
                ],
                'content_encoding' => 'aes128gcm',
            ])
            ->assertOk()
            ->assertJsonStructure(['message', 'subscription_id']);

        $this->actingAs($user)
            ->getJson('/notifications/push/status')
            ->assertOk()
            ->assertJsonPath('subscribed', true)
            ->assertJsonPath('subscription_count', 1);

        // Unsubscribe endpoint is intentionally disabled
        $this->actingAs($user)
            ->deleteJson('/notifications/push/unsubscribe', ['endpoint' => $endpoint])
            ->assertStatus(404);
    }

    public function test_stuck_order_payloads_exclude_under_24h_and_group_by_status(): void
    {
        $approver = $this->makeUser(['order.approve']);

        // Under 24h -> NOT stuck
        $this->makeOrder($approver, 3, now()->subHours(5));
        // Over 24h -> STUCK (1-3d and >7d)
        $this->makeOrder($approver, 3, now()->subDays(2));
        $this->makeOrder($approver, 3, now()->subDays(9));
        // Unauthorized status 5 (> 7d) -> excluded for this user
        $this->makeOrder($approver, 5, now()->subDays(10));

        $payloads = app(WebPushService::class)->buildStuckOrderPayloadsForUser($approver, [
            'branch_id' => $this->testBranch->id,
        ]);

        $this->assertCount(1, $payloads);
        $this->assertSame(3, $payloads[0]['status_id']);
        $this->assertSame(2, $payloads[0]['stuck_count']);
        $this->assertSame('/order/approvals', $payloads[0]['url']);
        $this->assertSame('order-stuck-status-3', $payloads[0]['tag']);
        $this->assertStringContainsString('> 7d: 1', $payloads[0]['body']);
        $this->assertStringContainsString('1–3d: 1', $payloads[0]['body']);
    }

    public function test_scheduled_command_skips_sunday_and_runs_mon_to_sat(): void
    {
        $user = $this->makeUser(['order.approve']);
        $this->makeOrder($user, 3, now()->subDays(4));

        WebPushSubscription::create([
            'user_id' => $user->id,
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/cmd-' . uniqid(),
            'endpoint_hash' => WebPushSubscription::hashEndpoint('https://fcm.googleapis.com/fcm/send/cmd-' . uniqid()),
            'public_key' => 'pub',
            'auth_token' => 'auth',
        ]);

        // Sunday -> skipped
        Carbon::setTestNow(Carbon::parse('2026-12-20 09:15:00', 'Asia/Yangon')); // Sunday
        try {
            $this->artisan('notifications:send-order-push', ['--user' => $user->id, '--dry-run' => true])
                ->expectsOutputToContain('Skipping stuck order push on Sunday')
                ->assertExitCode(0);
        } finally {
            Carbon::setTestNow();
        }

        // Monday -> runs (even without any logged-in session)
        Carbon::setTestNow(Carbon::parse('2026-12-21 09:15:00', 'Asia/Yangon')); // Monday
        try {
            $this->artisan('notifications:send-order-push', ['--user' => $user->id, '--dry-run' => true])
                ->expectsOutputToContain('order-stuck-status-3')
                ->assertExitCode(0);
        } finally {
            Carbon::setTestNow();
        }
    }
}
