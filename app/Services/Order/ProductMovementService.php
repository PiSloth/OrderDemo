<?php

namespace App\Services\Order;

use App\Models\Location;
use App\Models\Order;
use App\Models\OrderLine;
use App\Models\ProductArrivalOrderMapping;
use App\Models\ProductMovement;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class ProductMovementService
{
    /**
     * Record product movements for all product-linked lines of an Order.
     */
    public function recordOrderMovement(
        Order $order,
        string $movementType,
        ?User $actor = null,
        ?string $remark = null
    ): Collection {
        $lines = $order->relationLoaded('lines') ? $order->lines : $order->lines()->get();
        $created = collect();

        foreach ($lines as $line) {
            if (!$line->product_id) {
                continue;
            }

            $qty = match ($movementType) {
                ProductMovement::TYPE_ARRIVED => (int) ($line->arrived_qty ?: $line->effectiveQty()),
                ProductMovement::TYPE_CLOSED => (int) ($line->closed_qty ?: $line->arrived_qty ?: $line->effectiveQty()),
                ProductMovement::TYPE_RETURNED => (int) $line->return_qty,
                default => $line->effectiveQty(),
            };

            if ($qty <= 0) {
                continue;
            }

            $avgWeight = ((float) $line->weight_min + (float) $line->weight_max) / 2.0;

            $created->push(ProductMovement::create([
                'product_id' => $line->product_id,
                'order_id' => $order->id,
                'order_line_id' => $line->id,
                'branch_id' => $order->branch_id,
                'department_id' => $order->department_id,
                'movement_type' => $movementType,
                'qty' => $qty,
                'weight_min' => $line->weight_min,
                'weight_max' => $line->weight_max,
                'actual_weight_g' => round($avgWeight * $qty, 3),
                'occurred_at' => now(),
                'user_id' => $actor?->id,
                'remark' => $remark,
            ]));
        }

        if ($movementType === ProductMovement::TYPE_CLOSED) {
            $this->transferMappedArrivalsOnOrderClose($order, $actor, $remark);
        }

        return $created;
    }

    /**
     * When an order finishes Close state (Status 7), automatically transfer all mapped
     * arrival stock from the received warehouse/location to the requester's branch location.
     */
    public function transferMappedArrivalsOnOrderClose(
        Order $order,
        ?User $actor = null,
        ?string $remark = null
    ): void {
        $mappings = ProductArrivalOrderMapping::query()
            ->where('order_id', $order->id)
            ->whereNull('transferred_at')
            ->with([
                'arrivalLine.arrival.receivedLocation:id,name',
                'arrivalLine.arrival.receivedBranch:id,name',
                'orderLine',
            ])
            ->get();

        if ($mappings->isEmpty()) {
            return;
        }

        $order->loadMissing(['branch:id,name', 'user:id,location_id']);
        $requesterBranchName = $order->branch?->name ?? 'Requester Branch';

        // Resolve destination location: requester user's location or a Location matching the branch name
        $toLocationId = $order->user?->location_id;
        if (!$toLocationId && $order->branch?->name) {
            $toLocationId = Location::where('name', $order->branch->name)->value('id');
        }

        foreach ($mappings as $mapping) {
            $line = $mapping->orderLine;
            $arrival = $mapping->arrivalLine?->arrival;
            $fromLocationId = $arrival?->received_location_id;
            $fromLocationName = $arrival?->receivedLocation?->name
                ?? $arrival?->receivedBranch?->name
                ?? 'Warehouse';

            if ($line?->product_id && $mapping->mapped_qty > 0) {
                $avgWeight = ((float) ($line->weight_min ?? 0) + (float) ($line->weight_max ?? 0)) / 2.0;
                ProductMovement::create([
                    'product_id' => $line->product_id,
                    'order_id' => $order->id,
                    'order_line_id' => $line->id,
                    'product_arrival_line_id' => $mapping->product_arrival_line_id,
                    'branch_id' => $order->branch_id,
                    'department_id' => $order->department_id,
                    'location_id' => $toLocationId,
                    'from_location_id' => $fromLocationId,
                    'to_location_id' => $toLocationId,
                    'movement_type' => ProductMovement::TYPE_TRANSFER,
                    'qty' => (int) $mapping->mapped_qty,
                    'weight_min' => $line->weight_min,
                    'weight_max' => $line->weight_max,
                    'actual_weight_g' => round($avgWeight * (int) $mapping->mapped_qty, 3),
                    'occurred_at' => now(),
                    'user_id' => $actor?->id,
                    'remark' => "Transferred from {$fromLocationName} to {$requesterBranchName} on Order Close (" . ($order->order_number ?: "Order #{$order->id}") . ')' . ($remark ? " — {$remark}" : ''),
                ]);
            }

            $mapping->update([
                'transferred_qty' => (int) $mapping->mapped_qty,
                'transferred_at' => now(),
                'transferred_to_branch_id' => $order->branch_id,
                'transferred_to_location_id' => $toLocationId,
            ]);
        }
    }

    /**
     * Record a direct product arrival WITHOUT an order (order_id = null, order_line_id = null).
     *
     * @param array<string, mixed> $data
     */
    public function recordDirectArrival(array $data, User $actor): ProductMovement
    {
        return ProductMovement::create([
            'product_id' => (int) $data['product_id'],
            'order_id' => null,
            'order_line_id' => null,
            'branch_id' => $data['branch_id'] ?? $actor->branch_id,
            'department_id' => $data['department_id'] ?? $actor->department_id,
            'movement_type' => ProductMovement::TYPE_DIRECT_ARRIVAL,
            'qty' => (int) $data['qty'],
            'weight_min' => $data['weight_min'] ?? null,
            'weight_max' => $data['weight_max'] ?? null,
            'actual_weight_g' => $data['actual_weight_g'] ?? null,
            'occurred_at' => $data['occurred_at'] ?? now(),
            'user_id' => $actor->id,
            'remark' => $data['remark'] ?? 'Direct arrival without order',
            'metadata' => $data['metadata'] ?? null,
        ]);
    }

    /**
     * Aggregate Ordered vs. Arrived (Order-Linked + Direct Non-Order Arrivals) per product.
     *
     * @return Collection<int, array<string, mixed>>
     */
    public function getProductOrderVsArrivalSummary(array $filters = []): Collection
    {
        $query = ProductMovement::query()
            ->join('products', 'products.id', '=', 'product_movements.product_id')
            ->select([
                'product_movements.product_id',
                'products.odoo_reference',
                'products.product_name',
                'products.image_path',
                DB::raw("SUM(CASE WHEN movement_type = 'ordered' THEN qty ELSE 0 END) as ordered_qty"),
                DB::raw("SUM(CASE WHEN movement_type = 'arrived' THEN qty ELSE 0 END) as order_arrived_qty"),
                DB::raw("SUM(CASE WHEN movement_type = 'direct_arrival' THEN qty ELSE 0 END) as direct_arrived_qty"),
                DB::raw("SUM(CASE WHEN movement_type IN ('arrived', 'direct_arrival') THEN qty ELSE 0 END) as total_arrived_qty"),
                DB::raw("SUM(CASE WHEN movement_type = 'returned' THEN qty ELSE 0 END) as returned_qty"),
                DB::raw("SUM(CASE WHEN movement_type = 'ordered' THEN COALESCE(actual_weight_g, 0) ELSE 0 END) as ordered_grams"),
                DB::raw("SUM(CASE WHEN movement_type IN ('arrived', 'direct_arrival') THEN COALESCE(actual_weight_g, 0) ELSE 0 END) as arrived_grams"),
            ])
            ->groupBy(
                'product_movements.product_id',
                'products.odoo_reference',
                'products.product_name',
                'products.image_path'
            );

        if (!empty($filters['department_id'])) {
            $query->where('product_movements.department_id', (int) $filters['department_id']);
        }
        if (!empty($filters['branch_id'])) {
            $query->where('product_movements.branch_id', (int) $filters['branch_id']);
        }
        if (!empty($filters['date_from'])) {
            $query->where('product_movements.occurred_at', '>=', $filters['date_from']);
        }
        if (!empty($filters['date_to'])) {
            $query->where('product_movements.occurred_at', '<=', $filters['date_to']);
        }

        return $query->orderByDesc('ordered_qty')->get()->map(fn ($row) => [
            'product_id' => (int) $row->product_id,
            'odoo_reference' => $row->odoo_reference,
            'product_name' => $row->product_name,
            'image_path' => $row->image_path,
            'ordered_qty' => (int) $row->ordered_qty,
            'order_arrived_qty' => (int) $row->order_arrived_qty,
            'direct_arrived_qty' => (int) $row->direct_arrived_qty,
            'total_arrived_qty' => (int) $row->total_arrived_qty,
            'returned_qty' => (int) $row->returned_qty,
            'variance_qty' => (int) $row->total_arrived_qty - (int) $row->ordered_qty,
            'ordered_grams' => round((float) $row->ordered_grams, 3),
            'arrived_grams' => round((float) $row->arrived_grams, 3),
        ]);
    }
}
