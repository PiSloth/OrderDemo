<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\PhotoShooting;
use App\Models\PhotoShootingStatusHistory;
use App\Models\PsiOrder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class PhotoShootingController extends Controller
{
    public function index(): Response
    {
        $jobs = PhotoShooting::with([
            'photoShootingStatus:id,name',
            'psiOrder.branchPsiProduct.psiProduct.productPhoto',
            'psiOrder.branchPsiProduct.psiProduct.shape:id,name',
        ])
            ->orderByDesc('id')
            ->get()
            ->map(fn (PhotoShooting $job) => [
                'id' => $job->id,
                'psi_order_id' => $job->psi_order_id,
                'arrival_qty' => $job->psiOrder?->arrival_qty,
                'schedule_date' => $job->schedule_date,
                'status_id' => $job->photoShootingStatus?->id ?? $job->photo_shooting_status_id,
                'status_name' => $job->photoShootingStatus?->name ?? '-',
                'photo' => $job->psiOrder?->branchPsiProduct?->psiProduct?->productPhoto?->image,
                'shape_name' => $job->psiOrder?->branchPsiProduct?->psiProduct?->shape?->name ?? '-',
            ])
            ->values();

        return Inertia::render('Psi/PhotoShooting', [
            'jobs' => $jobs,
        ]);
    }

    public function updateStatus(Request $request, PhotoShooting $photoShooting): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'integer', 'in:3,4,5,6'],
        ]);

        $status = (int) $validated['status'];

        if (in_array($status, [3, 6], true) && !Gate::allows('isInventory')) {
            return response()->json(['message' => 'You have no permission (Inventory required).'], 403);
        }
        if (in_array($status, [4, 5], true) && !Gate::allows('isMarketing')) {
            return response()->json(['message' => 'You have no permission (Marketing required).'], 403);
        }

        DB::transaction(function () use ($photoShooting, $status, $request) {
            $photoShooting->update([
                'photo_shooting_status_id' => $status,
            ]);

            PhotoShootingStatusHistory::create([
                'psi_order_id' => $photoShooting->psi_order_id,
                'photo_shooting_status_id' => $status,
                'user_id' => $request->user()->id,
            ]);

            if ($status === 6) {
                PsiOrder::whereKey($photoShooting->psi_order_id)->update([
                    'psi_status_id' => 6,
                ]);
            }
        });

        return response()->json(['message' => 'Status updated successfully.']);
    }
}
