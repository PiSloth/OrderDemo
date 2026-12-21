<?php

namespace App\Http\Controllers\Jewelry;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\GroupNumber;
use App\Models\ItemCategory;
use App\Models\JewelryItem;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class JewelryPurchasingDashboardController extends Controller
{
    public function index(Request $request): Response
    {
        $branchId = $request->filled('branch_id') ? (int) $request->input('branch_id') : null;
        $summaryCategoryId = $request->filled('summary_category_id') ? (int) $request->input('summary_category_id') : null;

        $branches = Branch::query()
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn ($b) => ['id' => (int) $b->id, 'name' => (string) $b->name])
            ->all();

        $categories = ItemCategory::query()
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn ($c) => ['id' => (int) $c->id, 'name' => (string) $c->name])
            ->all();

        $groupQuery = GroupNumber::query();
        if (!is_null($branchId)) {
            $groupQuery->whereExists(function ($q) use ($branchId) {
                $q->selectRaw('1')
                    ->from('jewelry_items')
                    ->whereColumn('jewelry_items.group_number_id', 'group_numbers.id')
                    ->where('jewelry_items.branch_id', (int) $branchId);
            });
        }

        $purchaseStatuses = (clone $groupQuery)
            ->select('purchase_status', DB::raw('COUNT(*) as c'))
            ->groupBy('purchase_status')
            ->pluck('c', 'purchase_status')
            ->all();

        $purchaseLabels = ['not_started', 'processing', 'done'];
        $purchaseStatusChart = [
            'labels' => $purchaseLabels,
            'series' => array_map(fn ($k) => (int) ($purchaseStatuses[$k] ?? 0), $purchaseLabels),
        ];

        $registered = (int) JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('is_register', true)
            ->count();
        $notRegistered = (int) JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('is_register', false)
            ->count();
        $registerStatusChart = [
            'labels' => ['registered', 'not_registered'],
            'series' => [$registered, $notRegistered],
        ];

        $todayDate = Carbon::today();
        $finishedGroupIdsToday = (clone $groupQuery)
            ->whereNotNull('finished_at')
            ->whereDate('finished_at', $todayDate)
            ->pluck('id')
            ->all();

        $finishedGroupsToday = count($finishedGroupIdsToday);
        $finishedItemsToday = $finishedGroupsToday
            ? (int) JewelryItem::query()
                ->whereIn('group_number_id', $finishedGroupIdsToday)
                ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
                ->count()
            : 0;

        $groupsCreatedToday = (int) (clone $groupQuery)->whereDate('created_at', $todayDate)->count();
        $purchaseCompletionRate = $groupsCreatedToday > 0 ? round(($finishedGroupsToday / $groupsCreatedToday) * 100, 1) : null;

        $registeredItemsToday = (int) JewelryItem::query()
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('is_register', true)
            ->whereDate('updated_at', $todayDate)
            ->count();

        $today = [
            'finished_groups' => $finishedGroupsToday,
            'finished_items' => $finishedItemsToday,
            'groups_created' => $groupsCreatedToday,
            'purchase_completion_rate' => $purchaseCompletionRate,
            'registered_items' => $registeredItemsToday,
        ];

        $dailyBootcampHistory = [];
        for ($i = 0; $i < 4; $i++) {
            $d = $todayDate->copy()->subDays($i);
            $dailyBootcampHistory[] = [
                'date' => $d->toDateString(),
                'is_today' => $i === 0,
                'skill_winner' => $this->buildDailySkillWinner($d, $branchId),
                'top_registrars' => $this->buildDailyTopRegistrars($d, $branchId),
            ];
        }

        $predictive = $this->buildPredictive($branchId);
        $categoryRegisterSummary = $this->buildCategoryRegisterSummary($branchId);
        $productRegisterSummary = $this->buildProductRegisterSummary($branchId, $summaryCategoryId);
        $purchaseSummaryTotals = $this->buildPurchaseSummaryTotals($branchId, $summaryCategoryId);

        return Inertia::render('Jewelry/Dashboard', [
            'branches' => $branches,
            'categories' => $categories,
            'purchaseStatusChart' => $purchaseStatusChart,
            'registerStatusChart' => $registerStatusChart,
            'today' => $today,
            'dailyBootcampHistory' => $dailyBootcampHistory,
            'predictive' => $predictive,
            'categoryRegisterSummary' => $categoryRegisterSummary,
            'productRegisterSummary' => $productRegisterSummary,
            'purchaseSummaryTotals' => $purchaseSummaryTotals,
            'filters' => [
                'branch_id' => $branchId,
                'summary_category_id' => $summaryCategoryId,
            ],
        ]);
    }

    private function buildPurchaseSummaryTotals(?int $branchId, ?int $categoryId): array
    {
        $purchasedGroups = (int) JewelryItem::query()
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->where('group_numbers.purchase_status', 'done')
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->when(!is_null($categoryId), fn ($q) => $q->where('jewelry_items.item_category_id', (int) $categoryId))
            ->selectRaw('COUNT(DISTINCT jewelry_items.group_number_id) as c')
            ->value('c');

        $isSqlite = DB::getDriverName() === 'sqlite';
        $concatExpr = $isSqlite
            ? "(jewelry_items.group_number_id || '-' || jewelry_items.batch_id)"
            : "CONCAT(jewelry_items.group_number_id, '-', jewelry_items.batch_id)";

        $purchasedBatches = (int) JewelryItem::query()
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->where('group_numbers.purchase_status', 'done')
            ->whereNotNull('jewelry_items.batch_id')
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->when(!is_null($categoryId), fn ($q) => $q->where('jewelry_items.item_category_id', (int) $categoryId))
            ->selectRaw("COUNT(DISTINCT {$concatExpr}) as c")
            ->value('c');

        return [
            'purchased_groups' => $purchasedGroups,
            'purchased_batches' => $purchasedBatches,
        ];
    }

    private function buildCategoryRegisterSummary(?int $branchId): array
    {
        $isSqlite = DB::getDriverName() === 'sqlite';
        $concatExpr = $isSqlite
            ? "(jewelry_items.group_number_id || '-' || jewelry_items.batch_id)"
            : "CONCAT(jewelry_items.group_number_id, '-', jewelry_items.batch_id)";

        return JewelryItem::query()
            ->leftJoin('item_categories', 'item_categories.id', '=', 'jewelry_items.item_category_id')
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->select(
                'jewelry_items.item_category_id as category_id',
                'item_categories.name as category_name',
                DB::raw('COUNT(jewelry_items.id) as total_count'),
                DB::raw('SUM(jewelry_items.total_weight) as total_gram'),
                DB::raw("COUNT(DISTINCT CASE WHEN group_numbers.purchase_status = 'done' THEN jewelry_items.group_number_id ELSE NULL END) as purchased_groups_count"),
                DB::raw("COUNT(DISTINCT CASE WHEN group_numbers.purchase_status = 'done' AND jewelry_items.batch_id IS NOT NULL THEN {$concatExpr} ELSE NULL END) as purchased_batches_count"),
                DB::raw("SUM(CASE WHEN group_numbers.purchase_status = 'done' THEN 1 ELSE 0 END) as purchased_count"),
                DB::raw('SUM(CASE WHEN jewelry_items.is_register = 1 THEN 1 ELSE 0 END) as registered_count'),
            )
            ->groupBy('jewelry_items.item_category_id', 'item_categories.name')
            ->orderByRaw('item_categories.name IS NULL')
            ->orderBy('item_categories.name')
            ->get()
            ->map(fn ($r) => [
                'category_id' => is_null($r->category_id) ? null : (int) $r->category_id,
                'category_name' => (string) ($r->category_name ?? 'Uncategorized'),
                'total_count' => (int) ($r->total_count ?? 0),
                'total_gram' => (float) ($r->total_gram ?? 0),
                'purchased_groups_count' => (int) ($r->purchased_groups_count ?? 0),
                'purchased_batches_count' => (int) ($r->purchased_batches_count ?? 0),
                'purchased_count' => (int) ($r->purchased_count ?? 0),
                'registered_count' => (int) ($r->registered_count ?? 0),
            ])
            ->all();
    }

    private function buildProductRegisterSummary(?int $branchId, ?int $categoryId): array
    {
        return JewelryItem::query()
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->when(!is_null($categoryId), fn ($q) => $q->where('item_category_id', (int) $categoryId))
            ->where('product_name', '!=', '')
            ->select(
                'product_name',
                DB::raw('COUNT(*) as total_count'),
                DB::raw('SUM(total_weight) as total_gram'),
                DB::raw("SUM(CASE WHEN group_numbers.purchase_status = 'done' THEN 1 ELSE 0 END) as purchased_count"),
                DB::raw('SUM(CASE WHEN is_register = 1 THEN 1 ELSE 0 END) as registered_count')
            )
            ->groupBy('product_name')
            ->orderBy('product_name')
            ->get()
            ->map(fn ($r) => [
                'product_name' => (string) ($r->product_name ?? ''),
                'total_count' => (int) ($r->total_count ?? 0),
                'total_gram' => (float) ($r->total_gram ?? 0),
                'purchased_count' => (int) ($r->purchased_count ?? 0),
                'registered_count' => (int) ($r->registered_count ?? 0),
            ])
            ->all();
    }

    private function buildDailySkillWinner(Carbon $date, ?int $branchId): ?array
    {
        $groupQuery = GroupNumber::query();
        if (!is_null($branchId)) {
            $groupQuery->whereExists(function ($q) use ($branchId) {
                $q->selectRaw('1')
                    ->from('jewelry_items')
                    ->whereColumn('jewelry_items.group_number_id', 'group_numbers.id')
                    ->where('jewelry_items.branch_id', (int) $branchId);
            });
        }

        $candidates = (clone $groupQuery)
            ->with('purchaseBy:id,name')
            ->whereNotNull('started_at')
            ->whereNotNull('finished_at')
            ->whereDate('finished_at', $date)
            ->get(['id', 'number', 'purchase_by', 'started_at', 'finished_at']);

        if ($candidates->isEmpty()) {
            return null;
        }

        $winner = $candidates
            ->map(function (GroupNumber $g) {
                return [
                    'group' => $g,
                    'mins' => $g->durationMinutes(),
                    'grade_value' => $g->calculatedSkillGrade(),
                    'grade_label' => $g->skillGradeLabel(),
                ];
            })
            ->sort(function ($a, $b) {
                $gCmp = ($a['grade_value'] ?? 99) <=> ($b['grade_value'] ?? 99);
                if ($gCmp !== 0) {
                    return $gCmp;
                }
                $mCmp = ($a['mins'] ?? PHP_INT_MAX) <=> ($b['mins'] ?? PHP_INT_MAX);
                if ($mCmp !== 0) {
                    return $mCmp;
                }
                return ($a['group']->finished_at?->getTimestamp() ?? 0) <=> ($b['group']->finished_at?->getTimestamp() ?? 0);
            })
            ->first();

        if (!$winner) {
            return null;
        }

        /** @var GroupNumber $g */
        $g = $winner['group'];

        $itemsCount = (int) JewelryItem::query()
            ->where('group_number_id', (int) $g->id)
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->count();

        $registeredCount = (int) JewelryItem::query()
            ->where('group_number_id', (int) $g->id)
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->where('is_register', true)
            ->count();

        return [
            'group_id' => (int) $g->id,
            'group_number' => (string) ($g->number ?? ''),
            'user_id' => (int) ($g->purchase_by ?? 0),
            'user_name' => (string) ($g->purchaseBy?->name ?? '—'),
            'mins' => $winner['mins'],
            'grade_value' => (int) ($winner['grade_value'] ?? 0),
            'grade_label' => $winner['grade_label'],
            'items_count' => $itemsCount,
            'registered_count' => $registeredCount,
        ];
    }

    private function buildDailyTopRegistrars(Carbon $date, ?int $branchId): array
    {
        $rows = JewelryItem::query()
            ->join('users', 'users.id', '=', 'jewelry_items.register_by_id')
            ->where('jewelry_items.is_register', true)
            ->whereNotNull('jewelry_items.register_by_id')
            ->whereDate('jewelry_items.updated_at', $date)
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->groupBy('jewelry_items.register_by_id', 'users.name')
            ->orderByDesc(DB::raw('COUNT(*)'))
            ->limit(3)
            ->get([
                'jewelry_items.register_by_id as user_id',
                'users.name as user_name',
                DB::raw('COUNT(*) as registered_count'),
            ]);

        return $rows
            ->map(fn ($r) => [
                'user_id' => (int) ($r->user_id ?? 0),
                'user_name' => (string) ($r->user_name ?? '—'),
                'registered_count' => (int) ($r->registered_count ?? 0),
            ])
            ->all();
    }

    private function buildPredictive(?int $branchId): array
    {
        $days = 7;
        $start = Carbon::today()->subDays($days - 1);
        $end = Carbon::today();

        $finishedItemByDay = JewelryItem::query()
            ->select(DB::raw('DATE(group_numbers.finished_at) as d'), DB::raw('COUNT(jewelry_items.id) as items'))
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->whereNotNull('group_numbers.finished_at')
            ->whereBetween('group_numbers.finished_at', [$start->copy()->startOfDay(), $end->copy()->endOfDay()])
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->groupBy(DB::raw('DATE(group_numbers.finished_at)'))
            ->pluck('items', 'd')
            ->all();

        $regByDay = JewelryItem::query()
            ->select(DB::raw('DATE(updated_at) as d'), DB::raw('COUNT(*) as items'))
            ->where('is_register', true)
            ->whereBetween('updated_at', [$start->copy()->startOfDay(), $end->copy()->endOfDay()])
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->groupBy(DB::raw('DATE(updated_at)'))
            ->pluck('items', 'd')
            ->all();

        $sumPurchaseItems = 0;
        $sumRegItems = 0;
        for ($i = 0; $i < $days; $i++) {
            $d = $start->copy()->addDays($i)->format('Y-m-d');
            $sumPurchaseItems += (int) ($finishedItemByDay[$d] ?? 0);
            $sumRegItems += (int) ($regByDay[$d] ?? 0);
        }

        $avgPurchasePerDay = $days > 0 ? round($sumPurchaseItems / $days, 2) : 0.0;
        $avgRegisterPerDay = $days > 0 ? round($sumRegItems / $days, 2) : 0.0;

        $remainingPurchaseItems = (int) JewelryItem::query()
            ->join('group_numbers', 'group_numbers.id', '=', 'jewelry_items.group_number_id')
            ->where('group_numbers.purchase_status', '!=', 'done')
            ->when(!is_null($branchId), fn ($q) => $q->where('jewelry_items.branch_id', (int) $branchId))
            ->count();

        $remainingRegisterItems = (int) JewelryItem::query()
            ->where('is_register', false)
            ->when(!is_null($branchId), fn ($q) => $q->where('branch_id', (int) $branchId))
            ->count();

        $daysToClearPurchase = $avgPurchasePerDay > 0 ? (int) ceil($remainingPurchaseItems / $avgPurchasePerDay) : null;
        $daysToClearRegister = $avgRegisterPerDay > 0 ? (int) ceil($remainingRegisterItems / $avgRegisterPerDay) : null;

        return [
            'window_days' => $days,
            'avg_purchase_items_per_day' => $avgPurchasePerDay,
            'avg_register_items_per_day' => $avgRegisterPerDay,
            'remaining_purchase_items' => $remainingPurchaseItems,
            'remaining_register_items' => $remainingRegisterItems,
            'days_to_clear_purchase' => $daysToClearPurchase,
            'days_to_clear_register' => $daysToClearRegister,
        ];
    }
}
