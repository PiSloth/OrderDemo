<?php

namespace App\Services\Order;

use App\Models\Branch;
use App\Models\DailyReportRecord;
use App\Models\OrderLine;
use App\Models\ProductArrivalOrderMapping;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class MonthlyOrderSaleBalanceService
{
    /**
     * Convert a product's gold_type to its မီးလင်း (Mee Lin) pure-gold multiplier:
     * - မီးလင်း      x 1
     * - ၁၅ပဲရည်     x 16 / 17
     * - ဒင်္ဂါး        x 16 / 17.5
     * - ၁၄ပဲရည်     x 16 / 18
     * - ၁၃ပဲရည်     x 16 / 18
     * - 18K          x 0.75
     */
    public static function meeLinFactor(?string $goldType): float
    {
        $raw = trim((string) ($goldType ?? ''));
        if ($raw === '') {
            return 1.0;
        }
        $normalized = mb_strtolower(preg_replace('/\s+/u', '', $raw));

        if (str_contains($normalized, '18k')) {
            return 0.75;
        }
        if (str_contains($normalized, 'မီးလင်း') || $normalized === '16p' || str_contains($normalized, '၁၆ပဲ') || str_contains($normalized, '16ပဲ')) {
            return 1.0;
        }
        if (str_contains($normalized, '၁၅ပဲ') || $normalized === '15p' || str_contains($normalized, '15ပဲ')) {
            return 16.0 / 17.0;
        }
        if (str_contains($normalized, 'ဒင်္ဂါး') || str_contains($normalized, 'dinga')) {
            return 16.0 / 17.5;
        }
        if (str_contains($normalized, '၁၄ပဲ') || $normalized === '14p' || str_contains($normalized, '14ပဲ')) {
            return 16.0 / 18.0;
        }
        if (str_contains($normalized, '၁၃ပဲ') || $normalized === '13p' || str_contains($normalized, '13ပဲ')) {
            return 16.0 / 18.0;
        }

        return 1.0;
    }

    /**
     * Build the Monthly Order vs Sale Balance hero card data for the current month.
     */
    public function buildMonthlyHeroStats(?Carbon $monthStart = null, ?Carbon $monthEnd = null, ?Collection $branches = null): array
    {
        $monthStart = $monthStart ? $monthStart->copy()->startOfDay() : Carbon::now()->startOfMonth()->startOfDay();
        $monthEnd = $monthEnd ? $monthEnd->copy()->endOfDay() : Carbon::now()->endOfMonth()->endOfDay();
        $branches = $branches ?? Branch::orderBy('name')->get(['id', 'name', 'is_jewelry_shop']);

        // All non-canceled order lines from orders created within this month
        $monthlyLines = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhere('line_status', '!=', 'canceled'))
            ->whereHas('order', function ($q) use ($monthStart, $monthEnd) {
                $q->where('is_scheduled', false)
                    ->where('status_id', '!=', 8)
                    ->whereBetween('created_at', [$monthStart, $monthEnd]);
            })
            ->with([
                'order:id,branch_id,status_id,created_at',
                'approvedOrder.supplierProduct.supplier:id,name',
            ])
            ->get();

        $monthlyLineIds = $monthlyLines->pluck('id')->all();

        // Arrived grams from supplier named "Inventory" via ProductArrivalOrderMapping for these monthly lines
        $inventoryMappedGramsByLine = [];
        if (!empty($monthlyLineIds)) {
            $invMappings = ProductArrivalOrderMapping::query()
                ->whereIn('order_line_id', $monthlyLineIds)
                ->whereHas('arrivalLine.arrival.supplier', function ($q) {
                    $q->whereRaw('LOWER(TRIM(name)) = ?', ['inventory']);
                })
                ->with(['arrivalLine:id,weight_min,weight_max'])
                ->get();

            foreach ($invMappings as $mapping) {
                $lid = (int) $mapping->order_line_id;
                $wMin = (float) ($mapping->arrivalLine?->weight_min ?? 0);
                $wMax = (float) ($mapping->arrivalLine?->weight_max ?? 0);
                $avgW = ($wMin + $wMax) / 2;
                $qty = max(0, (int) $mapping->mapped_qty);
                $inventoryMappedGramsByLine[$lid] = ($inventoryMappedGramsByLine[$lid] ?? 0.0) + ($avgW * $qty);
            }
        }

        $orderGramsByBranch = [];
        $totalOrderedGrams = 0.0;
        $totalInventoryArrivedExcluded = 0.0;

        foreach ($monthlyLines as $line) {
            $branchId = (int) ($line->order?->branch_id ?? 0);
            $lineGrams = (float) $line->estimatedGrams();

            $invArrivedGrams = 0.0;
            if (isset($inventoryMappedGramsByLine[$line->id])) {
                $invArrivedGrams = $inventoryMappedGramsByLine[$line->id];
            } else {
                $supplierName = strtolower(trim((string) ($line->approvedOrder?->supplierProduct?->supplier?->name ?? '')));
                $arrivedQty = max(0, (int) ($line->arrived_qty ?? 0));
                if ($supplierName === 'inventory' && $arrivedQty > 0) {
                    $avgW = (((float) $line->weight_min) + ((float) $line->weight_max)) / 2;
                    $invArrivedGrams = $avgW * $arrivedQty;
                }
            }

            $netLineGrams = max(0.0, $lineGrams - $invArrivedGrams);
            $totalInventoryArrivedExcluded += $invArrivedGrams;
            $totalOrderedGrams += $netLineGrams;
            $orderGramsByBranch[$branchId] = ($orderGramsByBranch[$branchId] ?? 0.0) + $netLineGrams;
        }

        // Branch Total Sale (This Month): canonical gold gram + 18K gram + pandora gram
        $saleRecords = DailyReportRecord::query()
            ->join('daily_reports', 'daily_reports.id', '=', 'daily_report_records.daily_report_id')
            ->whereBetween('daily_report_records.report_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->select(
                'daily_report_records.branch_id',
                'daily_report_records.number',
                'daily_reports.properties',
                'daily_reports.is_sale_gram'
            )
            ->get();

        $saleGramsByBranch = [];
        $totalSaleGrams = 0.0;

        foreach ($saleRecords as $rec) {
            $props = is_string($rec->properties) ? json_decode($rec->properties, true) : $rec->properties;
            $isMatch = false;

            if (is_array($props) && !empty($props)) {
                $scope = strtolower((string) ($props['scope'] ?? ''));
                $matric = strtolower((string) ($props['matric_type'] ?? ''));
                $type = strtolower((string) ($props['product_type'] ?? ''));

                if ($scope === 'sale' && $matric === 'weight' && in_array($type, ['gold', '18k', 'pandora'], true)) {
                    $isMatch = true;
                }
            } elseif (!empty($rec->is_sale_gram)) {
                $isMatch = true;
            }

            if (!$isMatch) {
                continue;
            }

            $bId = (int) $rec->branch_id;
            $val = (float) ($rec->number ?? 0);
            $saleGramsByBranch[$bId] = ($saleGramsByBranch[$bId] ?? 0.0) + $val;
            $totalSaleGrams += $val;
        }

        $branchRows = [];
        foreach ($branches as $branch) {
            $bId = (int) $branch->id;
            $ordG = round((float) ($orderGramsByBranch[$bId] ?? 0.0), 3);
            $saleG = round((float) ($saleGramsByBranch[$bId] ?? 0.0), 2);

            if (!$branch->is_jewelry_shop && $ordG <= 0 && $saleG <= 0) {
                continue;
            }

            $branchRows[] = [
                'branch_id' => $bId,
                'branch_name' => $branch->name,
                'order_gram' => $ordG,
                'sale_gram' => $saleG,
            ];
        }

        return [
            'month_label' => $monthStart->format('F Y'),
            'total_ordered_gram' => round($totalOrderedGrams, 3),
            'total_sale_gram' => round($totalSaleGrams, 2),
            'excluded_inventory_arrived_gram' => round($totalInventoryArrivedExcluded, 3),
            'branches' => $branchRows,
        ];
    }

    /**
     * Compute per-supplier Approved (ready-to-order) and Ordered (in-production / awaiting arrival)
     * total grams converted to မီးလင်း (Mee Lin) unit.
     */
    public function buildSupplierMeeLinStats(): array
    {
        $stats = [];

        // 1. Approved (ready-to-order) lines per supplier
        $approvedLines = OrderLine::query()
            ->whereNull('supplier_purchase_order_id')
            ->where(function ($q) {
                $q->where(function ($sub) {
                    $sub->whereHas('order', fn ($oq) => $oq->where('status_id', 4)->where('is_scheduled', false))
                        ->where(fn ($ls) => $ls->whereNull('line_status')->orWhereNotIn('line_status', ['pending_approval', 'ordered', 'arrived', 'closed', 'canceled']));
                })->orWhere(function ($sub) {
                    $sub->where('line_status', 'approved')
                        ->whereHas('order', fn ($oq) => $oq->where('status_id', 3)->where('is_scheduled', false));
                });
            })
            ->whereHas('approvedOrder.supplierProduct.supplier')
            ->with([
                'product:id,gold_type',
                'approvedOrder.supplierProduct:id,supplier_id',
            ])
            ->get();

        foreach ($approvedLines as $line) {
            $sid = (int) ($line->approvedOrder?->supplierProduct?->supplier_id ?? 0);
            if ($sid <= 0) {
                continue;
            }
            $raw = (float) $line->estimatedGrams();
            $meelin = $raw * self::meeLinFactor($line->product?->gold_type);

            if (!isset($stats[$sid])) {
                $stats[$sid] = [
                    'approved_meelin_gram' => 0.0,
                    'approved_raw_gram' => 0.0,
                    'ordered_meelin_gram' => 0.0,
                    'ordered_raw_gram' => 0.0,
                ];
            }
            $stats[$sid]['approved_meelin_gram'] += $meelin;
            $stats[$sid]['approved_raw_gram'] += $raw;
        }

        // 2. Ordered (currently on SupplierPurchaseOrder and not yet arrived/closed/canceled) lines per supplier
        $orderedLines = OrderLine::query()
            ->whereNotNull('supplier_purchase_order_id')
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($oq) => $oq->where('status_id', '!=', 8)->where('is_scheduled', false))
            ->with([
                'product:id,gold_type',
                'supplierPurchaseOrder:id,supplier_id',
                'approvedOrder.supplierProduct:id,supplier_id',
            ])
            ->get();

        foreach ($orderedLines as $line) {
            $sid = (int) ($line->supplierPurchaseOrder?->supplier_id ?? $line->approvedOrder?->supplierProduct?->supplier_id ?? 0);
            if ($sid <= 0) {
                continue;
            }
            $raw = (float) $line->estimatedGrams();
            $meelin = $raw * self::meeLinFactor($line->product?->gold_type);

            if (!isset($stats[$sid])) {
                $stats[$sid] = [
                    'approved_meelin_gram' => 0.0,
                    'approved_raw_gram' => 0.0,
                    'ordered_meelin_gram' => 0.0,
                    'ordered_raw_gram' => 0.0,
                ];
            }
            $stats[$sid]['ordered_meelin_gram'] += $meelin;
            $stats[$sid]['ordered_raw_gram'] += $raw;
        }

        foreach ($stats as $sid => $row) {
            $stats[$sid] = [
                'approved_meelin_gram' => round($row['approved_meelin_gram'], 2),
                'approved_raw_gram' => round($row['approved_raw_gram'], 2),
                'ordered_meelin_gram' => round($row['ordered_meelin_gram'], 2),
                'ordered_raw_gram' => round($row['ordered_raw_gram'], 2),
            ];
        }

        return $stats;
    }
}
