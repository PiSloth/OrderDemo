<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Product;
use App\Models\ProductMovement;
use App\Services\Order\ProductMovementService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class ProductMovementController extends Controller
{
    public function __construct(
        protected ProductMovementService $movementService,
    ) {}

    public function index(Request $request): Response
    {
        $filters = $request->only(['product_id', 'movement_type', 'department_id', 'branch_id']);

        $movements = ProductMovement::query()
            ->with([
                'product:id,odoo_reference,product_name,image_path',
                'order:id,order_number,status_id',
                'branch:id,name',
                'department:id,name',
                'user:id,name',
            ])
            ->when(!empty($filters['product_id']), fn ($q) => $q->where('product_id', (int) $filters['product_id']))
            ->when(!empty($filters['movement_type']), fn ($q) => $q->where('movement_type', $filters['movement_type']))
            ->when(!empty($filters['department_id']), fn ($q) => $q->where('department_id', (int) $filters['department_id']))
            ->when(!empty($filters['branch_id']), fn ($q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->orderByDesc('occurred_at')
            ->limit(200)
            ->get();

        return Inertia::render('Orders/ProductMovements', [
            'movements' => $movements,
            'summary' => $this->movementService->getProductOrderVsArrivalSummary($filters)->values(),
            'filters' => $filters,
            'products' => Product::orderBy('product_name')->limit(300)->get(['id', 'odoo_reference', 'product_name', 'image_path']),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
        ]);
    }

    public function storeDirectArrival(Request $request)
    {
        $validated = $request->validate([
            'product_id' => ['required', 'exists:products,id'],
            'qty' => ['required', 'integer', 'min:1'],
            'branch_id' => ['nullable', 'exists:branches,id'],
            'department_id' => ['nullable', 'exists:departments,id'],
            'weight_min' => ['nullable', 'numeric', 'min:0'],
            'weight_max' => ['nullable', 'numeric', 'min:0'],
            'actual_weight_g' => ['nullable', 'numeric', 'min:0'],
            'occurred_at' => ['nullable', 'date'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $movement = $this->movementService->recordDirectArrival($validated, $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'message' => 'Direct arrival recorded successfully.',
                'movement' => $movement->load('product:id,odoo_reference,product_name'),
            ], 201);
        }

        return redirect()->back()->with('message', 'Direct arrival recorded successfully.');
    }
}
