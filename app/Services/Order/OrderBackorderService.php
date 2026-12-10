<?php

namespace App\Services\Order;

use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\User;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class OrderBackorderService
{
    public function __construct(
        protected TodoRuleEngineService $ruleEngine,
    ) {}

    /**
     * Flow A: Create an immediate active backorder in Draft (Status 1) for arrival shortfall diff quantities.
     *
     * @param Order $parentOrder
     * @param array<int, int> $lineDiffs Map of [order_line_id => diff_qty]
     * @param User|null $actor
     * @param string $reason
     * @return Order
     */
    public function createImmediateBackorder(
        Order $parentOrder,
        array $lineDiffs,
        ?User $actor = null,
        string $reason = 'arrival_shortfall'
    ): Order {
        $newOrder = DB::transaction(function () use ($parentOrder, $lineDiffs, $actor, $reason) {
            $newOrder = Order::create([
                'user_id' => $actor?->id ?? $parentOrder->user_id,
                'branch_id' => $parentOrder->branch_id,
                'department_id' => $parentOrder->department_id,
                'priority_id' => $parentOrder->priority_id,
                'status_id' => 1,
                'parent_order_id' => $parentOrder->id,
                'is_scheduled' => false,
                'scheduled_for' => null,
                'backorder_reason' => $reason,
                'qty' => array_sum($lineDiffs),
                'counterstock' => 0,
                'note' => "Auto-generated backorder from Order #{$parentOrder->id} ({$reason})",
            ]);

            $this->copyLinesForDiffs($parentOrder, $newOrder, $lineDiffs, $actor);

            OrderHistory::create([
                'order_id' => $newOrder->id,
                'user_id' => $actor?->id ?? $parentOrder->user_id,
                'status_id' => 1,
                'content' => "Auto-generated backorder from Order #{$parentOrder->id} ({$reason})",
            ]);

            return $newOrder;
        });

        $this->ruleEngine->triggerForModel($newOrder, 'created', ['status_id' => 1], $actor);

        return $newOrder->fresh(['lines.product']);
    }

    /**
     * Flow B: Create a deferred/scheduled backorder (default +14 days / 2 weeks) for approval qty diff.
     * Does NOT fire Draft Todo rules until activated by orders:process-scheduled or manual activation.
     *
     * @param Order $parentOrder
     * @param array<int, int> $lineDiffs Map of [order_line_id => diff_qty]
     * @param User|null $actor
     * @param int $delayDays
     * @param string $reason
     * @return Order
     */
    public function createScheduledReorder(
        Order $parentOrder,
        array $lineDiffs,
        ?User $actor = null,
        int $delayDays = 14,
        string $reason = 'approval_qty_diff',
        ?Carbon $customScheduledFor = null
    ): Order {
        $scheduledFor = $customScheduledFor
            ? $customScheduledFor->copy()->startOfDay()
            : Carbon::now()->addDays(max(1, $delayDays));

        $scheduleLabel = $customScheduledFor
            ? $scheduledFor->toDateString()
            : "+{$delayDays}d";

        return DB::transaction(function () use ($parentOrder, $lineDiffs, $actor, $scheduledFor, $scheduleLabel, $reason) {
            $newOrder = Order::create([
                'user_id' => $actor?->id ?? $parentOrder->user_id,
                'branch_id' => $parentOrder->branch_id,
                'department_id' => $parentOrder->department_id,
                'priority_id' => $parentOrder->priority_id,
                'status_id' => 1,
                'parent_order_id' => $parentOrder->id,
                'is_scheduled' => true,
                'scheduled_for' => $scheduledFor,
                'backorder_reason' => $reason,
                'qty' => array_sum($lineDiffs),
                'counterstock' => 0,
                'note' => "Scheduled reorder ({$scheduleLabel}) from Order #{$parentOrder->id} ({$reason})",
            ]);

            $this->copyLinesForDiffs($parentOrder, $newOrder, $lineDiffs, $actor);

            OrderHistory::create([
                'order_id' => $newOrder->id,
                'user_id' => $actor?->id ?? $parentOrder->user_id,
                'status_id' => 1,
                'content' => "Scheduled reorder created for {$scheduledFor->toDateString()} from Order #{$parentOrder->id}",
            ]);

            return $newOrder->fresh(['lines.product']);
        });
    }

    /**
     * Activate a scheduled order so it enters active Draft (Status 1) and triggers Draft Todo rules.
     */
    public function activateScheduledOrder(Order $scheduledOrder, ?User $actor = null): Order
    {
        if (!$scheduledOrder->is_scheduled) {
            return $scheduledOrder;
        }

        DB::transaction(function () use ($scheduledOrder, $actor) {
            $scheduledOrder->update([
                'is_scheduled' => false,
            ]);

            OrderHistory::create([
                'order_id' => $scheduledOrder->id,
                'user_id' => $actor?->id ?? $scheduledOrder->user_id,
                'status_id' => $scheduledOrder->status_id,
                'content' => 'Scheduled reorder activated into active Draft queue.',
            ]);
        });

        $this->ruleEngine->triggerForModel($scheduledOrder->fresh(), 'created', ['status_id' => 1], $actor);

        return $scheduledOrder->fresh(['lines.product']);
    }

    /**
     * @param array<int, int> $lineDiffs
     */
    protected function copyLinesForDiffs(Order $parentOrder, Order $newOrder, array $lineDiffs, ?User $actor): void
    {
        $parentLines = $parentOrder->lines()->whereIn('id', array_keys($lineDiffs))->get()->keyBy('id');

        foreach ($lineDiffs as $lineId => $diffQty) {
            $diffQty = (int) $diffQty;
            if ($diffQty <= 0 || !$parentLines->has($lineId)) {
                continue;
            }

            /** @var OrderLine $src */
            $src = $parentLines->get($lineId);

            $newLine = OrderLine::create([
                'order_id' => $newOrder->id,
                'parent_order_line_id' => $src->id,
                'product_id' => $src->product_id,
                'odoo_reference_snapshot' => $src->odoo_reference_snapshot,
                'product_name_snapshot' => $src->product_name_snapshot,
                'product_detail' => $src->product_detail,
                'counter_stock' => $src->counter_stock,
                'sell_rate' => $src->sell_rate ?? 0,
                'weight_min' => $src->weight_min,
                'weight_max' => $src->weight_max,
                'size_min' => $src->size_min,
                'size_max' => $src->size_max,
                'requested_qty' => $diffQty,
                'qty' => $diffQty,
                'note' => $src->note,
            ]);

            OrderLineQtyHistory::create([
                'order_line_id' => $newLine->id,
                'stage' => 'requested',
                'old_qty' => null,
                'new_qty' => $diffQty,
                'diff_qty' => $diffQty,
                'changed_by_user_id' => $actor?->id ?? $parentOrder->user_id,
                'remark' => "Carried forward diff qty from Order #{$parentOrder->id} Line #{$src->id}",
            ]);
        }
    }
}
