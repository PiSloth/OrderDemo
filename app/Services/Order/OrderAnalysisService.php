<?php

namespace App\Services\Order;

use App\Models\ApprovedOrder;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\Status;
use App\Models\TodoReference;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class OrderAnalysisService
{
    public function __construct(
        protected ProductMovementService $movementService,
    ) {}

    /**
     * Build the full Order Analysis payload.
     *
     * @param array<string, mixed> $filters department_id, branch_id, date_from, date_to
     * @return array<string, mixed>
     */
    public function getAnalysis(array $filters = []): array
    {
        $statuses = Status::orderBy('id')->get(['id', 'name'])->keyBy('id');

        $baseOrdersQuery = Order::query()->activeOrders();
        if (!empty($filters['department_id'])) {
            $baseOrdersQuery->where('department_id', (int) $filters['department_id']);
        }
        if (!empty($filters['branch_id'])) {
            $baseOrdersQuery->where('branch_id', (int) $filters['branch_id']);
        }
        if (!empty($filters['date_from'])) {
            $baseOrdersQuery->where('created_at', '>=', $filters['date_from']);
        }
        if (!empty($filters['date_to'])) {
            $baseOrdersQuery->where('created_at', '<=', $filters['date_to']);
        }

        $orders = (clone $baseOrdersQuery)
            ->with(['lines', 'status:id,name'])
            ->get();

        $orderIds = $orders->pluck('id')->all();

        // Terminal statuses (Closed, Canceled / Rejected) excluded from active queue & stuck grams
        $excludedStatusIds = collect([7, 8])
            ->merge(
                $statuses
                    ->filter(function ($status) {
                        $name = mb_strtolower(trim((string) $status->name));
                        return str_contains($name, 'close')
                            || str_contains($name, 'cancel')
                            || str_contains($name, 'reject')
                            || str_contains($name, 'ငြင်းပယ်');
                    })
                    ->keys()
                    ->map(fn ($id) => (int) $id)
            )
            ->unique()
            ->values()
            ->all();

        $orderStuckGrams = static function (Order $o): float {
            if ($o->relationLoaded('lines') && $o->lines->isNotEmpty()) {
                return round((float) $o->lines
                    ->filter(fn (OrderLine $line) => !in_array(strtolower((string) $line->line_status), ['closed', 'canceled', 'cancelled'], true))
                    ->sum(fn (OrderLine $line) => $line->estimatedGrams()), 3);
            }
            return $o->totalEstimatedGrams();
        };

        // 1. Queue count & grams stuck per state
        $queueByState = [];
        foreach ($statuses as $statusId => $status) {
            $stateOrders = $orders->where('status_id', $statusId);
            $isActiveQueue = !in_array((int) $statusId, $excludedStatusIds, true);
            $grams = $isActiveQueue
                ? round((float) $stateOrders->sum(fn (Order $o) => $orderStuckGrams($o)), 3)
                : 0.0;
            $queueByState[] = [
                'status_id' => (int) $statusId,
                'status_name' => $status->name,
                'order_count' => $stateOrders->count(),
                'line_count' => $stateOrders->sum(fn (Order $o) => max(1, $o->lines->count())),
                'grams_stuck' => $grams,
                'is_active_queue' => $isActiveQueue,
            ];
        }

        $activeQueueOrders = $orders->filter(fn (Order $o) => !in_array((int) $o->status_id, $excludedStatusIds, true));
        $totalGramsStuck = round((float) $activeQueueOrders->sum(fn (Order $o) => $orderStuckGrams($o)), 3);
        $scheduledCount = Order::query()->scheduledOrders()->count();

        // 2. Payable grams by month (from approved_orders.expected_arrival_date or to_order_date + supplier_products.max_ar_date)
        $payableByMonth = $this->computePayableGramsByMonth($orderIds);

        // 3. Demand vs Supply Chain Diff (confirmed_qty vs closed_qty)
        $demandSupplyDiff = $this->computeDemandVsSupplyDiff($orderIds);

        // 4. Supplier Error Rate (return_qty / arrived_qty * 100)
        $supplierErrorRates = $this->computeSupplierErrorRates($orderIds);

        // 5. Order Lead Time in each step (from order_histories)
        $stepLeadTimes = $this->computeStepLeadTimes($orderIds, $statuses);

        // 6. Todo Handle Lead Time (from todo_references + todo_lists)
        $todoLeadTimes = $this->computeTodoHandleLeadTimes($orderIds);

        // 7. Product Ordered vs Arrived movements
        $productMovements = $this->movementService->getProductOrderVsArrivalSummary($filters)->values()->all();

        // 8. Forecast Arrival Date Mismatch Report (POs & Top Mismatching Suppliers)
        $arrivalMismatchReport = $this->computeArrivalMismatchReport($orderIds);

        return [
            'summary' => [
                'total_orders' => $orders->count(),
                'active_queue_count' => $activeQueueOrders->count(),
                'total_grams_stuck' => $totalGramsStuck,
                'scheduled_reorders_count' => $scheduledCount,
                'avg_todo_handle_hours' => $todoLeadTimes['overall_avg_hours'],
                'todo_sla_on_time_rate' => $todoLeadTimes['sla_on_time_rate'],
                'arrival_mismatch_count' => count($arrivalMismatchReport['orders']),
            ],
            'queue_by_state' => $queueByState,
            'payable_by_month' => $payableByMonth,
            'demand_supply_diff' => $demandSupplyDiff,
            'supplier_error_rates' => $supplierErrorRates,
            'step_lead_times' => $stepLeadTimes,
            'todo_lead_times' => $todoLeadTimes['by_rule'],
            'product_movements' => $productMovements,
            'arrival_mismatch_orders' => $arrivalMismatchReport['orders'],
            'supplier_arrival_mismatches' => $arrivalMismatchReport['by_supplier'],
        ];
    }

    /**
     * Project estimated arrival & payable grams by YYYY-MM using:
     *   ordered_status_change_date + supplier_products.lead_time_days = estimated_arrival_date
     * (using stored approved_orders.expected_arrival_date first, then order_histories[status_id=5] + lead_time_days,
     *  then to_order_date + lead_time_days / legacy max_ar_date).
     *
     * @param array<int> $orderIds
     * @return array<int, array<string, mixed>>
     */
    protected function computePayableGramsByMonth(array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }

        // Map of order_id => timestamp when order entered Status 5 (Ordered)
        $orderedDates = OrderHistory::query()
            ->whereIn('order_id', $orderIds)
            ->where('status_id', 5)
            ->orderBy('created_at')
            ->get(['order_id', 'created_at'])
            ->keyBy('order_id');

        $approved = ApprovedOrder::query()
            ->whereIn('order_id', $orderIds)
            ->with(['order.lines.product', 'orderLine.product', 'supplierProduct.supplier'])
            ->get();

        $byMonth = [];

        foreach ($approved as $ao) {
            $order = $ao->order;
            if (!$order || in_array((int) $order->status_id, [7, 8], true)) {
                continue;
            }

            $leadDays = $ao->supplierProduct?->lead_time_days;
            $orderedHistoryAt = $orderedDates->get($order->id)?->created_at;
            $baseOrderedDate = $orderedHistoryAt
                ? Carbon::parse($orderedHistoryAt)
                : ($ao->to_order_date ? Carbon::parse($ao->to_order_date) : null);

            $arrivalDate = $ao->expected_arrival_date ? Carbon::parse($ao->expected_arrival_date) : null;

            if (!$arrivalDate && $leadDays !== null && $baseOrderedDate && (int) $order->status_id >= 5) {
                $arrivalDate = $baseOrderedDate->copy()->addDays(max(0, (int) $leadDays));
            }

            if (!$arrivalDate && $leadDays === null) {
                $rawAr = $ao->supplierProduct?->max_ar_date ?? $ao->supplierProduct?->min_ar_date;
                if ($rawAr && !is_numeric($rawAr)) {
                    $arrivalDate = Carbon::parse($rawAr);
                } elseif ($baseOrderedDate) {
                    $arrivalDate = $baseOrderedDate->copy()->addDays(max(0, (int) ($rawAr ?? 0)));
                }
            }

            if (!$arrivalDate) {
                continue;
            }

            $monthKey = $arrivalDate->format('Y-m');
            $grams = $ao->orderLine
                ? $ao->orderLine->estimatedGrams()
                : $order->totalEstimatedGrams();

            if (!isset($byMonth[$monthKey])) {
                $byMonth[$monthKey] = [
                    'month' => $monthKey,
                    'payable_grams' => 0.0,
                    'order_count' => 0,
                    'items' => [],
                ];
            }

            $byMonth[$monthKey]['payable_grams'] = round($byMonth[$monthKey]['payable_grams'] + $grams, 3);
            $byMonth[$monthKey]['order_count']++;
            $byMonth[$monthKey]['items'][] = [
                'order_id' => $order->id,
                'order_number' => $order->order_number ?: "Order #{$order->id}",
                'odoo_reference' => $ao->orderLine?->odoo_reference_snapshot ?? $ao->orderLine?->product?->odoo_reference,
                'product_name' => $ao->orderLine?->product_name_snapshot ?? $ao->orderLine?->product?->product_name ?? 'Order Items',
                'supplier_name' => $ao->supplierProduct?->supplier?->name ?? 'Supplier',
                'qty' => $ao->orderLine ? $ao->orderLine->effectiveQty() : (int) $order->qty,
                'grams' => round($grams, 3),
                'ordered_date' => $baseOrderedDate?->toDateString(),
                'lead_time_days' => $leadDays,
                'expected_arrival_date' => $arrivalDate->toDateString(),
            ];
        }

        ksort($byMonth);
        return array_values($byMonth);
    }

    /**
     * Compare confirmed_qty (demand) vs closed_qty (fulfilled supply chain) per product.
     *
     * @param array<int> $orderIds
     * @return array<int, array<string, mixed>>
     */
    protected function computeDemandVsSupplyDiff(array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }

        return OrderLine::query()
            ->whereIn('order_id', $orderIds)
            ->leftJoin('products', 'products.id', '=', 'order_lines.product_id')
            ->select([
                'order_lines.product_id',
                DB::raw("MAX(COALESCE(products.odoo_reference, order_lines.odoo_reference_snapshot)) as odoo_reference"),
                DB::raw("MAX(COALESCE(products.product_name, order_lines.product_name_snapshot, 'Unknown')) as product_name"),
                DB::raw("SUM(COALESCE(order_lines.confirmed_qty, order_lines.requested_qty)) as confirmed_qty"),
                DB::raw("SUM(order_lines.closed_qty) as closed_qty"),
                DB::raw("COUNT(order_lines.id) as line_count"),
            ])
            ->groupBy('order_lines.product_id')
            ->get()
            ->map(function ($row) {
                $confirmed = (int) $row->confirmed_qty;
                $closed = (int) $row->closed_qty;
                $diff = $confirmed - $closed;
                $fulfillmentRate = $confirmed > 0 ? round(($closed / $confirmed) * 100, 1) : 0.0;

                return [
                    'product_id' => $row->product_id ? (int) $row->product_id : null,
                    'odoo_reference' => $row->odoo_reference,
                    'product_name' => $row->product_name,
                    'confirmed_qty' => $confirmed,
                    'closed_qty' => $closed,
                    'diff_qty' => $diff,
                    'fulfillment_rate' => $fulfillmentRate,
                    'line_count' => (int) $row->line_count,
                ];
            })
            ->sortByDesc('diff_qty')
            ->values()
            ->all();
    }

    /**
     * Compute supplier error rate: SUM(return_qty) / SUM(arrived_qty) * 100.
     *
     * @param array<int> $orderIds
     * @return array<int, array<string, mixed>>
     */
    protected function computeSupplierErrorRates(array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }

        $rows = OrderLine::query()
            ->whereIn('order_lines.order_id', $orderIds)
            ->join('approved_orders', function ($join) {
                $join->on('approved_orders.order_line_id', '=', 'order_lines.id')
                    ->orOn(function ($q) {
                        $q->on('approved_orders.order_id', '=', 'order_lines.order_id')
                            ->whereNull('approved_orders.order_line_id');
                    });
            })
            ->join('supplier_products', 'supplier_products.id', '=', 'approved_orders.supplier_product_id')
            ->join('suppliers', 'suppliers.id', '=', 'supplier_products.supplier_id')
            ->select([
                'suppliers.id as supplier_id',
                'suppliers.name as supplier_name',
                DB::raw('SUM(order_lines.arrived_qty) as total_arrived_qty'),
                DB::raw('SUM(order_lines.return_qty) as total_return_qty'),
                DB::raw('COUNT(DISTINCT order_lines.order_id) as order_count'),
            ])
            ->groupBy('suppliers.id', 'suppliers.name')
            ->get();

        return $rows->map(function ($row) {
            $arrived = (int) $row->total_arrived_qty;
            $returned = (int) $row->total_return_qty;
            $errorRate = $arrived > 0 ? round(($returned / $arrived) * 100, 2) : 0.0;

            return [
                'supplier_id' => (int) $row->supplier_id,
                'supplier_name' => $row->supplier_name,
                'total_arrived_qty' => $arrived,
                'total_return_qty' => $returned,
                'error_rate_pct' => $errorRate,
                'order_count' => (int) $row->order_count,
            ];
        })->sortByDesc('error_rate_pct')->values()->all();
    }

    /**
     * Calculate average hours spent between consecutive OrderHistory status transitions.
     *
     * @param array<int> $orderIds
     */
    protected function computeStepLeadTimes(array $orderIds, $statuses): array
    {
        if (empty($orderIds)) {
            return [];
        }

        $histories = OrderHistory::query()
            ->whereIn('order_id', $orderIds)
            ->orderBy('order_id')
            ->orderBy('created_at')
            ->get(['order_id', 'status_id', 'created_at']);

        $durationsByStep = [];

        foreach ($histories->groupBy('order_id') as $orderHistories) {
            $prev = null;
            foreach ($orderHistories as $h) {
                if ($prev && (int) $prev->status_id !== (int) $h->status_id) {
                    $key = "{$prev->status_id}->{$h->status_id}";
                    $hours = max(0, $prev->created_at->diffInMinutes($h->created_at) / 60.0);
                    $durationsByStep[$key]['from_status_id'] = (int) $prev->status_id;
                    $durationsByStep[$key]['to_status_id'] = (int) $h->status_id;
                    $durationsByStep[$key]['samples'][] = $hours;
                }
                $prev = $h;
            }
        }

        $result = [];
        foreach ($durationsByStep as $step) {
            $samples = $step['samples'];
            sort($samples);
            $count = count($samples);
            $avg = $count > 0 ? round(array_sum($samples) / $count, 2) : 0.0;
            $median = $count > 0 ? round($samples[(int) floor($count / 2)], 2) : 0.0;

            $result[] = [
                'from_status_id' => $step['from_status_id'],
                'from_status_name' => $statuses->get($step['from_status_id'])?->name ?? "Status #{$step['from_status_id']}",
                'to_status_id' => $step['to_status_id'],
                'to_status_name' => $statuses->get($step['to_status_id'])?->name ?? "Status #{$step['to_status_id']}",
                'sample_count' => $count,
                'avg_hours' => $avg,
                'median_hours' => $median,
            ];
        }

        usort($result, fn ($a, $b) => $a['from_status_id'] <=> $b['from_status_id']);
        return $result;
    }

    /**
     * Calculate Todo handle lead time (created_at -> closed_at) and SLA adherence for Order Todos.
     *
     * @param array<int> $orderIds
     */
    protected function computeTodoHandleLeadTimes(array $orderIds): array
    {
        if (empty($orderIds)) {
            return ['overall_avg_hours' => 0.0, 'sla_on_time_rate' => 0.0, 'by_rule' => []];
        }

        $refs = TodoReference::query()
            ->where('reference_type', Order::class)
            ->whereIn('reference_id', $orderIds)
            ->with(['todo.creationRule', 'todo.dueTime.category'])
            ->get();

        $allHours = [];
        $totalClosedWithDue = 0;
        $onTimeCount = 0;
        $grouped = [];

        foreach ($refs as $ref) {
            $todo = $ref->todo;
            if (!$todo) {
                continue;
            }

            $label = $todo->creationRule?->name
                ?? $todo->dueTime?->category?->name
                ?? 'Manual Order Todo';

            if (!isset($grouped[$label])) {
                $grouped[$label] = [
                    'label' => $label,
                    'total_tasks' => 0,
                    'closed_tasks' => 0,
                    'open_tasks' => 0,
                    'hours' => [],
                    'on_time' => 0,
                    'with_due' => 0,
                ];
            }

            $grouped[$label]['total_tasks']++;

            if ($todo->closed_at) {
                $grouped[$label]['closed_tasks']++;
                $hours = max(0, $todo->created_at->diffInMinutes($todo->closed_at) / 60.0);
                $grouped[$label]['hours'][] = $hours;
                $allHours[] = $hours;

                if ($todo->due_date) {
                    $grouped[$label]['with_due']++;
                    $totalClosedWithDue++;
                    if ($todo->closed_at->lte($todo->due_date)) {
                        $grouped[$label]['on_time']++;
                        $onTimeCount++;
                    }
                }
            } else {
                $grouped[$label]['open_tasks']++;
            }
        }

        $byRule = collect($grouped)->map(function ($g) {
            $count = count($g['hours']);
            return [
                'label' => $g['label'],
                'total_tasks' => $g['total_tasks'],
                'closed_tasks' => $g['closed_tasks'],
                'open_tasks' => $g['open_tasks'],
                'avg_hours' => $count > 0 ? round(array_sum($g['hours']) / $count, 2) : 0.0,
                'sla_on_time_rate' => $g['with_due'] > 0 ? round(($g['on_time'] / $g['with_due']) * 100, 1) : 100.0,
            ];
        })->values()->all();

        return [
            'overall_avg_hours' => count($allHours) > 0 ? round(array_sum($allHours) / count($allHours), 2) : 0.0,
            'sla_on_time_rate' => $totalClosedWithDue > 0 ? round(($onTimeCount / $totalClosedWithDue) * 100, 1) : 100.0,
            'by_rule' => $byRule,
        ];
    }

    /**
     * Report forecast arrival date mismatch Purchase Orders and rank suppliers by arrival date mismatches
     * (compares expected_arrival_date against actual Status 6 Arrived date or today if still overdue in Status 5).
     *
     * @param array<int> $orderIds
     * @return array{orders: array<int, array<string, mixed>>, by_supplier: array<int, array<string, mixed>>}
     */
    protected function computeArrivalMismatchReport(array $orderIds): array
    {
        if (empty($orderIds)) {
            return ['orders' => [], 'by_supplier' => []];
        }

        // Earliest timestamp when each order entered Status 5 (Ordered) and Status 6 (Arrived)
        $histories = OrderHistory::query()
            ->whereIn('order_id', $orderIds)
            ->whereIn('status_id', [5, 6])
            ->orderBy('created_at')
            ->get(['order_id', 'status_id', 'created_at']);

        $orderedDates = [];
        $arrivedDates = [];
        foreach ($histories as $h) {
            if ((int) $h->status_id === 5 && !isset($orderedDates[$h->order_id])) {
                $orderedDates[$h->order_id] = Carbon::parse($h->created_at)->startOfDay();
            }
            if ((int) $h->status_id === 6 && !isset($arrivedDates[$h->order_id])) {
                $arrivedDates[$h->order_id] = Carbon::parse($h->created_at)->startOfDay();
            }
        }

        $approved = ApprovedOrder::query()
            ->whereIn('order_id', $orderIds)
            ->with(['order.status', 'orderLine.product', 'supplierProduct.supplier'])
            ->get();

        $today = Carbon::today();
        $mismatchOrders = [];
        $supplierStats = [];

        foreach ($approved as $ao) {
            $order = $ao->order;
            if (!$order || (int) $order->status_id === 8 || (int) $order->status_id < 5) {
                continue;
            }

            $leadDays = $ao->supplierProduct?->lead_time_days;
            $baseOrderedDate = $orderedDates[$order->id]
                ?? ($ao->to_order_date ? Carbon::parse($ao->to_order_date)->startOfDay() : null);

            $forecastDate = $ao->expected_arrival_date
                ? Carbon::parse($ao->expected_arrival_date)->startOfDay()
                : ($leadDays !== null && $baseOrderedDate
                    ? $baseOrderedDate->copy()->addDays(max(0, (int) $leadDays))
                    : null);

            if (!$forecastDate) {
                continue;
            }

            $supplierId = $ao->supplierProduct?->supplier_id ?? 0;
            $supplierName = $ao->supplierProduct?->supplier?->name ?? 'Unknown Supplier';

            if (!isset($supplierStats[$supplierId])) {
                $supplierStats[$supplierId] = [
                    'supplier_id' => $supplierId,
                    'supplier_name' => $supplierName,
                    'total_tracked' => 0,
                    'mismatch_count' => 0,
                    'late_count' => 0,
                    'early_count' => 0,
                    'on_time_count' => 0,
                    'delay_days_list' => [],
                ];
            }

            $supplierStats[$supplierId]['total_tracked']++;

            $actualDate = $arrivedDates[$order->id] ?? null;
            $varianceDays = 0;
            $mismatchType = 'on_time';

            if ($actualDate) {
                // Positive = arrived late, Negative = arrived early
                $varianceDays = (int) $forecastDate->diffInDays($actualDate, false);
                if ($varianceDays > 0) {
                    $mismatchType = 'late';
                } elseif ($varianceDays < 0) {
                    $mismatchType = 'early';
                }
            } elseif ((int) $order->status_id === 5 && $today->gt($forecastDate)) {
                // Still in Ordered status past forecast arrival date -> Overdue!
                $varianceDays = (int) $forecastDate->diffInDays($today, false);
                $mismatchType = 'overdue';
            }

            if ($mismatchType === 'on_time') {
                $supplierStats[$supplierId]['on_time_count']++;
                continue;
            }

            $supplierStats[$supplierId]['mismatch_count']++;
            if ($mismatchType === 'late' || $mismatchType === 'overdue') {
                $supplierStats[$supplierId]['late_count']++;
                $supplierStats[$supplierId]['delay_days_list'][] = $varianceDays;
            } elseif ($mismatchType === 'early') {
                $supplierStats[$supplierId]['early_count']++;
            }

            $mismatchOrders[] = [
                'order_id' => $order->id,
                'order_number' => $order->order_number ?: "Order #{$order->id}",
                'status_name' => $order->status?->name ?? "Status #{$order->status_id}",
                'odoo_reference' => $ao->orderLine?->odoo_reference_snapshot ?? $ao->orderLine?->product?->odoo_reference,
                'product_name' => $ao->orderLine?->product_name_snapshot ?? $ao->orderLine?->product?->product_name ?? 'Order Items',
                'supplier_id' => $supplierId,
                'supplier_name' => $supplierName,
                'ordered_date' => $baseOrderedDate?->toDateString(),
                'lead_time_days' => $leadDays,
                'expected_arrival_date' => $forecastDate->toDateString(),
                'actual_arrival_date' => $actualDate?->toDateString(),
                'variance_days' => $varianceDays,
                'mismatch_type' => $mismatchType,
            ];
        }

        // Sort mismatch POs: overdue/late with largest delay first, then early
        usort($mismatchOrders, function ($a, $b) {
            return $b['variance_days'] <=> $a['variance_days'];
        });

        // Rank suppliers by most mismatches (late count, then total mismatches, then avg delay)
        $bySupplier = collect($supplierStats)->map(function ($s) {
            $delays = $s['delay_days_list'];
            $tracked = max(1, $s['total_tracked']);
            return [
                'supplier_id' => $s['supplier_id'],
                'supplier_name' => $s['supplier_name'],
                'total_tracked' => $s['total_tracked'],
                'mismatch_count' => $s['mismatch_count'],
                'late_count' => $s['late_count'],
                'early_count' => $s['early_count'],
                'on_time_count' => $s['on_time_count'],
                'mismatch_rate' => round(($s['mismatch_count'] / $tracked) * 100, 1),
                'avg_delay_days' => count($delays) > 0 ? round(array_sum($delays) / count($delays), 1) : 0.0,
                'max_delay_days' => count($delays) > 0 ? max($delays) : 0,
            ];
        })->sortByDesc(function ($s) {
            return ($s['late_count'] * 10000) + ($s['mismatch_count'] * 100) + $s['avg_delay_days'];
        })->values()->all();

        return [
            'orders' => $mismatchOrders,
            'by_supplier' => $bySupplier,
        ];
    }
}
