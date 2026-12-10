<?php

namespace Database\Seeders;

use App\Models\ApprovedOrder;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Design;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\Priority;
use App\Models\Product;
use App\Models\ProductMovement;
use App\Models\Quality;
use App\Models\RequestedOrder;
use App\Models\Status;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Seeder;

class OrderUpgradeDemoSeeder extends Seeder
{
    public function run(): void
    {
        $user = User::first();
        if (!$user) {
            $this->command?->error('No users found. Please seed users first.');
            return;
        }

        $branches = Branch::all();
        $departments = Department::all();
        $priorities = Priority::all();
        $suppliers = Supplier::all();
        $quality = Quality::first();
        $design = Design::first();

        if ($branches->isEmpty() || $priorities->isEmpty()) {
            $this->command?->error('Missing branches or priorities.');
            return;
        }

        // Ensure statuses 1..8 exist
        foreach ([1 => 'New', 2 => 'Ack', 3 => 'Requested', 4 => 'Approved', 5 => 'Ordered', 6 => 'Arrived', 7 => 'Closed', 8 => 'Canceled'] as $id => $name) {
            if (!Status::find($id)) {
                Status::insert(['id' => $id, 'name' => $name, 'created_at' => now(), 'updated_at' => now()]);
            }
        }

        // Ensure at least 6 products have odoo_reference & details JSON
        $products = Product::limit(10)->get();
        $sampleDetails = [
            ['18K Matte', 'Diamond Cut', 'Hollow Link'],
            ['24K Solid', 'Mirror Polish', 'Traditional Pattern'],
            ['18K Rose', 'Box Chain', 'Light Weight'],
            ['22K Yellow', 'Floral Carving', 'Heavy Clasp'],
            ['18K White', 'Pave Setting', 'Slim Band'],
            ['24K Matte', 'Dragon Scale', 'Double Lock'],
        ];

        if ($products->count() < 6) {
            for ($i = $products->count() + 1; $i <= 6; $i++) {
                $products->push(Product::create([
                    'source_product_key' => 'DEMO-PROD-' . str_pad((string) $i, 3, '0', STR_PAD_LEFT),
                    'odoo_reference' => 'ODOO-GD-' . str_pad((string) (100 + $i), 3, '0', STR_PAD_LEFT),
                    'product_name' => "Gold Jewelry Item #{$i}",
                    'category' => $i % 2 === 0 ? 'Necklace' : 'Ring',
                    'gold_type' => $i % 2 === 0 ? '24K' : '18K',
                    'details' => $sampleDetails[($i - 1) % count($sampleDetails)],
                ]));
            }
        } else {
            foreach ($products->values() as $idx => $prod) {
                $dirty = false;
                if (empty($prod->odoo_reference)) {
                    $prod->odoo_reference = 'ODOO-GD-' . str_pad((string) (101 + $idx), 3, '0', STR_PAD_LEFT);
                    $dirty = true;
                }
                if (empty($prod->details)) {
                    $prod->details = $sampleDetails[$idx % count($sampleDetails)];
                    $dirty = true;
                }
                if ($dirty) {
                    $prod->save();
                }
            }
        }

        // Ensure we have SupplierProducts for approved/ordered/arrived/closed orders
        $supplierProducts = collect();
        if ($suppliers->isNotEmpty() && $quality && $design) {
            foreach ($products->take(5)->values() as $idx => $prod) {
                $sup = $suppliers[$idx % $suppliers->count()];
                $sp = SupplierProduct::firstOrCreate(
                    [
                        'supplier_id' => $sup->id,
                        'product_id' => $prod->id,
                    ],
                    [
                        'quality_id' => $quality->id,
                        'design_id' => $design->id,
                        'detail' => ($prod->details[0] ?? 'Standard'),
                        'color' => 'Gold',
                        'weight' => 4.5 + $idx,
                        'weight_in_kpy' => '0',
                        'youktwat' => 0.15,
                        'youktwat_in_kpy' => '0',
                        'laukkha' => 15000,
                        'min_ar_date' => now()->addDays(7 + $idx * 3)->toDateString(),
                        'max_ar_date' => now()->addDays(14 + $idx * 5)->toDateString(),
                        'product_remark' => 'Demo supplier product',
                        'remark' => 'Auto-seeded',
                    ]
                );
                $supplierProducts->push($sp);
            }
        }

        // Define 10 varied orders across statuses 1..7 + 1 scheduled reorder
        $scenarios = [
            ['status' => 1, 'days_ago' => 1, 'lines' => 2, 'note' => 'Urgent showroom restock draft', 'remark' => null],
            ['status' => 1, 'days_ago' => 2, 'lines' => 3, 'note' => 'Seasonal necklace draft order', 'remark' => null],
            ['status' => 2, 'days_ago' => 3, 'lines' => 2, 'note' => 'Confirmed branch counter refill', 'remark' => 'Confirmed qty adjusted for counter stock'],
            ['status' => 3, 'days_ago' => 5, 'lines' => 2, 'note' => 'Waiting supplier quote approval', 'remark' => '2 supplier quotes attached'],
            ['status' => 4, 'days_ago' => 7, 'lines' => 2, 'note' => 'Approved for next month delivery', 'remark' => 'Approved with preferred goldsmith', 'payable_offset_days' => 18],
            ['status' => 4, 'days_ago' => 8, 'lines' => 3, 'note' => 'Approved high-demand rings', 'remark' => 'Approved qty reduced from 8 to 6', 'payable_offset_days' => 35],
            ['status' => 5, 'days_ago' => 12, 'lines' => 2, 'note' => 'Ordered from supplier workshop', 'remark' => 'PO sent to goldsmith', 'payable_offset_days' => 12],
            ['status' => 5, 'days_ago' => 15, 'lines' => 2, 'note' => 'Ordered wedding collection', 'remark' => 'Expected arrival next month', 'payable_offset_days' => 42],
            ['status' => 6, 'days_ago' => 20, 'lines' => 2, 'note' => 'Arrived with partial return', 'remark' => 'QC checked — 1 item returned for defect', 'payable_offset_days' => 2],
            ['status' => 7, 'days_ago' => 28, 'lines' => 2, 'note' => 'Completed & closed order', 'remark' => 'Closed cleanly after QC pass', 'payable_offset_days' => -5],
        ];

        $createdCount = 0;

        foreach ($scenarios as $index => $cfg) {
            $branch = $branches[$index % $branches->count()];
            $dept = $departments->isNotEmpty() ? $departments[$index % $departments->count()] : null;
            $priority = $priorities[$index % $priorities->count()];
            $createdAt = Carbon::now()->subDays($cfg['days_ago']);

            $order = Order::create([
                'user_id' => $user->id,
                'branch_id' => $branch->id,
                'department_id' => $dept?->id,
                'priority_id' => $priority->id,
                'status_id' => $cfg['status'],
                'qty' => 0,
                'counterstock' => 0,
                'note' => $cfg['note'],
                'validator_remark' => $cfg['remark'],
                'validated_by_user_id' => $cfg['remark'] ? $user->id : null,
                'validated_at' => $cfg['remark'] ? $createdAt->copy()->addHours(12) : null,
                'created_at' => $createdAt,
                'updated_at' => $createdAt,
            ]);

            $totalQty = 0;
            $totalCounterStock = 0;

            for ($l = 0; $l < $cfg['lines']; $l++) {
                $prod = $products[($index + $l) % $products->count()];
                $detail = is_array($prod->details) && !empty($prod->details)
                    ? $prod->details[$l % count($prod->details)]
                    : 'Standard';

                $reqQty = 4 + (($index + $l) % 6); // 4..9
                $confQty = $cfg['status'] >= 2 ? max(2, $reqQty - ($l === 0 ? 1 : 0)) : null;
                $apprQty = $cfg['status'] >= 4 ? max(2, ($confQty ?? $reqQty) - ($index === 5 ? 2 : 0)) : null;
                $effQty = $apprQty ?? $confQty ?? $reqQty;
                $arrivedQty = $cfg['status'] >= 6 ? max(1, $effQty - ($cfg['status'] === 6 && $l === 0 ? 2 : 0)) : 0;
                $returnQty = ($cfg['status'] >= 6 && $l === 0) ? 1 : 0;
                $closedQty = $cfg['status'] === 7 ? $arrivedQty : 0;
                $counterStock = ($index + $l) % 4;
                $wMin = round(2.5 + (($index + $l) % 5) * 0.8, 3);
                $wMax = round($wMin + 1.2, 3);

                $line = OrderLine::create([
                    'order_id' => $order->id,
                    'product_id' => $prod->id,
                    'odoo_reference_snapshot' => $prod->odoo_reference,
                    'product_name_snapshot' => $prod->product_name,
                    'product_detail' => $detail,
                    'counter_stock' => $counterStock,
                    'weight_min' => $wMin,
                    'weight_max' => $wMax,
                    'size_min' => $l % 2 === 0 ? '16' : null,
                    'size_max' => $l % 2 === 0 ? '18' : null,
                    'requested_qty' => $reqQty,
                    'confirmed_qty' => $confQty,
                    'approved_qty' => $apprQty,
                    'qty' => $effQty,
                    'arrived_qty' => $arrivedQty,
                    'return_qty' => $returnQty,
                    'closed_qty' => $closedQty,
                    'note' => "Demo line #" . ($l + 1),
                    'created_at' => $createdAt,
                    'updated_at' => $createdAt,
                ]);

                $totalQty += $effQty;
                $totalCounterStock += $counterStock;

                // Qty history entries
                OrderLineQtyHistory::create([
                    'order_line_id' => $line->id,
                    'stage' => 'requested',
                    'old_qty' => null,
                    'new_qty' => $reqQty,
                    'diff_qty' => $reqQty,
                    'changed_by_user_id' => $user->id,
                    'remark' => 'Initial request',
                    'created_at' => $createdAt,
                    'updated_at' => $createdAt,
                ]);

                if ($confQty !== null) {
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'confirmed',
                        'old_qty' => $reqQty,
                        'new_qty' => $confQty,
                        'diff_qty' => $confQty - $reqQty,
                        'changed_by_user_id' => $user->id,
                        'remark' => 'Confirmed by department',
                        'created_at' => $createdAt->copy()->addHours(6),
                        'updated_at' => $createdAt->copy()->addHours(6),
                    ]);
                }

                if ($apprQty !== null) {
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'approved',
                        'old_qty' => $confQty ?? $reqQty,
                        'new_qty' => $apprQty,
                        'diff_qty' => $apprQty - ($confQty ?? $reqQty),
                        'changed_by_user_id' => $user->id,
                        'approved_by_user_id' => $user->id,
                        'remark' => 'Approved quantity',
                        'created_at' => $createdAt->copy()->addHours(18),
                        'updated_at' => $createdAt->copy()->addHours(18),
                    ]);
                }

                // Attach supplier quotes & approved order
                if ($supplierProducts->isNotEmpty() && $cfg['status'] >= 3) {
                    $sp = $supplierProducts[($index + $l) % $supplierProducts->count()];
                    RequestedOrder::create([
                        'order_id' => $order->id,
                        'order_line_id' => $line->id,
                        'supplier_product_id' => $sp->id,
                    ]);

                    if ($cfg['status'] >= 4) {
                        $expectedDate = Carbon::now()->addDays($cfg['payable_offset_days'] ?? 15)->toDateString();
                        ApprovedOrder::create([
                            'order_id' => $order->id,
                            'order_line_id' => $line->id,
                            'supplier_product_id' => $sp->id,
                            'approve_note' => 'Approved demo supplier',
                            'to_order_date' => $createdAt->copy()->addDays(2)->toDateString(),
                            'expected_arrival_date' => $expectedDate,
                            'youktwat' => $sp->youktwat ?? 0,
                            'youktwat_in_kpy' => $sp->youktwat_in_kpy ?? '0',
                            'laukkha' => $sp->laukkha ?? 0,
                        ]);
                    }
                }

                // Product movements for Ordered / Arrived / Returned / Closed
                $avgW = ($wMin + $wMax) / 2.0;
                if ($cfg['status'] >= 5) {
                    ProductMovement::create([
                        'product_id' => $prod->id,
                        'order_id' => $order->id,
                        'order_line_id' => $line->id,
                        'branch_id' => $branch->id,
                        'department_id' => $dept?->id,
                        'movement_type' => ProductMovement::TYPE_ORDERED,
                        'qty' => $effQty,
                        'weight_min' => $wMin,
                        'weight_max' => $wMax,
                        'actual_weight_g' => round($avgW * $effQty, 3),
                        'occurred_at' => $createdAt->copy()->addDays(2),
                        'user_id' => $user->id,
                        'remark' => "Ordered via Order #{$order->id}",
                    ]);
                }
                if ($arrivedQty > 0) {
                    ProductMovement::create([
                        'product_id' => $prod->id,
                        'order_id' => $order->id,
                        'order_line_id' => $line->id,
                        'branch_id' => $branch->id,
                        'department_id' => $dept?->id,
                        'movement_type' => ProductMovement::TYPE_ARRIVED,
                        'qty' => $arrivedQty,
                        'weight_min' => $wMin,
                        'weight_max' => $wMax,
                        'actual_weight_g' => round($avgW * $arrivedQty, 3),
                        'occurred_at' => $createdAt->copy()->addDays(8),
                        'user_id' => $user->id,
                        'remark' => "Arrived for Order #{$order->id}",
                    ]);
                }
                if ($returnQty > 0) {
                    ProductMovement::create([
                        'product_id' => $prod->id,
                        'order_id' => $order->id,
                        'order_line_id' => $line->id,
                        'branch_id' => $branch->id,
                        'department_id' => $dept?->id,
                        'movement_type' => ProductMovement::TYPE_RETURNED,
                        'qty' => $returnQty,
                        'actual_weight_g' => round($avgW * $returnQty, 3),
                        'occurred_at' => $createdAt->copy()->addDays(9),
                        'user_id' => $user->id,
                        'remark' => "Returned defective item on Order #{$order->id}",
                    ]);
                }
            }

            $order->update([
                'qty' => $totalQty,
                'counterstock' => $totalCounterStock,
            ]);

            // Seed step-by-step OrderHistory for lead time analytics
            for ($st = 1; $st <= $cfg['status']; $st++) {
                $stepTime = $createdAt->copy()->addHours(($st - 1) * (10 + ($index % 6)));
                OrderHistory::create([
                    'order_id' => $order->id,
                    'user_id' => $user->id,
                    'status_id' => $st,
                    'content' => "Moved to status #{$st}",
                    'validator_remark' => $st === $cfg['status'] ? $cfg['remark'] : null,
                    'created_at' => $stepTime,
                    'updated_at' => $stepTime,
                ]);
            }

            $createdCount++;
        }

        // Also seed 2 direct arrivals without an order
        foreach ($products->take(2) as $idx => $prod) {
            ProductMovement::create([
                'product_id' => $prod->id,
                'order_id' => null,
                'order_line_id' => null,
                'branch_id' => $branches->first()->id,
                'department_id' => $departments->first()?->id,
                'movement_type' => ProductMovement::TYPE_DIRECT_ARRIVAL,
                'qty' => 3 + $idx,
                'actual_weight_g' => round((3 + $idx) * 4.2, 3),
                'occurred_at' => now()->subDays(2 + $idx),
                'user_id' => $user->id,
                'remark' => 'Direct workshop delivery (no order)',
            ]);
        }

        $this->command?->info("Seeded {$createdCount} multi-line orders with lines, qty histories, supplier approvals, and product movements.");
    }
}
