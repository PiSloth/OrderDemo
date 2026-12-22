<?php

namespace App\Services\Todo;

use App\Models\Order;
use App\Models\Status;
use App\Models\TodoList;
use App\Models\TodoReference;

class TodoReferenceRouteRegistry
{
    /**
     * Resolve the specific detail page URL for a TodoList if it references a supported model.
     */
    public function resolveDetailUrl(TodoList $task): ?string
    {
        $ref = $task->relationLoaded('references')
            ? $task->references->first()
            : $task->references()->first();

        if (!$ref instanceof TodoReference) {
            return null;
        }

        return $this->resolveUrlForReference($ref, $task->id, $task);
    }

    public function resolveUrlForReference(TodoReference $ref, ?int $todoId = null, ?TodoList $task = null): ?string
    {
        $query = $todoId ? ('?todo_id=' . $todoId) : '';

        if ($ref->reference_type !== Order::class) {
            return null;
        }

        $order = Order::with(['lines.approvedOrder.supplierProduct', 'lines.supplierPurchaseOrder'])->find($ref->reference_id);
        if (!$order) {
            return "/order/orders/{$ref->reference_id}{$query}";
        }

        $rule = $task
            ? ($task->relationLoaded('creationRule') ? $task->creationRule : $task->creationRule()->first())
            : null;
        $targetStatusId = (int) ($rule?->target_status_id ?? 0);
        $triggerType = (string) ($rule?->trigger_type ?? '');
        $orderStatusId = (int) $order->status_id;

        // 1. Requested -> Approved stage -> route to Approvals by Product detail page
        if ($targetStatusId === 4 || ($targetStatusId === 0 && $orderStatusId === 3)) {
            $firstProductId = $order->lines->first(fn ($l) => !empty($l->product_id))?->product_id;
            return $firstProductId
                ? "/order/approvals/product/{$firstProductId}{$query}"
                : "/order/approvals{$query}";
        }

        // 2. Qty-variance or Approved -> Ordered stage -> route to Purchases by Supplier detail page
        if ($triggerType === 'qty_variance' || $targetStatusId === 5 || ($targetStatusId === 0 && $orderStatusId === 4)) {
            $contextLineId = $ref->metadata['context']['order_line_id'] ?? null;
            $targetLine = $contextLineId
                ? $order->lines->firstWhere('id', (int) $contextLineId)
                : $order->lines->first(fn ($l) => $l->approvedOrder?->supplierProduct?->supplier_id);
            $supplierId = $targetLine?->approvedOrder?->supplierProduct?->supplier_id;

            return $supplierId
                ? "/order/purchases/supplier/{$supplierId}{$query}"
                : "/order/purchases{$query}";
        }

        // 3. Ordered -> Arrived stage -> route to Issued Supplier PO Receive page
        if ($targetStatusId === 6 || ($targetStatusId === 0 && $orderStatusId === 5)) {
            $spoId = $order->lines->first(fn ($l) => !empty($l->supplier_purchase_order_id))?->supplier_purchase_order_id;
            return $spoId
                ? "/order/arrivals/spo/{$spoId}/slip{$query}"
                : ($todoId ? "/order/arrivals?tab=issued&todo_id={$todoId}" : '/order/arrivals?tab=issued');
        }

        return "/order/orders/{$ref->reference_id}{$query}";
    }

    /**
     * Metadata for supported rule-engine models, trigger types, statuses, and editable fields.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getSupportedModelsMetadata(): array
    {
        $orderStatuses = Status::orderBy('id')->get(['id', 'name'])->map(fn ($s) => [
            'id' => (int) $s->id,
            'name' => $s->name,
        ])->values()->all();

        return [
            [
                'model_type' => Order::class,
                'label' => 'Order',
                'triggers' => [
                    ['value' => 'created', 'label' => 'On Created (Draft)'],
                    ['value' => 'state_change', 'label' => 'On Status Change'],
                    ['value' => 'qty_variance', 'label' => 'Order Qty Variance'],
                    ['value' => 'manual', 'label' => 'Manual Trigger'],
                ],
                'statuses' => $orderStatuses,
                'editable_fields' => [
                    ['key' => 'confirmed_qty', 'label' => 'Confirmed Qty (Order Line)', 'scope' => 'line'],
                    ['key' => 'approved_qty', 'label' => 'Approved Qty (Order Line)', 'scope' => 'line'],
                    ['key' => 'arrived_qty', 'label' => 'Arrived Qty (Order Line)', 'scope' => 'line'],
                    ['key' => 'return_qty', 'label' => 'Return Qty (Order Line)', 'scope' => 'line'],
                    ['key' => 'closed_qty', 'label' => 'Closed Qty (Order Line)', 'scope' => 'line'],
                    ['key' => 'weight_min', 'label' => 'Weight Min (g)', 'scope' => 'line'],
                    ['key' => 'weight_max', 'label' => 'Weight Max (g)', 'scope' => 'line'],
                    ['key' => 'size_min', 'label' => 'Size Min', 'scope' => 'line'],
                    ['key' => 'size_max', 'label' => 'Size Max', 'scope' => 'line'],
                    ['key' => 'product_detail', 'label' => 'Product Detail', 'scope' => 'line'],
                    ['key' => 'counter_stock', 'label' => 'Counter Stock', 'scope' => 'line'],
                    ['key' => 'sell_rate', 'label' => 'Sale / Month Qty', 'scope' => 'line'],
                    ['key' => 'note', 'label' => 'Order Note', 'scope' => 'header'],
                ],
            ],
        ];
    }
}
