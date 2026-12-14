<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\PhotoShooting;
use App\Models\PhotoShootingStatusHistory;
use App\Models\PsiOrder;
use App\Models\PsiOrderStatusHistory;
use App\Models\PsiStock;
use App\Models\StockTransaction;
use App\Services\Psi\ReorderPointCalculator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class OrderDetailController extends Controller
{
    public function index(Request $request): Response|RedirectResponse
    {
        $orderId = (int) $request->query('ord');
        $productId = (int) $request->query('prod');
        $branchId = (int) $request->query('brch');

        if (!$orderId) {
            return redirect()->route('mainboard');
        }

        $order = PsiOrder::with([
            'user.branch:id,name',
            'psiPrice.supplier:id,name',
            'psiStatus:id,name',
            'branchPsiProduct.branch:id,name',
            'branchPsiProduct.psiProduct.category:id,name',
            'branchPsiProduct.psiProduct.design:id,name',
            'branchPsiProduct.psiProduct.uom:id,name',
            'branchPsiProduct.psiProduct.shape:id,name',
            'branchPsiProduct.psiProduct.productPhoto',
        ])->findOrFail($orderId);

        $psiProduct = $order->branchPsiProduct?->psiProduct;
        $resolvedProductId = $productId ?: ($psiProduct?->id ?? 0);
        $resolvedBranchId = $branchId ?: ($order->branchPsiProduct?->branch_id ?? 0);

        return Inertia::render('Psi/OrderDetail', [
            'productId' => $resolvedProductId,
            'branchId' => $resolvedBranchId,
            'order' => [
                'id' => $order->id,
                'branch_name' => $order->branchPsiProduct?->branch?->name ?? $order->user?->branch?->name ?? '-',
                'supplier_name' => $order->psiPrice?->supplier?->name ?? '-',
                'status_name' => $order->psiStatus?->name ?? '-',
                'order_qty' => $order->order_qty,
                'arrival_qty' => $order->arrival_qty,
                'qc_passed_qty' => $order->qc_passed_qty,
                'error_qty' => $order->error_qty,
                'transfer_qty' => $order->transfer_qty,
                'photo' => $psiProduct?->productPhoto?->image,
                'category_name' => $psiProduct?->category?->name ?? '-',
                'design_name' => $psiProduct?->design?->name ?? '-',
                'length' => $psiProduct?->length,
                'uom_name' => $psiProduct?->uom?->name ?? '',
                'weight' => $psiProduct?->weight,
                'shape_name' => $psiProduct?->shape?->name ?? '-',
            ],
        ]);
    }

    public function updateArrival(Request $request, PsiOrder $order): JsonResponse
    {
        $skip = (bool) $request->boolean('skip');

        $validated = $request->validate([
            'arrival_qty' => ['required', 'numeric', 'min:0'],
            'skip' => ['boolean'],
            'skip_note' => $skip ? ['required', 'string'] : ['nullable', 'string'],
            'schedule_date' => !$skip ? ['required', 'date'] : ['nullable', 'date'],
        ]);

        DB::transaction(function () use ($order, $validated, $skip, $request) {
            $order->update([
                'arrival_qty' => $validated['arrival_qty'],
                'psi_status_id' => 4,
            ]);

            PsiOrderStatusHistory::create([
                'psi_order_id' => $order->id,
                'psi_status_id' => 4,
                'user_id' => $request->user()->id,
            ]);

            if ($skip) {
                PhotoShootingStatusHistory::create([
                    'psi_order_id' => $order->id,
                    'photo_shooting_status_id' => 1,
                    'remark' => $validated['skip_note'] ?? '',
                    'user_id' => $request->user()->id,
                ]);
            } else {
                PhotoShootingStatusHistory::create([
                    'psi_order_id' => $order->id,
                    'photo_shooting_status_id' => 2,
                    'user_id' => $request->user()->id,
                ]);

                PhotoShooting::create([
                    'psi_order_id' => $order->id,
                    'photo_shooting_status_id' => 2,
                    'schedule_date' => $validated['schedule_date'],
                ]);
            }
        });

        return response()->json(['message' => 'Arrival qty updated successfully.']);
    }

    public function updateQc(Request $request, PsiOrder $order): JsonResponse
    {
        $validated = $request->validate([
            'qc_passed_qty' => ['required', 'numeric', 'min:0'],
        ]);

        $order->update([
            'qc_passed_qty' => $validated['qc_passed_qty'],
            'psi_status_id' => 5,
        ]);

        return response()->json(['message' => 'QC Passed qty updated successfully.']);
    }

    public function updateError(Request $request, PsiOrder $order): JsonResponse
    {
        $validated = $request->validate([
            'error_qty' => ['required', 'numeric', 'min:0'],
        ]);

        $order->update([
            'error_qty' => $validated['error_qty'],
        ]);

        return response()->json(['message' => 'Error qty updated successfully.']);
    }

    public function updateTransfer(Request $request, PsiOrder $order, ReorderPointCalculator $calculator): JsonResponse
    {
        $validated = $request->validate([
            'transfer_qty' => ['required', 'numeric', 'min:0'],
        ]);

        $stock = PsiStock::where('branch_psi_product_id', $order->branch_psi_product_id)->firstOrFail();

        DB::transaction(function () use ($order, $stock, $validated, $request, $calculator) {
            $order->update([
                'transfer_qty' => $validated['transfer_qty'],
                'psi_status_id' => 8,
            ]);

            $stock->update([
                'inventory_balance' => $stock->inventory_balance + (float) $validated['transfer_qty'],
            ]);

            StockTransaction::create([
                'psi_stock_id' => $stock->id,
                'stock_transaction_type_id' => 4,
                'qty' => $validated['transfer_qty'],
                'remark' => 'Order arrival to Branch',
                'user_id' => $request->user()->id,
            ]);

            $calculator->recalculate((int) $order->branch_psi_product_id);
        });

        return response()->json(['message' => 'Transfer qty updated successfully.']);
    }
}
