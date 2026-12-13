<?php

namespace Tests\Feature\OrderUpgrade;

use App\Models\ApprovedOrder;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Design;
use App\Models\OfficePosition;
use App\Models\Order;
use App\Models\OrderLine;
use App\Models\Position;
use App\Models\Priority;
use App\Models\Product;
use App\Models\ProductMovement;
use App\Models\Quality;
use App\Models\Status;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\TaskComment;
use App\Models\TodoCreationRule;
use App\Models\TodoList;
use App\Models\User;
use App\Services\Order\OrderAnalysisService;
use App\Services\Order\ProductMovementService;
use App\Services\Todo\TodoScopeResolver;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class OrderUpgradeFlowTest extends TestCase
{
    use DatabaseTransactions;

    protected Branch $branch;
    protected Department $department;
    protected Priority $priority;
    protected Position $legacyPosition;

    protected function setUp(): void
    {
        parent::setUp();

        $this->branch = Branch::first() ?: Branch::create(['name' => 'Test Branch']);
        $this->department = Department::first() ?: Department::create(['name' => 'Test Dept']);
        $this->priority = Priority::first() ?: Priority::create(['name' => 'Normal', 'color' => 'blue']);
        $this->legacyPosition = Position::first() ?: Position::create(['name' => 'Supervisor']);

        // Ensure statuses 1..8 exist
        foreach ([1 => 'New', 2 => 'Ack', 3 => 'Requested', 4 => 'Approved', 5 => 'Ordered', 6 => 'Arrived', 7 => 'Closed', 8 => 'Canceled'] as $id => $name) {
            if (!Status::find($id)) {
                Status::insert(['id' => $id, 'name' => $name, 'created_at' => now(), 'updated_at' => now()]);
            }
        }
    }

    protected function makeUser(array $attrs = []): User
    {
        return User::create(array_merge([
            'name' => 'Test User ' . Str::random(5),
            'email' => 'test_' . Str::random(8) . '@example.com',
            'password' => bcrypt('password'),
            'branch_id' => $this->branch->id,
            'department_id' => $this->department->id,
            'position_id' => $this->legacyPosition->id,
            'suspended' => false,
        ], $attrs));
    }

    protected function makeProduct(array $attrs = []): Product
    {
        return Product::create(array_merge([
            'source_product_key' => 'SRC-' . Str::random(8),
            'odoo_reference' => 'ODOO-' . Str::upper(Str::random(4)),
            'product_name' => 'Gold Chain ' . Str::random(4),
            'details' => ['18K Matte'],
        ], $attrs));
    }

    public function test_scope_resolver_supports_department_office_position_role_and_specific(): void
    {
        $dept = Department::create(['name' => 'Unique Dept ' . Str::random(4)]);
        $pos = OfficePosition::create(['name' => 'Unique Pos ' . Str::random(4)]);
        $role = Role::firstOrCreate(['name' => 'order_rule_tester_' . Str::random(4), 'guard_name' => 'web']);

        $u1 = $this->makeUser(['department_id' => $dept->id, 'office_position_id' => $pos->id]);
        $u1->assignRole($role);
        $uSuspended = $this->makeUser(['department_id' => $dept->id, 'office_position_id' => $pos->id, 'suspended' => true]);
        $uSuspended->assignRole($role);

        $resolver = app(TodoScopeResolver::class);

        $this->assertEquals([$u1->id], $resolver->resolveUserIds('department', [$dept->id]));
        $this->assertEquals([$u1->id], $resolver->resolveUserIds('office_position', [$pos->id]));
        $this->assertEquals([$u1->id], $resolver->resolveUserIds('role', [$role->id]));
        $this->assertEquals([$u1->id], $resolver->resolveUserIds('specific', [$u1->id, $uSuspended->id]));
        $this->assertTrue($resolver->userMatchesScope($u1, 'office_position', [$pos->id]));
        $this->assertFalse($resolver->userMatchesScope($uSuspended, 'office_position', [$pos->id]));
    }

    public function test_multiline_order_saves_new_product_detail_and_and_logic_rule_transitions_with_validator_remark(): void
    {
        $dept = Department::create(['name' => 'Policy Dept ' . Str::random(4)]);
        $requester = $this->makeUser(['department_id' => $dept->id]);
        $resolver1 = $this->makeUser(['department_id' => $dept->id]);
        $resolver2 = $this->makeUser(['department_id' => $dept->id]);
        $product = $this->makeProduct(['details' => ['Existing Detail']]);

        $rule = TodoCreationRule::create([
            'name' => 'Draft Confirmation AND Rule',
            'model_type' => Order::class,
            'trigger_type' => 'created',
            'trigger_pointer' => ['status_id' => 1],
            'department_id' => $dept->id,
            'assignee_scope_type' => 'specific',
            'assignee_scope_ids' => [$resolver1->id, $resolver2->id],
            'completion_logic' => 'and',
            'target_status_id' => 2,
            'editable_fields' => ['confirmed_qty'],
            'allow_skip_approval' => true,
            'is_active' => true,
        ]);

        // 1. Create multi-line order with brand new product detail
        $response = $this->actingAs($requester)->postJson('/order/add-order', [
            'priority_id' => $this->priority->id,
            'department_id' => $dept->id,
            'note' => 'Initial draft',
            'lines' => [
                [
                    'product_id' => $product->id,
                    'product_detail' => 'Brand New Detail',
                    'counter_stock' => 3,
                    'weight_min' => 2.5,
                    'weight_max' => 3.5,
                    'size_min' => '16',
                    'size_max' => '18',
                    'requested_qty' => 10,
                ],
            ],
        ]);

        $response->assertCreated();
        $orderId = $response->json('order_id');
        $order = Order::with('lines')->findOrFail($orderId);
        $line = $order->lines->first();

        // New detail was appended to products.details JSON
        $this->assertContains('Brand New Detail', $product->fresh()->details);
        $this->assertEquals(3, $line->counter_stock);
        $this->assertEquals(10, $line->requested_qty);

        // Two sibling Todos were generated by the rule
        $todos = TodoList::where('todo_creation_rule_id', $rule->id)->get();
        $this->assertCount(2, $todos);

        $todo1 = $todos->firstWhere('assigned_user_id', $resolver1->id);
        $todo2 = $todos->firstWhere('assigned_user_id', $resolver2->id);

        // Unauthorized field edit is rejected with 422
        $this->actingAs($resolver1)->patchJson("/todo/tasks/{$todo1->id}/close", [
            'skip_approval' => true,
            'proposed_changes' => ['lines' => [$line->id => ['approved_qty' => 5]]],
        ])->assertStatus(422);

        // Resolver 1 closes with skip_approval=true and edits confirmed_qty=7 -> Order stays Status 1 (AND logic!)
        $this->actingAs($resolver1)->patchJson("/todo/tasks/{$todo1->id}/close", [
            'skip_approval' => true,
            'remark' => 'First confirmer ok',
            'proposed_changes' => ['lines' => [$line->id => ['confirmed_qty' => 7]]],
        ])->assertOk()->assertJsonPath('transitioned', false);

        $this->assertEquals(1, $order->fresh()->status_id);
        $this->assertEquals(7, $line->fresh()->confirmed_qty);

        // Resolver 2 closes -> All batch Todos done -> Order transitions to Status 2 with Validator Remark!
        $this->actingAs($resolver2)->patchJson("/todo/tasks/{$todo2->id}/close", [
            'skip_approval' => true,
            'remark' => 'Final validator approval remark',
        ])->assertOk()->assertJsonPath('transitioned', true)->assertJsonPath('new_status_id', 2);

        $order->refresh();
        $this->assertEquals(2, $order->status_id);
        $this->assertEquals('Final validator approval remark', $order->validator_remark);
        $this->assertDatabaseHas('order_histories', [
            'order_id' => $order->id,
            'status_id' => 2,
            'validator_remark' => 'Final validator approval remark',
        ]);
    }

    public function test_or_logic_transitions_on_first_close_and_auto_closes_sibling(): void
    {
        $dept = Department::create(['name' => 'OR Dept ' . Str::random(4)]);
        $requester = $this->makeUser(['department_id' => $dept->id]);
        $r1 = $this->makeUser(['department_id' => $dept->id]);
        $r2 = $this->makeUser(['department_id' => $dept->id]);
        $product = $this->makeProduct();

        $rule = TodoCreationRule::create([
            'name' => 'OR Rule',
            'model_type' => Order::class,
            'trigger_type' => 'created',
            'trigger_pointer' => ['status_id' => 1],
            'department_id' => $dept->id,
            'assignee_scope_type' => 'specific',
            'assignee_scope_ids' => [$r1->id, $r2->id],
            'completion_logic' => 'or',
            'target_status_id' => 2,
            'allow_skip_approval' => true,
            'is_active' => true,
        ]);

        $res = $this->actingAs($requester)->postJson('/order/add-order', [
            'priority_id' => $this->priority->id,
            'department_id' => $dept->id,
            'lines' => [[
                'product_id' => $product->id,
                'counter_stock' => 0,
                'weight_min' => 1,
                'weight_max' => 2,
                'requested_qty' => 5,
            ]],
        ])->assertCreated();

        $order = Order::findOrFail($res->json('order_id'));
        $todos = TodoList::where('todo_creation_rule_id', $rule->id)->get();
        $t1 = $todos->firstWhere('assigned_user_id', $r1->id);
        $t2 = $todos->firstWhere('assigned_user_id', $r2->id);

        $this->actingAs($r1)->patchJson("/todo/tasks/{$t1->id}/close", [
            'skip_approval' => true,
            'remark' => 'OR quick close',
        ])->assertOk()->assertJsonPath('transitioned', true);

        $this->assertEquals(2, $order->fresh()->status_id);
        $this->assertTrue($t2->fresh()->isClosed());
    }

    public function test_approver_qty_diff_schedules_two_week_reorder_and_command_activates_it(): void
    {
        $dept = Department::create(['name' => 'Diff Dept ' . Str::random(4)]);
        $requester = $this->makeUser(['department_id' => $dept->id]);
        $resolver = $this->makeUser(['department_id' => $dept->id]);
        $confirmerApprover = $this->makeUser(['department_id' => $dept->id]);
        $product = $this->makeProduct();

        $rule = TodoCreationRule::create([
            'name' => 'Approval Qty Check',
            'model_type' => Order::class,
            'trigger_type' => 'created',
            'trigger_pointer' => ['status_id' => 1],
            'department_id' => $dept->id,
            'assignee_scope_type' => 'specific',
            'assignee_scope_ids' => [$resolver->id],
            'approver_scope_type' => 'specific',
            'approver_scope_ids' => [$confirmerApprover->id],
            'completion_logic' => 'and',
            'target_status_id' => 4,
            'editable_fields' => ['approved_qty'],
            'allow_skip_approval' => true, // allowed, but resolver unchecks it!
            'is_active' => true,
        ]);

        $res = $this->actingAs($requester)->postJson('/order/add-order', [
            'priority_id' => $this->priority->id,
            'department_id' => $dept->id,
            'lines' => [[
                'product_id' => $product->id,
                'counter_stock' => 2,
                'weight_min' => 4.0,
                'weight_max' => 5.0,
                'requested_qty' => 7,
            ]],
        ])->assertCreated();

        $order = Order::with('lines')->findOrFail($res->json('order_id'));
        $line = $order->lines->first();
        $line->update(['confirmed_qty' => 7]);
        $todo = TodoList::where('todo_creation_rule_id', $rule->id)->firstOrFail();

        // Resolver reduces approved_qty 7 -> 5 and unchecks skip_approval -> staged for Rule Approver
        $closeRes = $this->actingAs($resolver)->patchJson("/todo/tasks/{$todo->id}/close", [
            'skip_approval' => false,
            'remark' => 'Only 5 available now',
            'proposed_changes' => ['lines' => [$line->id => ['approved_qty' => 5]]],
        ])->assertOk()->assertJsonPath('mode', 'pending_approval');

        $commentId = $closeRes->json('comment_id');
        // Not yet mutated before approval
        $this->assertNull($line->fresh()->approved_qty);

        // Rule Approver accepts AND schedules reorder for diff qty (2) after 14 days
        $approveRes = $this->actingAs($confirmerApprover)->postJson("/todo/task-comments/{$commentId}/respond", [
            'action' => 'accept',
            'reason' => 'Accepted 5, schedule remaining 2 after 2 weeks',
            'recreate_diff_after_weeks' => true,
            'schedule_days' => 14,
        ])->assertOk();

        $scheduledOrderId = $approveRes->json('scheduled_order_id');
        $this->assertNotNull($scheduledOrderId);
        $this->assertEquals(5, $line->fresh()->approved_qty);
        $this->assertEquals(4, $order->fresh()->status_id);

        $scheduledOrder = Order::with('lines')->findOrFail($scheduledOrderId);
        $this->assertTrue($scheduledOrder->is_scheduled);
        $this->assertEquals(2, $scheduledOrder->lines->first()->requested_qty);
        // No Todos fired yet for scheduled order
        $this->assertCount(0, $scheduledOrder->todoReferences);

        // Fast-forward scheduled_for and run artisan command -> activates order and fires rule!
        $scheduledOrder->update(['scheduled_for' => now()->subMinute()]);
        $this->artisan('orders:process-scheduled')->assertSuccessful();

        $this->assertFalse($scheduledOrder->fresh()->is_scheduled);
        $this->assertGreaterThan(0, $scheduledOrder->fresh()->todoReferences()->count());
    }

    public function test_arrival_shortfall_close_generates_or_skips_backorder_and_analysis_metrics_work(): void
    {
        $dept = Department::create(['name' => 'Analysis Dept ' . Str::random(4)]);
        $user = $this->makeUser(['department_id' => $dept->id]);
        $product = $this->makeProduct();
        $supplier = Supplier::first() ?: Supplier::create(['name' => 'Gold Supplier']);
        $quality = Quality::first() ?: Quality::create(['name' => '999']);
        $design = Design::first() ?: Design::create(['name' => 'Classic']);

        $sp = SupplierProduct::create([
            'supplier_id' => $supplier->id,
            'product_id' => $product->id,
            'quality_id' => $quality->id,
            'design_id' => $design->id,
            'detail' => 'Standard',
            'color' => 'Gold',
            'weight' => 4,
            'weight_in_kpy' => '0',
            'min_ar_date' => now()->addDays(5)->toDateString(),
            'max_ar_date' => now()->addDays(10)->toDateString(),
            'product_remark' => '',
            'remark' => '',
        ]);

        // Order with confirmed=7, arrived=5, return=1
        $order = Order::create([
            'user_id' => $user->id,
            'branch_id' => $this->branch->id,
            'department_id' => $dept->id,
            'priority_id' => $this->priority->id,
            'status_id' => 6,
            'qty' => 7,
            'counterstock' => 1,
        ]);

        $line = OrderLine::create([
            'order_id' => $order->id,
            'product_id' => $product->id,
            'odoo_reference_snapshot' => $product->odoo_reference,
            'product_name_snapshot' => $product->product_name,
            'counter_stock' => 1,
            'weight_min' => 3.0,
            'weight_max' => 5.0,
            'requested_qty' => 7,
            'confirmed_qty' => 7,
            'qty' => 7,
            'arrived_qty' => 5,
            'return_qty' => 1,
            'closed_qty' => 5,
        ]);

        ApprovedOrder::create([
            'order_id' => $order->id,
            'order_line_id' => $line->id,
            'supplier_product_id' => $sp->id,
            'approve_note' => 'Approved',
            'to_order_date' => now()->toDateString(),
            'expected_arrival_date' => now()->addDays(10)->toDateString(),
            'youktwat' => 0,
            'youktwat_in_kpy' => '0',
            'laukkha' => 0,
        ]);

        // Record a direct arrival without an order
        app(ProductMovementService::class)->recordDirectArrival([
            'product_id' => $product->id,
            'qty' => 3,
            'department_id' => $dept->id,
            'branch_id' => $this->branch->id,
            'actual_weight_g' => 12.0,
        ], $user);

        // Without order.close permission, closing directly must be forbidden (legacy position does not bypass)
        $this->actingAs($user)->postJson("/order/orders/{$order->id}/close", [
            'generate_shortfall_order' => true,
            'remark' => 'Should be forbidden',
        ])->assertForbidden();

        // Grant Spatie order.close permission and close with auto-generate shortfall backorder (7 - 5 = 2)
        $user->givePermissionTo('order.close');
        $closeRes = $this->actingAs($user)->postJson("/order/orders/{$order->id}/close", [
            'generate_shortfall_order' => true,
            'remark' => 'Shortfall 2 auto-reordered',
        ])->assertOk();

        $backorderId = $closeRes->json('generated_backorder_id');
        $this->assertNotNull($backorderId);
        $backorder = Order::with('lines')->findOrFail($backorderId);
        $this->assertEquals(2, $backorder->lines->first()->requested_qty);
        $this->assertFalse($backorder->is_scheduled);

        // Run OrderAnalysisService on this department
        $analysis = app(OrderAnalysisService::class)->getAnalysis(['department_id' => $dept->id]);
        $this->assertGreaterThanOrEqual(2, $analysis['summary']['total_orders']);

        // Supplier error rate: 1 returned / 5 arrived = 20%
        $supMetric = collect($analysis['supplier_error_rates'])->firstWhere('supplier_id', $supplier->id);
        $this->assertNotNull($supMetric);
        $this->assertEquals(20.0, $supMetric['error_rate_pct']);

        // Direct arrival movement is reflected
        $pm = collect($analysis['product_movements'])->firstWhere('product_id', $product->id);
        $this->assertNotNull($pm);
        $this->assertEquals(3, $pm['direct_arrived_qty']);
    }
}
