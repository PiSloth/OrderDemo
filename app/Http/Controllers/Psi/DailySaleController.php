<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchPsiProduct;
use App\Models\FocusSale;
use App\Models\PsiStock;
use App\Models\RealSale;
use App\Models\ReorderPoint;
use App\Models\StockTransaction;
use App\Services\Psi\ReorderPointCalculator;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class DailySaleController extends Controller
{
    public function index(Request $request): Response
    {
        $user = $request->user();
        $canSelectBranch = $user && (
            $user->can('isSuperAdmin') ||
            (method_exists($user, 'isSuperUser') && $user->isSuperUser())
        );

        $saleDate = $request->query('date') ?: Carbon::now()->toDateString();
        try {
            $saleDate = Carbon::parse($saleDate)->toDateString();
        } catch (\Throwable) {
            $saleDate = Carbon::now()->toDateString();
        }

        $requestedBranchId = $request->query('branch_id');
        $effectiveBranchId = ($canSelectBranch && $requestedBranchId)
            ? (int) $requestedBranchId
            : (int) ($user?->branch_id ?? 0);

        $search = trim((string) $request->query('search', ''));

        $products = BranchPsiProduct::select(
            'branch_psi_products.id',
            'shapes.name AS detail',
            'psi_stocks.id AS stock_id',
            DB::raw('MAX(product_photos.image) AS image'),
            'psi_products.weight AS weight',
            'psi_products.length AS length',
            'designs.name AS design',
            'uoms.name AS uom',
            'psi_stocks.inventory_balance AS balance',
            DB::raw('MAX(real_sales.qty) AS sale_qty')
        )
            ->leftJoin('product_photos', 'product_photos.psi_product_id', 'branch_psi_products.psi_product_id')
            ->leftJoin('psi_products', 'psi_products.id', 'branch_psi_products.psi_product_id')
            ->leftJoin('designs', 'designs.id', 'psi_products.design_id')
            ->leftJoin('uoms', 'uoms.id', 'psi_products.uom_id')
            ->leftJoin('shapes', 'shapes.id', 'psi_products.shape_id')
            ->leftJoin('psi_stocks', 'branch_psi_products.id', 'psi_stocks.branch_psi_product_id')
            ->leftJoin('real_sales', function ($join) use ($saleDate) {
                $join->on('branch_psi_products.id', '=', 'real_sales.branch_psi_product_id')
                    ->whereRaw('DATE(real_sales.sale_date) = ?', [$saleDate]);
            })
            ->when($effectiveBranchId > 0, fn ($q) => $q->where('branch_psi_products.branch_id', $effectiveBranchId))
            ->whereNotNull('psi_stocks.inventory_balance')
            ->where('psi_stocks.inventory_balance', '>', 0)
            ->where('branch_psi_products.is_suspended', '=', 'false')
            ->when($search !== '', function ($q) use ($search) {
                $q->where(function ($sub) use ($search) {
                    $sub->where('shapes.name', 'like', "%{$search}%")
                        ->orWhere('designs.name', 'like', "%{$search}%")
                        ->orWhere('psi_products.weight', 'like', "%{$search}%");
                });
            })
            ->groupBy(
                'branch_psi_products.id',
                'shapes.name',
                'psi_stocks.id',
                'psi_products.weight',
                'psi_products.length',
                'designs.name',
                'uoms.name',
                'psi_stocks.inventory_balance'
            )
            ->get();

        $branches = Branch::orderBy('name')->get(['id', 'name']);

        return Inertia::render('Psi/DailySale', [
            'products' => $products,
            'branches' => $branches,
            'canSelectBranch' => $canSelectBranch,
            'filters' => [
                'date' => $saleDate,
                'branch_id' => $effectiveBranchId ? (string) $effectiveBranchId : '',
                'search' => $search,
            ],
        ]);
    }

    public function history(int $stockId): JsonResponse
    {
        $stock = PsiStock::findOrFail($stockId);

        $histories = RealSale::query()
            ->with('user:id,name')
            ->where('branch_psi_product_id', $stock->branch_psi_product_id)
            ->orderBy('sale_date', 'desc')
            ->limit(100)
            ->get()
            ->map(fn (RealSale $r) => [
                'id' => $r->id,
                'sale_date' => $r->sale_date,
                'qty' => (int) $r->qty,
                'user_name' => $r->user?->name ?? 'System',
            ])
            ->values();

        return response()->json([
            'histories' => $histories,
        ]);
    }

    public function store(Request $request, ReorderPointCalculator $calculator): JsonResponse
    {
        $validated = $request->validate([
            'stock_id' => ['required', 'integer', 'exists:psi_stocks,id'],
            'sale_qty' => ['required', 'numeric', 'min:0'],
            'sale_date' => ['required', 'date'],
        ]);

        $stockId = (int) $validated['stock_id'];
        $saleQty = (int) $validated['sale_qty'];
        $saleDate = Carbon::parse($validated['sale_date'])->toDateString();
        $userId = (int) $request->user()->id;

        $psiStock = PsiStock::findOrFail($stockId);
        $branchPsiProductId = (int) $psiStock->branch_psi_product_id;

        $warning = null;
        $lastFocus = FocusSale::where('branch_psi_product_id', $branchPsiProductId)
            ->orderByDesc('id')
            ->first();

        if (!$lastFocus) {
            $warning = 'Focus qty was not set; defaulted to 0.';
        } elseif ($lastFocus->qty < 0) {
            return response()->json([
                'message' => 'Focus qty is invalid.',
            ], 422);
        }

        $reorderData = ReorderPoint::where('psi_stock_id', $stockId)->first();
        if (!$reorderData) {
            return response()->json([
                'message' => 'Reorder point data not found. Make sure inventory data is added to the PSI order page first.',
            ], 422);
        }

        $existingSale = RealSale::whereDate('sale_date', $saleDate)
            ->where('branch_psi_product_id', $branchPsiProductId)
            ->first();

        if ($existingSale) {
            if ($existingSale->qty + $psiStock->inventory_balance < $saleQty) {
                return response()->json([
                    'message' => 'Sale quantity is greater than available stock.',
                ], 422);
            }
        } else {
            if ($psiStock->inventory_balance < $saleQty) {
                return response()->json([
                    'message' => 'Not enough stock quantity available.',
                ], 422);
            }
        }

        DB::transaction(function () use ($psiStock, $branchPsiProductId, $existingSale, $saleQty, $saleDate, $userId, $stockId) {
            if ($existingSale !== null) {
                StockTransaction::create([
                    'psi_stock_id' => $stockId,
                    'stock_transaction_type_id' => 6, // wrong input return
                    'qty' => $existingSale->qty,
                    'remark' => 'Branch sale transactions.',
                    'user_id' => $userId,
                ]);

                $restoredBalance = $psiStock->inventory_balance + $existingSale->qty;
                $psiStock->update(['inventory_balance' => $restoredBalance]);

                $existingSale->update([
                    'qty' => $saleQty,
                    'user_id' => $userId,
                ]);

                $psiStock->update(['inventory_balance' => $restoredBalance - $saleQty]);
            } else {
                RealSale::create([
                    'branch_psi_product_id' => $branchPsiProductId,
                    'qty' => $saleQty,
                    'sale_date' => $saleDate,
                    'user_id' => $userId,
                ]);

                $psiStock->update([
                    'inventory_balance' => $psiStock->inventory_balance - $saleQty,
                ]);

                StockTransaction::create([
                    'psi_stock_id' => $stockId,
                    'stock_transaction_type_id' => 3, // sale
                    'qty' => $saleQty,
                    'remark' => 'Branch sale transactions.',
                    'user_id' => $userId,
                ]);
            }
        });

        $calcResult = $calculator->recalculate($branchPsiProductId);
        $calcError = !($calcResult['ok'] ?? false) ? ($calcResult['error'] ?? 'Reorder point calculation failed.') : null;

        return response()->json([
            'message' => 'Sale quantity updated.',
            'warning' => $warning,
            'calc_error' => $calcError,
            'inventory_balance' => (int) $psiStock->fresh()->inventory_balance,
        ]);
    }
}
