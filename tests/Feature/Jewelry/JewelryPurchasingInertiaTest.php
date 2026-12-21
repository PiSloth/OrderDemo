<?php

namespace Tests\Feature\Jewelry;

use App\Models\Branch;
use App\Models\GroupNumber;
use App\Models\GroupNumberComment;
use App\Models\ItemCategory;
use App\Models\JewelryItem;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class JewelryPurchasingInertiaTest extends TestCase
{
    use DatabaseTransactions;

    protected User $user;
    protected Branch $branch;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->branch = Branch::query()->firstOrCreate(
            ['name' => 'Test Jewelry Branch'],
            ['is_jewelry_shop' => true]
        );
        if (!$this->branch->is_jewelry_shop) {
            $this->branch->update(['is_jewelry_shop' => true]);
        }
    }

    public function test_groups_index_renders_inertia_page(): void
    {
        $group = GroupNumber::create([
            'number' => 'JV-TEST-001',
            'po_reference' => 'PO-TEST-001',
            'purchase_by' => $this->user->id,
            'is_purchase' => false,
            'purchase_status' => 'not_started',
        ]);

        JewelryItem::create([
            'group_number_id' => $group->id,
            'branch_id' => $this->branch->id,
            'product_name' => 'Test Ring',
            'quality' => '999 24 K',
            'total_weight' => 5.500,
            'kyauk_weight' => 0.250,
            'goldsmith_deduction' => 0.500,
            'goldsmith_labor_fee' => 10000,
            'barcode' => 'TESTBC001',
            'batch_id' => 1,
            'is_register' => false,
        ]);

        $response = $this->actingAs($this->user)->get('/jewelry/groups');

        $response->assertStatus(200);
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Jewelry/Groups/Index')
            ->has('groups.data')
            ->has('branches')
            ->has('categories')
            ->has('productNames')
            ->has('qualityNames')
        );
    }

    public function test_group_show_renders_inertia_page(): void
    {
        $group = GroupNumber::create([
            'number' => 'JV-TEST-002',
            'po_reference' => 'PO-TEST-002',
            'purchase_by' => $this->user->id,
            'is_purchase' => false,
            'purchase_status' => 'processing',
            'started_at' => now()->subMinutes(5),
        ]);

        JewelryItem::create([
            'group_number_id' => $group->id,
            'branch_id' => $this->branch->id,
            'product_name' => 'Test Necklace',
            'quality' => '999 24 K',
            'total_weight' => 10.000,
            'kyauk_weight' => 0.000,
            'goldsmith_deduction' => 0.750,
            'goldsmith_labor_fee' => 25000,
            'barcode' => 'TESTBC002',
            'batch_id' => 1,
            'is_register' => false,
        ]);

        $response = $this->actingAs($this->user)->get("/jewelry/groups/{$group->id}");

        $response->assertStatus(200);
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Jewelry/Groups/Show')
            ->where('group.id', $group->id)
            ->where('group.number', 'JV-TEST-002')
            ->has('items', 1)
            ->has('batchSummaries', 1)
            ->has('footer')
            ->has('comments')
        );
    }

    public function test_dashboard_renders_inertia_page(): void
    {
        $response = $this->actingAs($this->user)->get('/jewelry/dashboard');

        $response->assertStatus(200);
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Jewelry/Dashboard')
            ->has('branches')
            ->has('categories')
            ->has('purchaseStatusChart.labels', 3)
            ->has('registerStatusChart.labels', 2)
            ->has('dailyBootcampHistory', 4)
            ->has('today')
            ->has('predictive')
        );
    }

    public function test_category_crud_and_product_mapping(): void
    {
        $group = GroupNumber::create([
            'number' => 'JV-TEST-003',
            'purchase_status' => 'not_started',
        ]);

        $item = JewelryItem::create([
            'group_number_id' => $group->id,
            'branch_id' => $this->branch->id,
            'product_name' => 'Unique Test Bracelet',
            'quality' => '999 24 K',
            'total_weight' => 7.000,
            'kyauk_weight' => 0.000,
            'goldsmith_deduction' => 0.300,
            'goldsmith_labor_fee' => 12000,
            'barcode' => 'TESTBC003',
            'batch_id' => 1,
            'is_register' => false,
        ]);

        $this->actingAs($this->user)
            ->post('/jewelry/categories', ['name' => 'Test Cat XYZ'])
            ->assertRedirect();

        $category = ItemCategory::where('name', 'Test Cat XYZ')->firstOrFail();

        $this->actingAs($this->user)
            ->put("/jewelry/categories/{$category->id}", ['name' => 'Test Cat Updated'])
            ->assertRedirect();

        $this->assertEquals('Test Cat Updated', $category->fresh()->name);

        $this->actingAs($this->user)
            ->post('/jewelry/categories/mapping', [
                'product_name' => 'Unique Test Bracelet',
                'category_id' => $category->id,
                'branch_id' => $this->branch->id,
            ])
            ->assertRedirect();

        $this->assertEquals($category->id, $item->fresh()->item_category_id);

        $this->actingAs($this->user)
            ->getJson('/jewelry/categories/mapping-lookup?product_name=Unique+Test+Bracelet&branch_id=' . $this->branch->id)
            ->assertOk()
            ->assertJson(['item_category_id' => $category->id]);

        $this->actingAs($this->user)
            ->delete("/jewelry/categories/{$category->id}")
            ->assertRedirect();

        $this->assertNull(ItemCategory::find($category->id));
    }

    public function test_group_workflow_actions(): void
    {
        $group = GroupNumber::create([
            'number' => 'JV-TEST-004',
            'purchase_status' => 'not_started',
        ]);

        $item = JewelryItem::create([
            'group_number_id' => $group->id,
            'branch_id' => $this->branch->id,
            'product_name' => 'Test Earring',
            'quality' => '999 24 K',
            'total_weight' => 3.000,
            'kyauk_weight' => 0.100,
            'goldsmith_deduction' => 0.200,
            'goldsmith_labor_fee' => 8000,
            'barcode' => 'TESTBC004',
            'batch_id' => 1,
            'is_register' => false,
        ]);

        // Start
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/start")
            ->assertRedirect();
        $this->assertNotNull($group->fresh()->started_at);
        $this->assertEquals('processing', $group->fresh()->purchase_status);

        // Save PO reference (should log a comment)
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/po-reference", ['po_reference' => 'PO-WORKFLOW-1'])
            ->assertRedirect();
        $this->assertEquals('PO-WORKFLOW-1', $group->fresh()->po_reference);
        $this->assertTrue(
            GroupNumberComment::where('group_number_id', $group->id)
                ->where('content', 'PO reference added: PO-WORKFLOW-1')
                ->exists()
        );

        // Cannot finish before posting batch
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/finish", ['po_reference' => 'PO-WORKFLOW-1'])
            ->assertRedirect()
            ->assertSessionHas('error');
        $this->assertNotEquals('done', $group->fresh()->purchase_status);

        // Post batch 1
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/batches/1/post", ['is_post' => true])
            ->assertRedirect();

        // Finish succeeds
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/finish", ['po_reference' => 'PO-WORKFLOW-1'])
            ->assertRedirect()
            ->assertSessionHas('message', 'Group finished.');
        $this->assertEquals('done', $group->fresh()->purchase_status);
        $this->assertTrue($group->fresh()->is_purchase);

        // Toggle register on then off, then registerItem
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/items/{$item->id}/toggle-register")
            ->assertRedirect();
        $this->assertTrue($item->fresh()->is_register);

        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/items/{$item->id}/toggle-register")
            ->assertRedirect();
        $this->assertFalse($item->fresh()->is_register);

        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/items/{$item->id}/register")
            ->assertRedirect();
        $this->assertTrue($item->fresh()->is_register);

        // Add comment
        $this->actingAs($this->user)
            ->post("/jewelry/groups/{$group->id}/comments", ['content' => 'Manual workflow note'])
            ->assertRedirect();
        $this->assertTrue(
            GroupNumberComment::where('group_number_id', $group->id)
                ->where('content', 'Manual workflow note')
                ->exists()
        );
    }

    public function test_export_options_and_xlsx_download_marks_registered(): void
    {
        $group = GroupNumber::create([
            'number' => 'JV-TEST-005',
            'po_reference' => 'PO-EXPORT-UNIQUE-99',
            'purchase_status' => 'done',
            'is_purchase' => true,
        ]);

        $item = JewelryItem::create([
            'group_number_id' => $group->id,
            'branch_id' => $this->branch->id,
            'product_name' => 'Export Test Ring',
            'quality' => '999 24 K',
            'total_weight' => 4.250,
            'kyauk_weight' => 0.100,
            'goldsmith_deduction' => 0.300,
            'goldsmith_labor_fee' => 15000,
            'profit_labor_fee' => 5000,
            'stone_price' => 20000,
            'profit_loss' => 0.50,
            'barcode' => 'EXPORTBC99',
            'batch_id' => 1,
            'is_register' => false,
        ]);

        $this->actingAs($this->user)
            ->getJson('/jewelry/groups/export-options?po_refs[]=PO-EXPORT-UNIQUE-99')
            ->assertOk()
            ->assertJsonPath('matched_count', 1)
            ->assertJsonPath('preview_items.0.barcode', 'EXPORTBC99');

        $this->actingAs($this->user)
            ->postJson('/jewelry/groups/export', [])
            ->assertStatus(422);

        $download = $this->actingAs($this->user)
            ->post('/jewelry/groups/export', [
                'po_refs' => ['PO-EXPORT-UNIQUE-99'],
            ]);

        $download->assertOk();
        $this->assertTrue($item->fresh()->is_register);
        $this->assertEquals($this->user->id, $item->fresh()->register_by_id);
    }
}
