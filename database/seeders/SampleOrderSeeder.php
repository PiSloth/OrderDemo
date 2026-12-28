<?php

namespace Database\Seeders;

use App\Models\ApprovedOrder;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Design;
use App\Models\Grade;
use App\Models\Location;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\Priority;
use App\Models\Product;
use App\Models\ProductArrival;
use App\Models\ProductArrivalLine;
use App\Models\ProductArrivalOrderMapping;
use App\Models\ProductMovement;
use App\Models\Quality;
use App\Models\RequestedOrder;
use App\Models\Status;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\SupplierPurchaseOrder;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Seeds 10 sample Orders with exactly 20 OrderLines spanning all 8 statuses (1..8),
 * including sample Products, Suppliers, SupplierProducts, RequestedOrders,
 * ApprovedOrders, SupplierPurchaseOrders, ProductArrivals, Mappings, Histories,
 * and ProductMovements.
 *
 * Usage:
 *   php artisan db:seed --class=SampleOrderSeeder
 */
class SampleOrderSeeder extends Seeder
{
    public function run(): void
    {
        DB::transaction(function () {
            $user = User::first() ?? User::factory()->create([
                'name' => 'Sample Order User',
                'email' => 'sample-order@example.com',
            ]);

            $branches = Branch::orderBy('id')->get();
            if ($branches->isEmpty()) {
                $branches = collect([
                    Branch::create(['name' => 'Main Branch']),
                ]);
            }

            $departments = Department::orderBy('id')->get();
            $priorities = Priority::orderBy('id')->get();
            $grades = Grade::orderBy('id')->get();
            $location = Location::first();

            // Ensure all 8 statuses exist
            $defaultStatuses = [
                1 => 'မကြာသေးမီက',
                2 => 'Inventory ကအသိအမှတ်ပြုသည်',
                3 => 'AGM သို့တင်ပြထားသည်',
                4 => 'AGM မှဝယ်ယူရန် ခွင့်ပြုပေးသည်',
                5 => 'Supplier သို့မှာထားသည်',
                6 => 'ပစ္စည်းရောက်ရှိပါပြီ',
                7 => 'သက်ဆိုင်ရာကောင်တာသို့ ပစ္စည်းရောက်ရှိပြီး',
                8 => 'ငြင်းပယ်လိုက်တယ်',
            ];
            foreach ($defaultStatuses as $id => $name) {
                Status::firstOrCreate(['id' => $id], ['name' => $name]);
            }

            // Ensure Quality & Design exist for SupplierProduct
            $quality = Quality::first() ?? Quality::create(['name' => 'Standard 15P']);
            $design = Design::first() ?? Design::create(['name' => 'Classic']);

            // Ensure sample Suppliers exist
            $supplierSeeds = [
                ['name' => 'Shwe Hintha Goldsmith', 'address' => 'Yangon, Pabedan Township', 'phone' => '09-5100101', 'error_rate' => 1.5],
                ['name' => 'Yadanar Aung Workshop', 'address' => 'Mandalay, Chanayethazan', 'phone' => '09-5100202', 'error_rate' => 2.0],
                ['name' => 'Golden Crown Jewelry', 'address' => 'Yangon, Latha Township', 'phone' => '09-5100303', 'error_rate' => 1.0],
                ['name' => 'Mya Thida Gold Craft', 'address' => 'Bago, Main Road', 'phone' => '09-5100404', 'error_rate' => 2.5],
            ];
            $suppliers = collect();
            foreach ($supplierSeeds as $sData) {
                $suppliers->push(Supplier::firstOrCreate(['name' => $sData['name']], $sData));
            }

            // Ensure sample Products exist
            $productSeeds = [
                ['odoo_reference' => 'SMPL-NK-001', 'product_name' => '15P Box Chain Necklace 18"', 'item_name' => 'Necklace', 'gold_type' => '15P', 'category' => 'Chain', 'length' => '18"', 'details' => ['Plain', 'Diamond Cut']],
                ['odoo_reference' => 'SMPL-NK-002', 'product_name' => '16P Rope Chain Necklace 20"', 'item_name' => 'Necklace', 'gold_type' => '16P', 'category' => 'Chain', 'length' => '20"', 'details' => ['Twisted', 'Heavy']],
                ['odoo_reference' => 'SMPL-RG-003', 'product_name' => '18K Solitaire Ring', 'item_name' => 'Ring', 'gold_type' => '18K', 'category' => 'Ring', 'length' => 'Std', 'details' => ['Rose Gold', 'White Gold']],
                ['odoo_reference' => 'SMPL-RG-004', 'product_name' => '15P Floral Band Ring', 'item_name' => 'Ring', 'gold_type' => '15P', 'category' => 'Ring', 'length' => 'Std', 'details' => ['Engraved', 'Matte']],
                ['odoo_reference' => 'SMPL-BG-005', 'product_name' => '15P Oval Hinged Bangle', 'item_name' => 'Bangle', 'gold_type' => '15P', 'category' => 'Bangle', 'length' => '58mm', 'details' => ['Polish', 'Sandblast']],
                ['odoo_reference' => 'SMPL-BG-006', 'product_name' => '16P Twisted Wire Bangle', 'item_name' => 'Bangle', 'gold_type' => '16P', 'category' => 'Bangle', 'length' => '60mm', 'details' => ['Double Wire']],
                ['odoo_reference' => 'SMPL-ER-007', 'product_name' => '15P Drop Leaf Earring', 'item_name' => 'Earring', 'gold_type' => '15P', 'category' => 'Earring', 'length' => '25mm', 'details' => ['Hook', 'Stud']],
                ['odoo_reference' => 'SMPL-ER-008', 'product_name' => '18K Pearl Stud Earring', 'item_name' => 'Earring', 'gold_type' => '18K', 'category' => 'Earring', 'length' => '10mm', 'details' => ['Freshwater Pearl']],
                ['odoo_reference' => 'SMPL-BR-009', 'product_name' => '15P Cuban Link Bracelet 7"', 'item_name' => 'Bracelet', 'gold_type' => '15P', 'category' => 'Bracelet', 'length' => '7"', 'details' => ['Box Clasp', 'Lobster Clasp']],
                ['odoo_reference' => 'SMPL-PD-010', 'product_name' => '16P Lotus Gold Pendant', 'item_name' => 'Pendant', 'gold_type' => '16P', 'category' => 'Pendant', 'length' => '22mm', 'details' => ['Hollow', 'Solid']],
            ];
            $products = collect();
            foreach ($productSeeds as $pData) {
                $products->push(Product::firstOrCreate(
                    ['odoo_reference' => $pData['odoo_reference']],
                    array_merge($pData, ['source_product_key' => strtolower($pData['odoo_reference'])])
                ));
            }

            // Ensure SupplierProducts link each product to 2 suppliers
            $supplierProductsByProduct = [];
            foreach ($products as $idx => $product) {
                $s1 = $suppliers[$idx % $suppliers->count()];
                $s2 = $suppliers[($idx + 1) % $suppliers->count()];

                foreach ([$s1, $s2] as $sIdx => $supplier) {
                    $sp = SupplierProduct::firstOrCreate(
                        [
                            'supplier_id' => $supplier->id,
                            'product_id' => $product->id,
                        ],
                        [
                            'quality_id' => $quality->id,
                            'design_id' => $design->id,
                            'detail' => $product->details[0] ?? 'Standard',
                            'color' => 'Yellow Gold',
                            'weight' => round(3.5 + ($idx * 0.4), 2),
                            'weight_in_kpy' => '0K 2P 4Y',
                            'youktwat' => round(0.15 + ($sIdx * 0.05), 3),
                            'youktwat_in_kpy' => $sIdx === 0 ? '0K 0P 2Y' : '0K 0P 3Y',
                            'laukkha' => 15000 + ($idx * 2000) + ($sIdx * 3000),
                            'min_ar_date' => Carbon::now()->addDays(7)->toDateString(),
                            'max_ar_date' => Carbon::now()->addDays(14)->toDateString(),
                            'lead_time_days' => 10 + ($sIdx * 3),
                            'product_remark' => 'Sample supplier quote',
                        ]
                    );
                    $supplierProductsByProduct[$product->id][] = $sp;
                }
            }

            // 10 Orders totaling exactly 20 OrderLines across all 8 statuses (1..8)
            // Breakdown:
            //  Status 1 (New):       3 lines (Order 1: 2 active + 1 canceled line)
            //  Status 2 (Confirmed): 3 lines (Order 2: 1 with supplier quote + 2 pending attachment)
            //  Status 3 (Requested): 2 lines (Order 3: 2 lines with RequestedOrder quotes)
            //  Status 4 (Approved):  3 lines (Order 4: 3 lines with ApprovedOrder ready to issue SPO)
            //  Status 5 (Ordered):   3 lines (Order 5: 2 lines on SPO #1, Order 6: 1 line on SPO #2)
            //  Status 6 (Arrived):   2 lines (Order 7: 2 lines on SPO #3 + ProductArrival + un-transferred mapping)
            //  Status 7 (Closed):    2 lines (Order 8: 2 lines on closed SPO #4 + ProductArrival + transferred mapping)
            //  Status 8 (Canceled):  2 lines (Order 9: 1 line, Order 10: 1 line)
            // Total = 3 + 3 + 2 + 3 + 2 + 1 + 2 + 2 + 1 + 1 = 20 lines
            $orderConfigs = [
                [
                    'status' => 1,
                    'days_ago' => 1,
                    'note' => 'Sample Status 1 (New) — includes 1 canceled line',
                    'remark' => null,
                    'lines' => [
                        ['product_idx' => 0, 'qty' => 8, 'w_min' => 3.5, 'w_max' => 4.2, 'line_status' => null, 'note' => 'Urgent counter replenishment'],
                        ['product_idx' => 1, 'qty' => 5, 'w_min' => 5.0, 'w_max' => 5.8, 'line_status' => null, 'note' => 'Standard display stock'],
                        ['product_idx' => 2, 'qty' => 4, 'w_min' => 2.2, 'w_max' => 2.8, 'line_status' => 'canceled', 'note' => 'Single line canceled before confirmation'],
                    ],
                ],
                [
                    'status' => 2,
                    'days_ago' => 3,
                    'note' => 'Sample Status 2 (Confirmed / Pending Supplier Attachment)',
                    'remark' => 'Inventory verified stock levels',
                    'lines' => [
                        ['product_idx' => 3, 'qty' => 10, 'w_min' => 2.5, 'w_max' => 3.0, 'attach_quote' => true, 'note' => 'Supplier quote attached'],
                        ['product_idx' => 4, 'qty' => 6, 'w_min' => 8.0, 'w_max' => 9.5, 'attach_quote' => false, 'note' => 'Waiting for supplier attachment'],
                        ['product_idx' => 5, 'qty' => 4, 'w_min' => 7.2, 'w_max' => 8.4, 'attach_quote' => false, 'note' => 'Waiting for supplier attachment'],
                    ],
                ],
                [
                    'status' => 3,
                    'days_ago' => 5,
                    'note' => 'Sample Status 3 (Requested to AGM)',
                    'remark' => 'Submitted to AGM for approval',
                    'lines' => [
                        ['product_idx' => 6, 'qty' => 12, 'w_min' => 1.8, 'w_max' => 2.4, 'note' => 'High seasonal demand'],
                        ['product_idx' => 7, 'qty' => 8, 'w_min' => 1.5, 'w_max' => 2.0, 'note' => 'Bridal collection restock'],
                    ],
                ],
                [
                    'status' => 4,
                    'days_ago' => 7,
                    'note' => 'Sample Status 4 (Approved by AGM — ready to issue SPO)',
                    'remark' => 'Approved by AGM for supplier purchase',
                    'lines' => [
                        ['product_idx' => 8, 'qty' => 6, 'w_min' => 6.0, 'w_max' => 7.2, 'note' => 'Ready for SPO creation'],
                        ['product_idx' => 9, 'qty' => 10, 'w_min' => 2.0, 'w_max' => 2.6, 'note' => 'Ready for SPO creation'],
                        ['product_idx' => 0, 'qty' => 5, 'w_min' => 3.6, 'w_max' => 4.4, 'note' => 'Approved repeat batch'],
                    ],
                ],
                [
                    'status' => 5,
                    'days_ago' => 10,
                    'note' => 'Sample Status 5 (Ordered — SPO #1 issued to supplier)',
                    'remark' => 'PO issued to supplier',
                    'spo_group' => 'spo_ordered_1',
                    'lines' => [
                        ['product_idx' => 1, 'qty' => 7, 'w_min' => 5.2, 'w_max' => 6.0, 'note' => 'In production at workshop'],
                        ['product_idx' => 4, 'qty' => 5, 'w_min' => 8.2, 'w_max' => 9.0, 'note' => 'Expected delivery next week'],
                    ],
                ],
                [
                    'status' => 5,
                    'days_ago' => 9,
                    'note' => 'Sample Status 5 (Ordered — SPO #2 issued to supplier)',
                    'remark' => 'PO issued to supplier',
                    'spo_group' => 'spo_ordered_2',
                    'lines' => [
                        ['product_idx' => 2, 'qty' => 9, 'w_min' => 2.4, 'w_max' => 3.0, 'note' => 'Awaiting arrival'],
                    ],
                ],
                [
                    'status' => 6,
                    'days_ago' => 15,
                    'note' => 'Sample Status 6 (Arrived — mapped to arrival, pending counter close)',
                    'remark' => 'Goods arrived and mapped',
                    'spo_group' => 'spo_arrived',
                    'lines' => [
                        ['product_idx' => 3, 'qty' => 8, 'w_min' => 2.6, 'w_max' => 3.1, 'arrived_qty' => 8, 'return_qty' => 1, 'note' => '7 good, 1 returned'],
                        ['product_idx' => 6, 'qty' => 10, 'w_min' => 1.9, 'w_max' => 2.3, 'arrived_qty' => 10, 'return_qty' => 0, 'note' => 'Full batch arrived'],
                    ],
                ],
                [
                    'status' => 7,
                    'days_ago' => 22,
                    'note' => 'Sample Status 7 (Closed — transferred to counter & SPO fully closed)',
                    'remark' => 'All items transferred to counter and closed',
                    'spo_group' => 'spo_closed',
                    'lines' => [
                        ['product_idx' => 5, 'qty' => 6, 'w_min' => 7.5, 'w_max' => 8.5, 'arrived_qty' => 6, 'closed_qty' => 6, 'note' => 'Transferred to counter'],
                        ['product_idx' => 8, 'qty' => 4, 'w_min' => 6.2, 'w_max' => 7.0, 'arrived_qty' => 4, 'closed_qty' => 4, 'note' => 'Transferred to counter'],
                    ],
                ],
                [
                    'status' => 8,
                    'days_ago' => 12,
                    'note' => 'Sample Status 8 (Canceled — design discontinued)',
                    'remark' => 'Canceled due to supplier capacity',
                    'lines' => [
                        ['product_idx' => 7, 'qty' => 6, 'w_min' => 1.6, 'w_max' => 2.1, 'note' => 'Order canceled'],
                    ],
                ],
                [
                    'status' => 8,
                    'days_ago' => 6,
                    'note' => 'Sample Status 8 (Canceled — duplicate branch request)',
                    'remark' => 'Duplicate request canceled by inventory',
                    'lines' => [
                        ['product_idx' => 9, 'qty' => 8, 'w_min' => 2.1, 'w_max' => 2.7, 'note' => 'Duplicate request'],
                    ],
                ],
            ];

            $createdOrders = 0;
            $createdLines = 0;
            $statusLineCounts = array_fill(1, 8, 0);

            foreach ($orderConfigs as $orderIdx => $cfg) {
                $statusId = $cfg['status'];
                $branch = $branches[$orderIdx % $branches->count()];
                $dept = $departments->isNotEmpty() ? $departments[$orderIdx % $departments->count()] : null;
                $priority = $priorities->isNotEmpty() ? $priorities[$orderIdx % $priorities->count()] : null;
                $grade = $grades->isNotEmpty() ? $grades[$orderIdx % $grades->count()] : null;
                $createdAt = Carbon::now()->subDays($cfg['days_ago'])->setTime(9 + ($orderIdx % 6), 15);

                $order = Order::create([
                    'branch_id' => $branch->id,
                    'department_id' => $dept?->id,
                    'user_id' => $user->id,
                    'priority_id' => $priority?->id,
                    'grade_id' => $grade?->id,
                    'status_id' => $statusId,
                    'qty' => 0,
                    'counterstock' => 0,
                    'note' => $cfg['note'],
                    'validator_remark' => $cfg['remark'],
                    'validated_by_user_id' => $statusId >= 2 ? $user->id : null,
                    'validated_at' => $statusId >= 2 ? $createdAt->copy()->addHours(4) : null,
                    'created_at' => $createdAt,
                    'updated_at' => $createdAt->copy()->addHours(2),
                ]);

                // Create SupplierPurchaseOrder for statuses 5, 6, 7
                $spo = null;
                $arrival = null;
                if ($statusId >= 5 && $statusId <= 7) {
                    $firstProd = $products[$cfg['lines'][0]['product_idx']];
                    $primarySp = $supplierProductsByProduct[$firstProd->id][0];
                    $spoSupplierId = $primarySp->supplier_id;

                    $spoStatus = match ($statusId) {
                        5 => 'ordered',
                        6 => 'partial',
                        7 => 'closed',
                    };

                    $spo = SupplierPurchaseOrder::create([
                        'supplier_id' => $spoSupplierId,
                        'created_by_user_id' => $user->id,
                        'status' => $spoStatus,
                        'ordered_at' => $createdAt->copy()->addDays(2),
                        'expected_arrival_date' => $createdAt->copy()->addDays(12)->toDateString(),
                        'total_qty' => 0,
                        'total_grams' => 0,
                        'note' => "Sample SPO for {$order->order_number}",
                    ]);

                    if ($statusId === 6 || $statusId === 7) {
                        $arrival = ProductArrival::create([
                            'arrival_number' => ProductArrival::generateArrivalNumber(),
                            'supplier_id' => $spoSupplierId,
                            'arrival_date' => $createdAt->copy()->addDays(8)->toDateString(),
                            'received_branch_id' => $branch->id,
                            'received_location_id' => $location?->id,
                            'remark' => $statusId === 7
                                ? "Sample Arrival (Fully Closed) for {$spo->spo_number}"
                                : "Sample Arrival (Mapped) for {$spo->spo_number}",
                            'created_by_user_id' => $user->id,
                        ]);

                        $arrival->supplierPurchaseOrders()->attach($spo->id, [
                            'is_fully_closed' => $statusId === 7,
                        ]);
                    }
                }

                $orderTotalQty = 0;
                $orderTotalCounterStock = 0;
                $spoTotalQty = 0;
                $spoTotalGrams = 0.0;

                foreach ($cfg['lines'] as $lineIdx => $lCfg) {
                    $prod = $products[$lCfg['product_idx']];
                    $reqQty = $lCfg['qty'];
                    $counterStock = 2 + (($orderIdx + $lineIdx) % 5);
                    $sellRate = 1 + (($orderIdx + $lineIdx) % 4);
                    $wMin = $lCfg['w_min'];
                    $wMax = $lCfg['w_max'];
                    $avgWeight = ($wMin + $wMax) / 2.0;

                    $explicitLineStatus = $lCfg['line_status'] ?? null;
                    $lineStatus = $explicitLineStatus ?? match ($statusId) {
                        1 => 'draft',
                        2 => 'confirmed',
                        3 => 'requested',
                        4 => 'approved',
                        5 => 'ordered',
                        6 => 'arrived',
                        7 => 'closed',
                        8 => 'canceled',
                    };

                    $isCanceled = $lineStatus === 'canceled';
                    $confirmedQty = (!$isCanceled && $statusId >= 2 && $statusId <= 7) ? $reqQty : null;
                    $approvedQty = (!$isCanceled && $statusId >= 4 && $statusId <= 7) ? $reqQty : null;
                    $orderedQty = (!$isCanceled && $statusId >= 5 && $statusId <= 7) ? $reqQty : null;
                    $arrivedQty = $lCfg['arrived_qty'] ?? 0;
                    $returnQty = $lCfg['return_qty'] ?? 0;
                    $closedQty = $lCfg['closed_qty'] ?? 0;

                    $line = OrderLine::create([
                        'order_id' => $order->id,
                        'product_id' => $prod->id,
                        'odoo_reference_snapshot' => $prod->odoo_reference,
                        'product_name_snapshot' => $prod->product_name,
                        'product_detail' => $prod->details[0] ?? 'Standard',
                        'counter_stock' => $counterStock,
                        'sell_rate' => $sellRate,
                        'weight_min' => $wMin,
                        'weight_max' => $wMax,
                        'requested_qty' => $reqQty,
                        'confirmed_qty' => $confirmedQty,
                        'approved_qty' => $approvedQty,
                        'ordered_qty' => $orderedQty,
                        'qty' => $orderedQty ?? $approvedQty ?? $confirmedQty ?? $reqQty,
                        'arrived_qty' => $arrivedQty,
                        'return_qty' => $returnQty,
                        'closed_qty' => $closedQty,
                        'line_status' => $lineStatus,
                        'supplier_purchase_order_id' => $spo?->id,
                        'ordered_at' => $spo ? $createdAt->copy()->addDays(2) : null,
                        'note' => $lCfg['note'],
                        'created_at' => $createdAt,
                        'updated_at' => $createdAt->copy()->addHours(2),
                    ]);

                    if (!$isCanceled) {
                        $orderTotalQty += $line->qty;
                    }
                    $orderTotalCounterStock += $counterStock;
                    $createdLines++;
                    $statusLineCounts[$statusId]++;

                    // Quantity history trail
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'requested',
                        'old_qty' => null,
                        'new_qty' => $reqQty,
                        'diff_qty' => $reqQty,
                        'changed_by_user_id' => $user->id,
                        'remark' => 'Initial branch request',
                        'created_at' => $createdAt,
                        'updated_at' => $createdAt,
                    ]);

                    if ($confirmedQty !== null) {
                        OrderLineQtyHistory::create([
                            'order_line_id' => $line->id,
                            'stage' => 'confirmed',
                            'old_qty' => $reqQty,
                            'new_qty' => $confirmedQty,
                            'diff_qty' => $confirmedQty - $reqQty,
                            'changed_by_user_id' => $user->id,
                            'remark' => 'Confirmed by Inventory',
                            'created_at' => $createdAt->copy()->addHours(4),
                            'updated_at' => $createdAt->copy()->addHours(4),
                        ]);
                    }

                    if ($approvedQty !== null) {
                        OrderLineQtyHistory::create([
                            'order_line_id' => $line->id,
                            'stage' => 'approved',
                            'old_qty' => $confirmedQty,
                            'new_qty' => $approvedQty,
                            'diff_qty' => $approvedQty - $confirmedQty,
                            'changed_by_user_id' => $user->id,
                            'approved_by_user_id' => $user->id,
                            'remark' => 'Approved by AGM',
                            'created_at' => $createdAt->copy()->addDay(),
                            'updated_at' => $createdAt->copy()->addDay(),
                        ]);
                    }

                    // Supplier quotes (RequestedOrder) & Approvals (ApprovedOrder)
                    $attachQuote = ($statusId === 2 && !empty($lCfg['attach_quote'])) || ($statusId >= 3 && $statusId <= 7);
                    if ($attachQuote) {
                        // For SPO orders, prefer a SupplierProduct matching the SPO's supplier
                        $spList = $supplierProductsByProduct[$prod->id];
                        $chosenSp = $spList[0];
                        if ($spo) {
                            $matched = collect($spList)->firstWhere('supplier_id', $spo->supplier_id);
                            if (!$matched) {
                                $matched = SupplierProduct::firstOrCreate(
                                    ['supplier_id' => $spo->supplier_id, 'product_id' => $prod->id],
                                    [
                                        'quality_id' => $quality->id,
                                        'design_id' => $design->id,
                                        'detail' => $prod->details[0] ?? 'Standard',
                                        'color' => 'Yellow Gold',
                                        'weight' => round($avgWeight, 2),
                                        'weight_in_kpy' => '0K 2P 4Y',
                                        'youktwat' => 0.15,
                                        'youktwat_in_kpy' => '0K 0P 2Y',
                                        'laukkha' => 18000,
                                        'min_ar_date' => Carbon::now()->addDays(7)->toDateString(),
                                        'max_ar_date' => Carbon::now()->addDays(14)->toDateString(),
                                        'lead_time_days' => 10,
                                    ]
                                );
                            }
                            $chosenSp = $matched;
                        }

                        RequestedOrder::create([
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                            'supplier_product_id' => $chosenSp->id,
                        ]);

                        if ($statusId >= 4 && $statusId <= 7) {
                            ApprovedOrder::create([
                                'order_id' => $order->id,
                                'order_line_id' => $line->id,
                                'product_id' => $prod->id,
                                'supplier_product_id' => $chosenSp->id,
                                'approve_note' => 'Approved sample supplier',
                                'to_order_date' => $createdAt->copy()->addDays(2)->toDateString(),
                                'expected_arrival_date' => $createdAt->copy()->addDays(12)->toDateString(),
                                'youktwat' => $chosenSp->youktwat ?? 0,
                                'youktwat_in_kpy' => $chosenSp->youktwat_in_kpy ?? '0',
                                'laukkha' => $chosenSp->laukkha ?? 0,
                            ]);
                        }
                    }

                    // SPO totals & ProductMovements
                    if ($spo && $orderedQty) {
                        $spoTotalQty += $orderedQty;
                        $spoTotalGrams += round($avgWeight * $orderedQty, 3);

                        ProductMovement::create([
                            'product_id' => $prod->id,
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                            'branch_id' => $branch->id,
                            'department_id' => $dept?->id,
                            'movement_type' => ProductMovement::TYPE_ORDERED,
                            'qty' => $orderedQty,
                            'weight_min' => $wMin,
                            'weight_max' => $wMax,
                            'actual_weight_g' => round($avgWeight * $orderedQty, 3),
                            'occurred_at' => $createdAt->copy()->addDays(2),
                            'user_id' => $user->id,
                            'remark' => "Ordered via {$spo->spo_number}",
                        ]);
                    }

                    // Arrival lines & Order mappings for Status 6 (Arrived) & Status 7 (Closed)
                    if ($arrival && $arrivedQty > 0) {
                        $goodQty = max(0, $arrivedQty - $returnQty);
                        $arrivalLine = ProductArrivalLine::create([
                            'product_arrival_id' => $arrival->id,
                            'product_id' => $prod->id,
                            'weight_min' => $wMin,
                            'weight_max' => $wMax,
                            'arrived_qty' => $arrivedQty,
                            'return_qty' => $returnQty,
                            'mapped_qty' => $goodQty,
                            'note' => "Arrived for {$order->order_number}",
                        ]);

                        ProductArrivalOrderMapping::create([
                            'product_arrival_line_id' => $arrivalLine->id,
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                            'mapped_qty' => $goodQty,
                            'transferred_qty' => $statusId === 7 ? $closedQty : 0,
                            'transferred_at' => $statusId === 7 ? $createdAt->copy()->addDays(10) : null,
                            'transferred_to_branch_id' => $statusId === 7 ? $branch->id : null,
                            'transferred_to_location_id' => $statusId === 7 ? $location?->id : null,
                            'mapped_by_user_id' => $user->id,
                            'remark' => $statusId === 7 ? 'Transferred to counter' : 'Mapped, pending counter transfer',
                        ]);

                        ProductMovement::create([
                            'product_id' => $prod->id,
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                            'product_arrival_line_id' => $arrivalLine->id,
                            'branch_id' => $branch->id,
                            'department_id' => $dept?->id,
                            'movement_type' => ProductMovement::TYPE_ARRIVED,
                            'qty' => $arrivedQty,
                            'weight_min' => $wMin,
                            'weight_max' => $wMax,
                            'actual_weight_g' => round($avgWeight * $arrivedQty, 3),
                            'occurred_at' => $createdAt->copy()->addDays(8),
                            'user_id' => $user->id,
                            'remark' => "Arrived via {$arrival->arrival_number}",
                        ]);

                        if ($returnQty > 0) {
                            ProductMovement::create([
                                'product_id' => $prod->id,
                                'order_id' => $order->id,
                                'order_line_id' => $line->id,
                                'branch_id' => $branch->id,
                                'department_id' => $dept?->id,
                                'movement_type' => ProductMovement::TYPE_RETURNED,
                                'qty' => $returnQty,
                                'actual_weight_g' => round($avgWeight * $returnQty, 3),
                                'occurred_at' => $createdAt->copy()->addDays(8),
                                'user_id' => $user->id,
                                'remark' => "Returned item via {$arrival->arrival_number}",
                            ]);
                        }
                    }
                }

                $order->update([
                    'qty' => $orderTotalQty,
                    'counterstock' => $orderTotalCounterStock,
                ]);

                if ($spo) {
                    $spo->update([
                        'total_qty' => $spoTotalQty,
                        'total_grams' => round($spoTotalGrams, 3),
                    ]);
                }

                // Seed OrderHistory trail
                $historySteps = $statusId === 8 ? [1, 8] : range(1, $statusId);
                foreach ($historySteps as $stepIdx => $st) {
                    $stepTime = $createdAt->copy()->addHours($stepIdx * 12);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user->id,
                        'status_id' => $st,
                        'content' => "Status updated to #{$st} ({$defaultStatuses[$st]})",
                        'validator_remark' => $st === $statusId ? $cfg['remark'] : null,
                        'created_at' => $stepTime,
                        'updated_at' => $stepTime,
                    ]);
                }

                $createdOrders++;
            }

            $breakdown = collect($statusLineCounts)
                ->map(fn ($count, $st) => "Status {$st}: {$count} lines")
                ->implode(', ');

            $this->command?->info("SampleOrderSeeder complete: {$createdOrders} orders, {$createdLines} order lines ({$breakdown}).");
        });
    }
}
