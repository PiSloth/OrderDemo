<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\BranchPsiProduct;
use App\Models\FocusSale;
use App\Models\ProductPhoto;
use App\Models\PsiProduct;
use App\Models\PsiStock;
use App\Models\PsiSupplier;
use App\Services\Psi\ReorderPointCalculator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class FocusController extends Controller
{
    public function index(Request $request): Response|RedirectResponse
    {
        $branchId = (int) $request->query('brch');
        $productId = (int) $request->query('prod');

        if (!$productId || !$branchId) {
            return redirect()->route('mainboard');
        }

        $branchProduct = BranchPsiProduct::with('branch:id,name')
            ->where('branch_id', $branchId)
            ->where('psi_product_id', $productId)
            ->first();

        if (!$branchProduct) {
            return redirect()->route('mainboard');
        }

        $branchProductId = $branchProduct->id;
        $stockId = PsiStock::where('branch_psi_product_id', $branchProductId)->value('id');

        $querySale = BranchPsiProduct::select(
            DB::raw("DATE_FORMAT(real_sales.sale_date, '%b') as monthByReal"),
            DB::raw('YEAR(real_sales.sale_date) as yearByReal'),
            DB::raw('ROUND(AVG(real_sales.qty)) AS avgRealSale')
        )
            ->leftJoin('focus_sales', 'focus_sales.branch_psi_product_id', '=', 'branch_psi_products.id')
            ->leftJoin('real_sales', 'real_sales.branch_psi_product_id', '=', 'branch_psi_products.id')
            ->where('real_sales.branch_psi_product_id', $branchProductId)
            ->groupBy(DB::raw("DATE_FORMAT(real_sales.sale_date, '%b')"), DB::raw('YEAR(real_sales.sale_date)'))
            ->get();

        $queryFocus = BranchPsiProduct::select(
            DB::raw("DATE_FORMAT(focus_sales.created_at, '%b') as monthByFocus"),
            DB::raw('YEAR(focus_sales.created_at) as yearByFocus'),
            DB::raw('ROUND(AVG(focus_sales.qty)) AS avgFocus')
        )
            ->leftJoin('focus_sales', 'focus_sales.branch_psi_product_id', '=', 'branch_psi_products.id')
            ->leftJoin('real_sales', 'real_sales.branch_psi_product_id', '=', 'branch_psi_products.id')
            ->where('focus_sales.branch_psi_product_id', $branchProductId)
            ->groupBy(
                DB::raw("DATE_FORMAT(focus_sales.created_at, '%b')"),
                DB::raw('YEAR(focus_sales.created_at)'),
                DB::raw("DATE_FORMAT(real_sales.sale_date, '%b')"),
                DB::raw('YEAR(real_sales.sale_date)')
            )
            ->get();

        $saleData = [];
        foreach ($querySale as $sale) {
            if (!$sale->monthByReal) continue;
            $key = $sale->monthByReal . ' ' . $sale->yearByReal;
            $saleData[$key] = [
                'month' => $sale->monthByReal,
                'year' => (int) $sale->yearByReal,
                'avgRealSale' => (float) $sale->avgRealSale,
            ];
        }

        $focusData = [];
        foreach ($queryFocus as $focus) {
            if (!$focus->monthByFocus) continue;
            $key = $focus->monthByFocus . ' ' . $focus->yearByFocus;
            $focusData[$key] = [
                'month' => $focus->monthByFocus,
                'year' => (int) $focus->yearByFocus,
                'avgFocus' => (float) $focus->avgFocus,
            ];
        }

        $mergeData = [];
        foreach ($focusData as $key => $focus) {
            $mergeData[$key] = [
                'month' => $focus['month'],
                'year' => $focus['year'],
                'avgFocus' => $focus['avgFocus'],
                'avgRealSale' => $saleData[$key]['avgRealSale'] ?? 0,
            ];
        }
        foreach ($saleData as $key => $sale) {
            if (!isset($mergeData[$key])) {
                $mergeData[$key] = [
                    'month' => $sale['month'],
                    'year' => $sale['year'],
                    'avgFocus' => 0,
                    'avgRealSale' => $sale['avgRealSale'],
                ];
            }
        }

        $monthOrder = [
            'Jan' => 1, 'Feb' => 2, 'Mar' => 3, 'Apr' => 4, 'May' => 5, 'Jun' => 6,
            'Jul' => 7, 'Aug' => 8, 'Sep' => 9, 'Oct' => 10, 'Nov' => 11, 'Dec' => 12,
        ];
        usort($mergeData, function ($a, $b) use ($monthOrder) {
            if ($a['year'] === $b['year']) {
                return ($monthOrder[$a['month']] ?? 0) <=> ($monthOrder[$b['month']] ?? 0);
            }
            return $a['year'] <=> $b['year'];
        });

        $leadDayRow = PsiSupplier::select(DB::raw('AVG(psi_prices.lead_day) AS leadDay'))
            ->leftJoin('psi_prices', 'psi_prices.id', 'psi_suppliers.psi_price_id')
            ->where('psi_suppliers.psi_product_id', $productId)
            ->first();

        $focusHistories = FocusSale::with('user:id,name')
            ->where('branch_psi_product_id', $branchProductId)
            ->orderByDesc('id')
            ->get()
            ->map(fn (FocusSale $f) => [
                'id' => $f->id,
                'created_at' => $f->created_at?->format('d M, Y') ?? '-',
                'qty' => (float) $f->qty,
                'user_name' => $f->user?->name ?? 'System',
            ])
            ->values();

        $productDetail = PsiProduct::with(['category:id,name', 'design:id,name', 'uom:id,name', 'manufactureTechnique:id,name', 'shape:id,name'])
            ->findOrFail($productId);
        $photo = ProductPhoto::where('psi_product_id', $productId)->value('image');

        $compareFocus = DB::table('psi_products as p')
            ->leftJoin('branch_psi_products as bp', 'p.id', '=', 'bp.psi_product_id')
            ->leftJoin(
                DB::raw('(SELECT branch_psi_product_id, MAX(id) as latest_focus_id FROM focus_sales GROUP BY branch_psi_product_id) as latest_focus'),
                'bp.id',
                '=',
                'latest_focus.branch_psi_product_id'
            )
            ->leftJoin('focus_sales as fs_latest', 'latest_focus.latest_focus_id', '=', 'fs_latest.id')
            ->select('p.id AS pId', 'p.weight', 'fs_latest.qty as latest_focus_qty')
            ->where('bp.branch_id', $branchId)
            ->where('p.uom_id', $productDetail->uom_id)
            ->where('p.shape_id', $productDetail->shape_id)
            ->where('p.category_id', $productDetail->category_id)
            ->where('p.quality_id', $productDetail->quality_id)
            ->where('p.design_id', $productDetail->design_id)
            ->where('p.manufacture_technique_id', $productDetail->manufacture_technique_id)
            ->groupBy('fs_latest.qty', 'p.id', 'p.weight')
            ->get();

        return Inertia::render('Psi/Focus', [
            'branchId' => $branchId,
            'productId' => $productId,
            'branchName' => $branchProduct->branch?->name ?? '-',
            'branchProductId' => $branchProductId,
            'stockId' => $stockId,
            'photo' => $photo,
            'product' => [
                'id' => $productDetail->id,
                'category_name' => $productDetail->category?->name ?? '-',
                'design_name' => $productDetail->design?->name ?? '-',
                'length' => $productDetail->length,
                'uom_name' => $productDetail->uom?->name ?? '',
                'weight' => $productDetail->weight,
                'technique_name' => $productDetail->manufactureTechnique?->name ?? '-',
                'shape_name' => $productDetail->shape?->name ?? '-',
            ],
            'leadDay' => $leadDayRow && $leadDayRow->leadDay > 0 ? (int) ceil((float) $leadDayRow->leadDay) : null,
            'pastResult' => array_values($mergeData),
            'focusHistories' => $focusHistories,
            'compareFocus' => $compareFocus,
        ]);
    }

    public function storeFocus(Request $request, ReorderPointCalculator $calculator): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['required', 'integer'],
            'product_id' => ['required', 'integer'],
            'focus_quantity' => ['required', 'numeric', 'gt:0'],
        ], [
            'focus_quantity.gt' => 'Focus quantity must be greater than 0.',
        ]);

        $supplierCount = PsiSupplier::where('psi_product_id', $validated['product_id'])->count();
        if ($supplierCount < 1) {
            return response()->json(['message' => 'Supplier price is not found!'], 422);
        }

        $branchProduct = BranchPsiProduct::where('branch_id', $validated['branch_id'])
            ->where('psi_product_id', $validated['product_id'])
            ->first();

        if (!$branchProduct) {
            return response()->json(['message' => 'Branch product not found.'], 404);
        }

        FocusSale::create([
            'branch_psi_product_id' => $branchProduct->id,
            'qty' => $validated['focus_quantity'],
            'user_id' => $request->user()->id,
        ]);

        $calc = $calculator->recalculate($branchProduct->id);

        return response()->json([
            'message' => 'Focus added successfully.',
            'calc_error' => !($calc['ok'] ?? false) ? ($calc['error'] ?? null) : null,
        ]);
    }
}
