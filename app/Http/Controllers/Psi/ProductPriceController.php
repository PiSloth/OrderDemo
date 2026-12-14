<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\BranchLeadDay;
use App\Models\BranchPsiProduct;
use App\Models\FocusSale;
use App\Models\OverDueDateOrder;
use App\Models\ProductPhoto;
use App\Models\PsiOrder;
use App\Models\PsiPrice;
use App\Models\PsiProduct;
use App\Models\PsiStock;
use App\Models\PsiSupplier;
use App\Models\ReorderPoint;
use App\Models\StockTransaction;
use App\Models\Supplier;
use App\Services\Psi\ReorderPointCalculator;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class ProductPriceController extends Controller
{
    public function index(Request $request): Response|RedirectResponse
    {
        $productId = (int) $request->query('prod');
        $branchId = (int) $request->query('bch');

        if (!$productId) {
            return redirect()->route('mainboard');
        }

        $branchProduct = BranchPsiProduct::with('branch:id,name')
            ->where('branch_id', $branchId)
            ->where('psi_product_id', $productId)
            ->first();

        if (!$branchProduct) {
            $fallback = BranchPsiProduct::where('psi_product_id', $productId)->first();
            if ($fallback) {
                return redirect()->route('price', ['prod' => $productId, 'bch' => $fallback->branch_id]);
            }
            return redirect()->route('mainboard');
        }

        $stockInfo = PsiStock::with('reorderPoint.psiStockStatus')
            ->where('branch_psi_product_id', $branchProduct->id)
            ->firstOrFail();

        $photo = ProductPhoto::where('psi_product_id', $productId)->value('image');
        $initialLeadDay = BranchLeadDay::where('branch_psi_product_id', $branchProduct->id)->value('quantity');

        $lastFocusRow = FocusSale::where('branch_psi_product_id', $branchProduct->id)
            ->orderByDesc('id')
            ->first();
        $lastFocus = $lastFocusRow ? (float) $lastFocusRow->qty : 1.0;

        $deliverDay = $initialLeadDay !== null ? (float) $initialLeadDay : 0.0;
        $orderDayObj = PsiSupplier::select(DB::raw('AVG(psi_prices.lead_day) AS leadDay'))
            ->leftJoin('psi_prices', 'psi_prices.id', 'psi_suppliers.psi_price_id')
            ->where('psi_suppliers.psi_product_id', $productId)
            ->first();
        $orderDay = (float) ($orderDayObj->leadDay ?? 0);
        $productLeadDay = (int) ceil($deliverDay + $orderDay);

        $productDetail = PsiProduct::with(['category:id,name', 'design:id,name', 'uom:id,name', 'manufactureTechnique:id,name', 'shape:id,name'])
            ->findOrFail($productId);

        $reorderPointData = null;
        if ($stockInfo->reorderPoint) {
            $rp = $stockInfo->reorderPoint;
            $status = $rp->psiStockStatus;
            $dueDate = $rp->reorder_due_date;
            $diffDays = $dueDate ? Carbon::now()->diffInDays($dueDate) : 0;
            $rawDateDiff = $dueDate ? Carbon::now()->diffInHours($dueDate) / 24 : 0;
            $dateDiff = ceil($rawDateDiff);
            $remainBalance = $lastFocus > 0 ? fmod((float) $stockInfo->inventory_balance, $lastFocus) : 0;
            $lossSale = ($status && $status->id > 3) ? ($dateDiff * $lastFocus - $remainBalance) : 0;
            $index = $lossSale * 0.4 + ((float) $productDetail->weight) * $lossSale * 0.6;

            $reorderPointData = [
                'id' => $rp->id,
                'safty_day' => (float) $rp->safty_day,
                'display_qty' => (float) ($rp->display_qty ?? 0),
                'reorder_due_date' => $dueDate,
                'diff_days' => $diffDays,
                'min_order_point' => ((float) $rp->safty_day + $productLeadDay) * $lastFocus + (float) ($rp->display_qty ?? 0),
                'status_id' => $status?->id,
                'status_name' => $status?->name ?? '-',
                'status_color' => $status?->color ?? '#e2e8f0',
                'loss_sale' => $lossSale,
                'index' => round($index, 2),
            ];
        }

        $psiOrders = PsiOrder::with(['psiPrice.supplier:id,name', 'psiStatus:id,name'])
            ->where('psi_status_id', '<', 10)
            ->where('branch_psi_product_id', $branchProduct->id)
            ->orderByDesc('id')
            ->get()
            ->map(fn (PsiOrder $o) => [
                'id' => $o->id,
                'supplier_name' => $o->psiPrice?->supplier?->name ?? '-',
                'order_qty' => $o->order_qty,
                'created_at' => $o->created_at?->format('Y-m-d H:i') ?? (string) $o->created_at,
                'status_name' => $o->psiStatus?->name ?? '-',
            ])
            ->values();

        $productSuppliers = PsiSupplier::with(['supplier:id,name', 'psiPrice'])
            ->where('psi_product_id', $productId)
            ->get()
            ->map(fn (PsiSupplier $ps) => [
                'id' => $ps->id,
                'supplier_id' => $ps->supplier_id,
                'supplier_name' => $ps->supplier?->name ?? '-',
                'psi_price_id' => $ps->psiPrice?->id,
                'youktwat' => $ps->psiPrice?->youktwat,
                'youktwat_in_kpy' => $ps->psiPrice?->youktwat_in_kpy,
                'laukkha' => $ps->psiPrice?->laukkha,
                'lead_day' => $ps->psiPrice?->lead_day,
                'product_remark' => $ps->psiPrice?->product_remark,
                'remark' => $ps->psiPrice?->remark,
            ])
            ->values();

        $branchStock = PsiStock::select('psi_stocks.inventory_balance', 'branches.id AS branch_id', 'branches.name', 'psi_stocks.id AS stock_id')
            ->leftJoin('branch_psi_products', 'branch_psi_products.id', 'psi_stocks.branch_psi_product_id')
            ->leftJoin('branches', 'branches.id', 'branch_psi_products.branch_id')
            ->where('branch_psi_products.psi_product_id', $productId)
            ->orderBy('branches.name')
            ->get();

        $suppliers = Supplier::orderBy('name')->get(['id', 'name']);

        return Inertia::render('Psi/ProductPrice', [
            'productId' => $productId,
            'branchId' => $branchId,
            'branchProductId' => $branchProduct->id,
            'branchName' => $branchProduct->branch?->name ?? '-',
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
            'stockInfo' => [
                'id' => $stockInfo->id,
                'inventory_balance' => (float) $stockInfo->inventory_balance,
                'reorderPoint' => $reorderPointData,
            ],
            'initialLeadDay' => $initialLeadDay,
            'lastFocus' => $lastFocus,
            'productLeadDay' => $productLeadDay,
            'psiOrders' => $psiOrders,
            'productSuppliers' => $productSuppliers,
            'branchStock' => $branchStock,
            'suppliers' => $suppliers,
            'canIsAGM' => $request->user() ? $request->user()->can('isAGM') : false,
        ]);
    }

    public function saveLeadDay(Request $request, ReorderPointCalculator $calculator): JsonResponse
    {
        if (!$request->user() || !$request->user()->can('isAGM')) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        $validated = $request->validate([
            'product_id' => ['required', 'integer'],
            'branch_id' => ['required', 'integer'],
            'branch_lead_day' => ['required', 'numeric', 'min:0'],
        ]);

        $branchProduct = BranchPsiProduct::where('branch_id', $validated['branch_id'])
            ->where('psi_product_id', $validated['product_id'])
            ->first();

        if (!$branchProduct) {
            return response()->json(['message' => 'Branch product not found.'], 404);
        }

        BranchLeadDay::updateOrCreate(
            ['branch_psi_product_id' => $branchProduct->id],
            ['quantity' => $validated['branch_lead_day']]
        );

        $calc = $calculator->recalculate($branchProduct->id);

        return response()->json([
            'message' => 'Branch lead day updated.',
            'calc' => $calc,
        ]);
    }

    public function saveSupplierPrice(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'exists:psi_products,id'],
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'youktwat' => ['required', 'numeric', 'min:0'],
            'youktwat_in_kpy' => ['required', 'string', 'max:255'],
            'laukkha' => ['required', 'numeric', 'min:0'],
            'lead_day' => ['required', 'numeric', 'min:0'],
            'product_remark' => ['required', 'string'],
            'remark' => ['nullable', 'string'],
        ]);

        DB::transaction(function () use ($validated, $request) {
            $psiPrice = PsiPrice::create([
                'user_id' => $request->user()->id,
                'psi_product_id' => $validated['product_id'],
                'supplier_id' => $validated['supplier_id'],
                'youktwat' => $validated['youktwat'],
                'youktwat_in_kpy' => $validated['youktwat_in_kpy'],
                'laukkha' => $validated['laukkha'],
                'lead_day' => $validated['lead_day'],
                'product_remark' => $validated['product_remark'],
                'remark' => $validated['remark'] ?? null,
            ]);

            PsiSupplier::updateOrCreate(
                [
                    'psi_product_id' => $validated['product_id'],
                    'supplier_id' => $validated['supplier_id'],
                ],
                [
                    'psi_price_id' => $psiPrice->id,
                ]
            );
        });

        return response()->json(['message' => 'Supplier price saved successfully.']);
    }

    public function saveReorderPoint(Request $request, ReorderPointCalculator $calculator): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer'],
            'branch_id' => ['required', 'integer'],
            'safty_day' => ['nullable', 'numeric', 'min:0'],
            'display_qty' => ['nullable', 'numeric', 'min:0'],
            'check_supplier' => ['nullable', 'boolean'],
        ]);

        if (($validated['safty_day'] ?? null) === null && ($validated['display_qty'] ?? null) === null) {
            return response()->json(['message' => 'Please fill Safety Day or Display Qty.'], 422);
        }

        if (!empty($validated['check_supplier'])) {
            $supplierCount = PsiSupplier::where('psi_product_id', $validated['product_id'])->count();
            if ($supplierCount < 1) {
                return response()->json(['message' => 'Supplier price is not found! Add a supplier first.'], 422);
            }
        }

        $branchProductId = BranchPsiProduct::where('branch_id', $validated['branch_id'])
            ->where('psi_product_id', $validated['product_id'])
            ->value('id');

        if (!$branchProductId) {
            return response()->json(['message' => 'Branch product is not found!'], 404);
        }

        $safetyOverride = isset($validated['safty_day']) ? (float) $validated['safty_day'] : null;
        $displayOverride = isset($validated['display_qty']) ? (float) $validated['display_qty'] : null;

        $result = $calculator->recalculate((int) $branchProductId, $safetyOverride, $displayOverride);

        if (!($result['ok'] ?? false)) {
            return response()->json(['message' => $result['error'] ?? 'Reorder point calculation failed!'], 422);
        }

        return response()->json([
            'message' => 'Reorder point updated successfully.',
            'warning' => ($result['used_default_focus'] ?? false) ? 'Focus qty was defaulted to 0.' : null,
        ]);
    }

    public function adjustStock(Request $request, ReorderPointCalculator $calculator): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer'],
            'branch_id' => ['required', 'integer'],
            'type' => ['required', 'in:in,out'],
            'adjust_qty' => ['required', 'numeric', 'min:1'],
            'adjust_remark' => ['required', 'string'],
        ]);

        $branchProduct = BranchPsiProduct::where('branch_id', $validated['branch_id'])
            ->where('psi_product_id', $validated['product_id'])
            ->first();

        if (!$branchProduct) {
            return response()->json(['message' => 'Branch product not found.'], 404);
        }

        $invBalance = PsiStock::where('branch_psi_product_id', $branchProduct->id)->firstOrFail();
        $qty = (float) $validated['adjust_qty'];

        if ($validated['type'] === 'out' && $invBalance->inventory_balance < $qty) {
            return response()->json(['message' => 'Not enough stock balance.'], 422);
        }

        DB::transaction(function () use ($invBalance, $validated, $qty, $request, $calculator, $branchProduct) {
            $newBalance = $validated['type'] === 'in'
                ? $invBalance->inventory_balance + $qty
                : $invBalance->inventory_balance - $qty;

            $invBalance->update(['inventory_balance' => $newBalance]);

            StockTransaction::create([
                'psi_stock_id' => $invBalance->id,
                'stock_transaction_type_id' => $validated['type'] === 'in' ? 1 : 2,
                'qty' => $qty,
                'remark' => $validated['adjust_remark'],
                'user_id' => $request->user()->id,
            ]);

            $calculator->recalculate($branchProduct->id);
        });

        return response()->json([
            'message' => $validated['type'] === 'in' ? 'Stock adjusted in successfully.' : 'Stock adjusted out successfully.',
        ]);
    }

    public function createOrder(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer'],
            'branch_id' => ['required', 'integer'],
            'psi_price_id' => ['required', 'integer', 'exists:psi_prices,id'],
            'order_qty' => ['required', 'numeric', 'min:1'],
        ]);

        $branchProduct = BranchPsiProduct::where('branch_id', $validated['branch_id'])
            ->where('psi_product_id', $validated['product_id'])
            ->first();

        if (!$branchProduct) {
            return response()->json(['message' => 'Branch product not found.'], 404);
        }

        $stock = PsiStock::where('branch_psi_product_id', $branchProduct->id)->first();
        $dueDate = $stock ? ReorderPoint::where('psi_stock_id', $stock->id)->value('reorder_due_date') : null;

        if (!$dueDate) {
            return response()->json(['message' => 'Please create reorder point first.'], 422);
        }

        $lastFocus = FocusSale::where('branch_psi_product_id', $branchProduct->id)
            ->orderByDesc('id')
            ->first();

        if (!$lastFocus || $lastFocus->qty <= 0) {
            return response()->json(['message' => 'Focus Quantity does not exist or is invalid.'], 422);
        }

        $remainBalance = fmod((float) $stock->inventory_balance, (float) $lastFocus->qty);
        $dateDiff = Carbon::now()->diffInHours($dueDate) / 24;
        $saleLoss = round($dateDiff * (float) $lastFocus->qty) - $remainBalance;
        $isOverdue = $dueDate < Carbon::now();

        DB::transaction(function () use ($validated, $branchProduct, $lastFocus, $dueDate, $saleLoss, $isOverdue, $request) {
            PsiOrder::create([
                'branch_psi_product_id' => $branchProduct->id,
                'user_id' => $request->user()->id,
                'psi_price_id' => $validated['psi_price_id'],
                'order_qty' => $validated['order_qty'],
                'psi_status_id' => 3,
            ]);

            if ($isOverdue) {
                OverDueDateOrder::create([
                    'branch_psi_product_id' => $validated['product_id'],
                    'focus_sale_id' => $lastFocus->id,
                    'due_date' => $dueDate,
                    'ordered_date' => Carbon::now(),
                    'sale_loss' => $saleLoss,
                ]);
            }
        });

        return response()->json([
            'message' => 'Order created successfully.',
            'info' => $isOverdue ? 'Ordering over due date!' : null,
        ]);
    }
}
