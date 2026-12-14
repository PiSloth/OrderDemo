<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class AnalyticsController extends Controller
{
    public function oos(Request $request): Response
    {
        $selectedBranchIds = array_values(
            array_filter(
                array_map('intval', (array) $request->query('branches', [])),
                fn ($v) => $v > 0
            )
        );

        $latestFocusSub = DB::table('focus_sales')
            ->select('branch_psi_product_id', DB::raw('MAX(id) as latest_focus_id'))
            ->groupBy('branch_psi_product_id');

        $avgSaleSub = DB::table('real_sales')
            ->select('branch_psi_product_id', DB::raw('AVG(qty) as avg_sale'))
            ->groupBy('branch_psi_product_id');

        $latestStockSub = DB::table('psi_stocks')
            ->select('branch_psi_product_id', DB::raw('MAX(id) as latest_stock_id'))
            ->groupBy('branch_psi_product_id');

        $latestPhotoSub = DB::table('product_photos')
            ->select('psi_product_id', DB::raw('MAX(id) as latest_photo_id'))
            ->groupBy('psi_product_id');

        $rawAnalysis = DB::table('branch_psi_products as bpsi')
            ->join('psi_products as p', 'p.id', '=', 'bpsi.psi_product_id')
            ->leftJoin('shapes as shp', 'shp.id', '=', 'p.shape_id')
            ->leftJoin('branches as b', 'b.id', '=', 'bpsi.branch_id')
            ->leftJoin('uoms', 'uoms.id', '=', 'p.uom_id')
            ->leftJoinSub($latestFocusSub, 'latest_focus', fn ($j) => $j->on('latest_focus.branch_psi_product_id', '=', 'bpsi.id'))
            ->leftJoin('focus_sales as fs_latest', 'fs_latest.id', '=', 'latest_focus.latest_focus_id')
            ->leftJoinSub($avgSaleSub, 'rs_avg', fn ($j) => $j->on('rs_avg.branch_psi_product_id', '=', 'bpsi.id'))
            ->leftJoinSub($latestStockSub, 'ls', fn ($j) => $j->on('ls.branch_psi_product_id', '=', 'bpsi.id'))
            ->leftJoin('psi_stocks as pst', 'pst.id', '=', 'ls.latest_stock_id')
            ->leftJoinSub($latestPhotoSub, 'lp', fn ($j) => $j->on('lp.psi_product_id', '=', 'p.id'))
            ->leftJoin('product_photos as photo', 'photo.id', '=', 'lp.latest_photo_id')
            ->where('bpsi.is_suspended', '=', 'false')
            ->when(!empty($selectedBranchIds), fn ($q) => $q->whereIn('b.id', $selectedBranchIds))
            ->orderBy('shp.name')
            ->orderBy('b.name')
            ->select([
                'shp.name AS product',
                'b.name AS branch',
                'pst.inventory_balance AS balance',
                'p.weight',
                'p.length',
                'uoms.name AS uom',
                'photo.image',
                DB::raw('COALESCE(rs_avg.avg_sale, 0) AS avg_sale'),
                'fs_latest.qty AS focus',
            ])
            ->get();

        $now = Carbon::now();
        $groups = [];

        foreach ($rawAnalysis as $data) {
            $key = $data->product . ' / ' . $data->weight . ' g/ size-' . $data->length . ' ' . $data->uom;
            $branchName = ucfirst((string) $data->branch);

            if (!isset($groups[$key])) {
                $groups[$key] = [
                    'product_key' => $key,
                    'image' => $data->image ?? '',
                    'rows' => [],
                    'total_sale' => 0,
                    'total_focus' => 0,
                    'total_stock' => 0,
                ];
            }

            $balance = (float) ($data->balance ?? 0);
            $focus = (float) ($data->focus ?? 0);
            $avgSale = (int) ceil((float) ($data->avg_sale ?? 0));
            $remainingToSale = (int) floor($balance / ($avgSale > 0 ? $avgSale : 1));
            $dueCarbon = $balance == 0 ? $now->copy() : $now->copy()->addDays($remainingToSale);
            $diffDays = (int) $now->diffInDays($dueCarbon);

            $groups[$key]['rows'][] = [
                'branch' => $branchName,
                'focus' => $data->focus,
                'avg_sale' => $avgSale,
                'balance' => $balance,
                'remaining_to_sale' => $remainingToSale,
                'due_date' => $dueCarbon->format('M j, y'),
                'diff_days' => $diffDays,
            ];

            $groups[$key]['total_sale'] += $avgSale;
            $groups[$key]['total_focus'] += $focus;
            $groups[$key]['total_stock'] += $balance;
        }

        $analysisList = array_values(array_map(function ($g) use ($now) {
            $tSale = (int) $g['total_sale'];
            $tStock = (int) $g['total_stock'];
            $tAvg = max(1, $tSale);
            $tRemaining = (int) floor($tStock / $tAvg);
            $tDueCarbon = $tStock === 0 ? $now->copy() : $now->copy()->addDays($tRemaining);
            $tDiff = (int) $now->diffInDays($tDueCarbon);

            $g['total'] = [
                'focus' => (int) $g['total_focus'],
                'sale' => $tSale,
                'stock' => $tStock,
                'remaining' => $tRemaining,
                'due_date' => $tDueCarbon->format('M j, y'),
                'diff_days' => $tDiff,
            ];
            return $g;
        }, $groups));

        $branchOptions = Branch::select('id', 'name')
            ->orderBy('name')
            ->get()
            ->map(fn ($b) => ['id' => $b->id, 'name' => ucfirst((string) $b->name)])
            ->values();

        return Inertia::render('Psi/OutOfStockAnalysis', [
            'analysis' => $analysisList,
            'branchOptions' => $branchOptions,
            'selectedBranchIds' => $selectedBranchIds,
        ]);
    }

    public function report(Request $request): Response
    {
        $periodDays = max(1, (int) $request->query('periodDays', 30));
        $since = Carbon::today()->subDays($periodDays - 1)->toDateString();
        $today = Carbon::today();

        $latestFocusSub = DB::table('focus_sales')
            ->select('branch_psi_product_id', DB::raw('MAX(id) as latest_focus_id'))
            ->groupBy('branch_psi_product_id');

        $latestArrivalSub = DB::table('branch_lead_days')
            ->select('branch_psi_product_id', DB::raw('MAX(id) as latest_arrival_id'))
            ->groupBy('branch_psi_product_id');

        $realSalesPeriodSub = DB::table('real_sales')
            ->select('branch_psi_product_id', DB::raw('SUM(qty) as real_qty_period'))
            ->where('sale_date', '>=', $since)
            ->groupBy('branch_psi_product_id');

        $latestPhotoSub = DB::table('product_photos')
            ->select('psi_product_id', DB::raw('MAX(id) as latest_photo_id'))
            ->groupBy('psi_product_id');

        $rows = DB::table('branch_psi_products as bpp')
            ->leftJoin('branches as b', 'b.id', '=', 'bpp.branch_id')
            ->leftJoin('psi_products as p', 'p.id', '=', 'bpp.psi_product_id')
            ->leftJoin('shapes as s', 's.id', '=', 'p.shape_id')
            ->leftJoinSub($latestPhotoSub, 'lp', fn ($j) => $j->on('lp.psi_product_id', '=', 'p.id'))
            ->leftJoin('product_photos as pp', 'pp.id', '=', 'lp.latest_photo_id')
            ->leftJoin('psi_stocks as st', 'st.branch_psi_product_id', '=', 'bpp.id')
            ->leftJoin('reorder_points as rp', 'rp.psi_stock_id', '=', 'st.id')
            ->leftJoinSub($latestFocusSub, 'lf', fn ($j) => $j->on('lf.branch_psi_product_id', '=', 'bpp.id'))
            ->leftJoin('focus_sales as fs_latest', 'fs_latest.id', '=', 'lf.latest_focus_id')
            ->leftJoinSub($latestArrivalSub, 'la', fn ($j) => $j->on('la.branch_psi_product_id', '=', 'bpp.id'))
            ->leftJoin('branch_lead_days as bld_latest', 'bld_latest.id', '=', 'la.latest_arrival_id')
            ->leftJoinSub($realSalesPeriodSub, 'rs', fn ($j) => $j->on('rs.branch_psi_product_id', '=', 'bpp.id'))
            ->select([
                'bpp.id as branch_psi_product_id',
                'b.id as branch_id',
                'b.name as branch_name',
                'p.id as psi_product_id',
                's.name as product_name',
                'p.weight as weight',
                'pp.image as photo',
                DB::raw('COALESCE(st.inventory_balance, 0) as inventory_balance'),
                DB::raw('COALESCE(rp.safty_day, 0) as safety_day'),
                DB::raw('COALESCE(rp.display_qty, 0) as display_qty'),
                DB::raw('COALESCE(fs_latest.qty, 0) as focus_qty'),
                DB::raw('COALESCE(bld_latest.quantity, 0) as arrival_day'),
                DB::raw('COALESCE(rs.real_qty_period, 0) as real_qty_period'),
            ])
            ->orderBy('b.name')
            ->orderBy('s.name')
            ->get();

        $analytics = $rows->map(function ($r) use ($periodDays, $today) {
            $inventory = (float) ($r->inventory_balance ?? 0);
            $focusQty = (float) ($r->focus_qty ?? 0);
            $arrivalDay = (int) ($r->arrival_day ?? 0);
            $safetyDay = (float) ($r->safety_day ?? 0);
            $displayQty = (float) ($r->display_qty ?? 0);
            $realPeriodQty = (float) ($r->real_qty_period ?? 0);

            $realAvgPerDay = $realPeriodQty / $periodDays;
            $bufferDays = max(0, (float) $arrivalDay + $safetyDay);
            $minWithFocus = ceil(($bufferDays * $focusQty) + $displayQty);
            $minWithReal = ceil(($bufferDays * $realAvgPerDay) + $displayQty);
            $minDiffQty = $minWithFocus - $minWithReal;

            $baseMinFocus = ceil((max(0, $safetyDay) * $focusQty) + $displayQty);
            $baseMinReal = ceil((max(0, $safetyDay) * $realAvgPerDay) + $displayQty);
            $minDiffPercent = $minWithReal > 0 ? ($minDiffQty / $minWithReal) * 100 : null;

            $outOfStockDays = null;
            $outOfStockDate = null;
            if ($realAvgPerDay > 0) {
                $outOfStockDays = (int) floor($inventory / $realAvgPerDay);
                $outOfStockDate = $today->copy()->addDays($outOfStockDays)->toDateString();
            }

            $minGapQty = $inventory - $minWithFocus;

            $condition = 'OK';
            if ($realAvgPerDay <= 0) {
                $condition = 'NO SALES';
            } elseif ($inventory <= 0) {
                $condition = 'OUT';
            } elseif ($inventory < $minWithFocus) {
                $condition = 'SHORT';
            } elseif ($minGapQty > 0) {
                $condition = 'OVER';
            }

            return [
                'branch_id' => (int) ($r->branch_id ?? 0),
                'branch_name' => (string) ($r->branch_name ?? ''),
                'psi_product_id' => (int) ($r->psi_product_id ?? 0),
                'product_name' => (string) ($r->product_name ?? ''),
                'weight' => (string) ($r->weight ?? ''),
                'photo' => $r->photo ?? null,
                'inventory_balance' => $inventory,
                'focus_qty' => $focusQty,
                'arrival_day' => $arrivalDay,
                'safety_day' => $safetyDay,
                'display_qty' => $displayQty,
                'base_min_focus' => $baseMinFocus,
                'base_min_real' => $baseMinReal,
                'min_with_focus' => $minWithFocus,
                'min_with_real' => $minWithReal,
                'min_diff_qty' => $minDiffQty,
                'min_diff_percent' => $minDiffPercent,
                'real_qty_period' => $realPeriodQty,
                'real_avg_per_day' => $realAvgPerDay,
                'out_of_stock_days' => $outOfStockDays,
                'out_of_stock_date' => $outOfStockDate,
                'min_gap_qty' => $minGapQty,
                'condition' => $condition,
            ];
        });

        $trendProducts = $analytics
            ->groupBy('psi_product_id')
            ->map(function ($items) use ($periodDays) {
                $first = $items->first();
                $totalInventory = (float) $items->sum('inventory_balance');
                $totalBaseMinFocus = (float) $items->sum('base_min_focus');
                $totalMinWithFocus = (float) $items->sum('min_with_focus');
                $totalMinWithReal = (float) $items->sum('min_with_real');
                $totalFocusPerDay = (float) $items->sum('focus_qty');
                $totalRealPeriodQty = (float) $items->sum('real_qty_period');
                $totalRealAvgPerDay = $totalRealPeriodQty / $periodDays;
                $minDiffQty = $totalMinWithFocus - $totalMinWithReal;
                $overUnderVsMinFocus = $totalInventory - $totalMinWithFocus;
                $minDiffPercent = $totalMinWithReal > 0 ? ($minDiffQty / $totalMinWithReal) * 100 : null;

                $branchConditions = $items->pluck('condition')->filter()->values();
                $status = 'OK';
                if ($branchConditions->contains('OUT')) {
                    $status = 'OUT';
                } elseif ($branchConditions->contains('SHORT')) {
                    $status = 'SHORT';
                } elseif ($branchConditions->every(fn ($c) => $c === 'NO SALES')) {
                    $status = 'NO SALES';
                } elseif ($overUnderVsMinFocus > 0) {
                    $status = 'OVER';
                }

                return [
                    'psi_product_id' => (int) ($first['psi_product_id'] ?? 0),
                    'product_name' => (string) ($first['product_name'] ?? ''),
                    'weight' => (string) ($first['weight'] ?? ''),
                    'photo' => $first['photo'] ?? null,
                    'status' => $status,
                    'total_inventory' => $totalInventory,
                    'total_base_min_focus' => $totalBaseMinFocus,
                    'total_min_with_focus' => $totalMinWithFocus,
                    'total_min_with_real' => $totalMinWithReal,
                    'total_focus_per_day' => $totalFocusPerDay,
                    'total_real_avg_per_day' => $totalRealAvgPerDay,
                    'min_diff_qty' => $minDiffQty,
                    'min_diff_percent' => $minDiffPercent,
                    'over_under_vs_min_focus' => $overUnderVsMinFocus,
                    'branches' => $items->sortBy('branch_name')->values()->all(),
                ];
            })
            ->sortBy('product_name')
            ->values();

        return Inertia::render('Psi/Report', [
            'periodDays' => $periodDays,
            'since' => $since,
            'trendProducts' => $trendProducts,
        ]);
    }

    public function saleLoss(): Response
    {
        return Inertia::render('Psi/SaleLoss');
    }
}
