<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchPsiProduct;
use App\Models\PhotoShooting;
use App\Models\PsiOrder;
use App\Models\PsiProduct;
use App\Models\PsiStock;
use App\Services\PsiProductService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\SimpleExcel\SimpleExcelWriter;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class MainBoardController extends Controller
{
    public function __construct(
        protected PsiProductService $psiProductService
    ) {}

    public function index(Request $request): Response
    {
        $user = $request->user();
        $branches = Branch::orderBy('name')->get(['id', 'name']);

        $now = Carbon::now();
        $defaultMonths = 6;
        $defaultRangeTo = $now->format('Y-m-d');
        $defaultRangeFrom = $now->copy()->subDays(6)->format('Y-m-d');
        $defaultCompareMode = 'last_month';
        $defaultFocusFrom = $now->copy()->startOfMonth()->format('Y-m-d');
        $defaultFocusTo = $now->format('Y-m-d');
        $defaultStockoutMonth = $now->format('Y-m');

        $products = $this->psiProductService->getProductsForMainBoard('');
        $monthlyReport = $this->psiProductService->getMonthlyProductSalesReport(null, $defaultMonths);
        $rangeCompare = $this->psiProductService->getProductSalesDateRangeCompare(
            $defaultRangeFrom,
            $defaultRangeTo,
            null,
            null,
            null,
            $defaultCompareMode
        );
        $focusChart = $this->psiProductService->getDailyFocusActualSeries(
            $defaultFocusFrom,
            $defaultFocusTo,
            null,
            'qty'
        );
        $stockoutReport = $this->psiProductService->getMonthlyStockoutReport(
            $defaultStockoutMonth,
            null
        );

        $jobs4Dm = PhotoShooting::where('photo_shooting_status_id', '<', 6)->count();
        $jobs4Br = PsiOrder::where('psi_status_id', '=', 8)->count();

        return Inertia::render('Psi/MainBoard', [
            'branches' => $branches,
            'products' => $products,
            'monthlyReport' => $monthlyReport,
            'rangeCompare' => $rangeCompare,
            'focusChart' => $focusChart,
            'stockoutReport' => $stockoutReport,
            'jobs4Dm' => $jobs4Dm,
            'jobs4Br' => $jobs4Br,
            'permissions' => [
                'isMarketing' => $user ? $user->can('isMarketing') : false,
                'isBranchSupervisor' => $user ? $user->can('isBranchSupervisor') : false,
                'isInventory' => $user ? $user->can('isInventory') : false,
                'isAGM' => $user ? $user->can('isAGM') : false,
            ],
            'defaults' => [
                'monthly_months' => $defaultMonths,
                'sale_range_from' => $defaultRangeFrom,
                'sale_range_to' => $defaultRangeTo,
                'sale_compare_mode' => $defaultCompareMode,
                'focus_chart_from' => $defaultFocusFrom,
                'focus_chart_to' => $defaultFocusTo,
                'stockout_month' => $defaultStockoutMonth,
            ],
        ]);
    }

    public function monthlyReport(Request $request): JsonResponse
    {
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : null;
        $months = max(1, min(24, (int) $request->query('months', 6)));

        $report = $this->psiProductService->getMonthlyProductSalesReport($branchId, $months);

        return response()->json($report);
    }

    public function rangeCompare(Request $request): JsonResponse
    {
        $from = (string) $request->query('from', '');
        $to = (string) $request->query('to', '');

        if ($from === '' || $to === '') {
            return response()->json(['rangeCompare' => null]);
        }

        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : null;
        $mode = (string) $request->query('compare_mode', 'last_month');
        $compareFrom = (string) $request->query('compare_from', '');
        $compareTo = (string) $request->query('compare_to', '');
        $useCustom = $mode === 'custom' && $compareFrom !== '' && $compareTo !== '';

        $rangeCompare = $this->psiProductService->getProductSalesDateRangeCompare(
            $from,
            $to,
            $branchId,
            $useCustom ? $compareFrom : null,
            $useCustom ? $compareTo : null,
            $mode
        );

        return response()->json(['rangeCompare' => $rangeCompare]);
    }

    public function focusChart(Request $request): JsonResponse
    {
        $from = (string) $request->query('from', '');
        $to = (string) $request->query('to', '');

        if ($from === '' || $to === '') {
            return response()->json(['labels' => [], 'actual' => [], 'focus' => []]);
        }

        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : null;
        $metric = (string) $request->query('metric', 'qty');

        $series = $this->psiProductService->getDailyFocusActualSeries($from, $to, $branchId, $metric);

        return response()->json($series);
    }

    public function stockoutReport(Request $request): JsonResponse
    {
        $month = (string) ($request->query('month') ?: Carbon::now()->format('Y-m'));
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : null;

        $report = $this->psiProductService->getMonthlyStockoutReport($month, $branchId);

        return response()->json($report);
    }

    public function exportStockoutReport(Request $request): BinaryFileResponse
    {
        $month = (string) ($request->query('month') ?: Carbon::now()->format('Y-m'));
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : null;

        $report = $this->psiProductService->getMonthlyStockoutReport($month, $branchId);

        $safeMonth = preg_replace('/[^0-9\-]/', '', $month) ?: Carbon::now()->format('Y-m');
        $filename = 'stockout-monthly-' . $safeMonth . ($branchId ? ('-branch-' . $branchId) : '-all') . '.xlsx';

        $tmpDir = storage_path('app/tmp');
        File::ensureDirectoryExists($tmpDir);
        $tmpPath = $tmpDir . DIRECTORY_SEPARATOR . uniqid('stockout_', true) . '.xlsx';

        $writer = SimpleExcelWriter::create($tmpPath);
        $writer->addHeader([
            'Product',
            'Remark',
            'Opening',
            'Refill',
            'Sales',
            'Closing',
            '0-stock days',
            '0-stock intervals',
            'Focus/day (qty)',
            'Loss qty',
            'Loss grams',
            'Loss index',
        ]);

        foreach (($report['rows'] ?? []) as $r) {
            $intervals = $r['zero_intervals'] ?? [];
            $intervalText = is_array($intervals) ? implode(' | ', $intervals) : (string) $intervals;

            $writer->addRow([
                (string) ($r['product'] ?? ''),
                (string) ($r['remark'] ?? ''),
                (float) ($r['opening'] ?? 0),
                (float) ($r['refill'] ?? 0),
                (float) ($r['sale'] ?? 0),
                (float) ($r['closing'] ?? 0),
                (int) ($r['zero_days'] ?? 0),
                $intervalText,
                (float) ($r['focus_qty_per_day'] ?? 0),
                (float) ($r['loss_qty'] ?? 0),
                (float) ($r['loss_grams'] ?? 0),
                (float) ($r['loss_index'] ?? 0),
            ]);
        }

        $writer->close();

        return response()->download($tmpPath, $filename)->deleteFileAfterSend(true);
    }

    public function productSummary(int $psiProduct): JsonResponse
    {
        $structuredData = $this->psiProductService->getStructuredDataForPsiProducts();
        $summary = $structuredData->get($psiProduct, [
            'weight' => 0,
            'image' => null,
            'detail' => '-',
            'remark' => '-',
            'branches' => [],
        ]);

        return response()->json([
            'summary' => $summary,
        ]);
    }

    public function updateProductRemark(Request $request, int $psiProduct): JsonResponse
    {
        if (!$request->user() || !$request->user()->can('isAGM')) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        $validated = $request->validate([
            'remark' => ['required', 'string', 'max:1000'],
        ]);

        $product = PsiProduct::find($psiProduct);
        if (!$product) {
            return response()->json(['message' => 'Product not found.'], 404);
        }

        $product->update([
            'remark' => $validated['remark'],
        ]);

        return response()->json([
            'message' => 'Product remark updated.',
            'remark' => $product->remark,
        ]);
    }

    public function branchProductOrders(Request $request): JsonResponse
    {
        $productId = (int) $request->query('product_id');
        $branchId = (int) $request->query('branch_id');

        $branchPsiProductId = BranchPsiProduct::where('branch_id', $branchId)
            ->where('psi_product_id', $productId)
            ->value('id');

        if (!$branchPsiProductId) {
            return response()->json([
                'message' => 'This product is not registered for the selected branch yet.',
            ], 404);
        }

        $orderCount = PsiOrder::where('psi_orders.psi_status_id', '<', 10)
            ->where('psi_orders.branch_psi_product_id', '=', $branchPsiProductId)
            ->count();

        $orders = PsiOrder::with(['psiPrice.supplier:id,name', 'psiStatus:id,name'])
            ->where('branch_psi_product_id', $branchPsiProductId)
            ->orderByDesc('id')
            ->get()
            ->map(fn (PsiOrder $order) => [
                'id' => $order->id,
                'supplier_name' => $order->psiPrice?->supplier?->name ?? '-',
                'order_qty' => $order->order_qty,
                'created_at' => $order->created_at?->format('Y-m-d H:i') ?? (string) $order->created_at,
                'status_name' => $order->psiStatus?->name ?? '-',
            ])
            ->values();

        return response()->json([
            'branch_psi_product_id' => (int) $branchPsiProductId,
            'order_count' => $orderCount,
            'orders' => $orders,
        ]);
    }

    public function storeBranchProduct(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'exists:psi_products,id'],
            'branch_id' => ['required', 'integer', 'exists:branches,id'],
            'remark' => ['required', 'string', 'max:1000'],
        ]);

        $exists = BranchPsiProduct::where('psi_product_id', $validated['product_id'])
            ->where('branch_id', $validated['branch_id'])
            ->exists();

        if ($exists) {
            return response()->json([
                'message' => 'This product is already registered for the selected branch.',
            ], 422);
        }

        DB::transaction(function () use ($validated, $request) {
            $productCreate = BranchPsiProduct::create([
                'remark' => $validated['remark'],
                'psi_product_id' => $validated['product_id'],
                'branch_id' => $validated['branch_id'],
                'user_id' => $request->user()->id,
            ]);

            PsiStock::create([
                'branch_psi_product_id' => $productCreate->id,
                'inventory_balance' => 0,
            ]);
        });

        return response()->json([
            'message' => 'Product successfully added to branch PSI.',
        ]);
    }
}
