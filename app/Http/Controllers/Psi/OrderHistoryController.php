<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\PsiOrder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class OrderHistoryController extends Controller
{
    public function index(Request $request): Response
    {
        $statusId = $request->query('stus');

        $orders = PsiOrder::with([
            'psiStatus:id,name',
            'branchPsiProduct.branch:id,name',
            'branchPsiProduct.psiProduct.productPhoto',
            'branchPsiProduct.psiProduct.shape:id,name',
        ])
            ->when($statusId !== null && $statusId !== '', fn ($q) => $q->where('psi_status_id', (int) $statusId))
            ->orderByDesc('id')
            ->get()
            ->map(fn (PsiOrder $o) => [
                'id' => $o->id,
                'arrival_qty' => $o->arrival_qty,
                'qc_passed_qty' => $o->qc_passed_qty,
                'psi_status_id' => $o->psi_status_id,
                'status_name' => $o->psiStatus?->name ?? '-',
                'branch_name' => $o->branchPsiProduct?->branch?->name ?? '-',
                'shape_name' => $o->branchPsiProduct?->psiProduct?->shape?->name ?? '-',
                'photo' => $o->branchPsiProduct?->psiProduct?->productPhoto?->image,
            ])
            ->values();

        return Inertia::render('Psi/Orders', [
            'statusId' => $statusId !== null && $statusId !== '' ? (int) $statusId : null,
            'orders' => $orders,
        ]);
    }

    public function updateStatus(Request $request, PsiOrder $order): JsonResponse
    {
        $validated = $request->validate([
            'action' => ['required', 'in:start_registration,end_registration,receive_by_branch'],
        ]);

        $action = $validated['action'];

        if (in_array($action, ['start_registration', 'end_registration'], true)) {
            if (!Gate::allows('isInventory')) {
                return response()->json(['message' => 'Unauthorized (Inventory role required).'], 403);
            }
            $order->update([
                'psi_status_id' => $action === 'start_registration' ? 6 : 7,
            ]);
        } else {
            if (!Gate::allows('isBranchSupervisor')) {
                return response()->json(['message' => 'Unauthorized (Branch Supervisor role required).'], 403);
            }
            $order->update([
                'psi_status_id' => 8,
            ]);
        }

        return response()->json(['message' => 'Order updated successfully.']);
    }
}
