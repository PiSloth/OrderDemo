<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Design;
use App\Models\Grade;
use App\Models\Images;
use App\Models\Order;
use App\Models\Priority;
use App\Models\Quality;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class AddOrderController extends Controller
{
    public function index(Request $request): Response
    {
        $user = $request->user();

        return Inertia::render('Orders/AddOrder', [
            'priorities' => Priority::orderBy('name')->get(['id', 'name', 'color']),
            'grades' => Grade::orderBy('name')->get(['id', 'name']),
            'categories' => Category::orderBy('name')->get(['id', 'name']),
            'qualities' => Quality::orderBy('name')->get(['id', 'name']),
            'designs' => Design::orderBy('name')->get(['id', 'name']),
            'userBranch' => $user?->branch ? [
                'id' => $user->branch->id,
                'name' => $user->branch->name,
            ] : null,
            'initialCategoryId' => $request->query('cate', ''),
        ]);
    }

    public function similar(Request $request): JsonResponse
    {
        $categoryId = $request->query('category_id');
        if (! $categoryId) {
            return response()->json(['orders' => []]);
        }

        $branchId = $request->user()?->branch_id;
        $qualityId = $request->query('quality_id');
        $designId = $request->query('design_id');
        $weight = $request->query('weight');

        $orders = Order::query()
            ->with(['design:id,name', 'status:id,name', 'quality:id,name'])
            ->latest()
            ->where('branch_id', $branchId)
            ->where('category_id', $categoryId)
            ->when($qualityId, fn ($q) => $q->where('quality_id', $qualityId))
            ->when($designId, fn ($q) => $q->where('design_id', $designId))
            ->when($weight !== null && $weight !== '', fn ($q) => $q->where('weight', 'like', "%{$weight}%"))
            ->limit(50)
            ->get()
            ->map(fn (Order $order) => [
                'id' => $order->id,
                'design_name' => $order->design?->name ?? '-',
                'quality_name' => $order->quality?->name ?? '-',
                'weight' => $order->weight,
                'qty' => $order->qty,
                'status_name' => $order->status?->name ?? '-',
                'created_at' => $order->created_at?->format('Y-m-d'),
            ]);

        return response()->json(['orders' => $orders]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'priority_id' => 'required|exists:priorities,id',
            'category_id' => 'required|exists:categories,id',
            'grade_id' => 'required|exists:grades,id',
            'quality_id' => 'required|exists:qualities,id',
            'design_id' => 'required|exists:designs,id',
            'counterstock' => 'required|numeric',
            'sell_rate' => 'required|numeric',
            'qty' => 'required|numeric|min:1',
            'weight' => 'required|numeric|min:0',
            'size' => 'required|string|max:255',
            'detail' => 'required|string|max:1000',
            'note' => 'required|string|max:2000',
            'productImg' => 'nullable|image|max:2048',
        ]);

        $user = $request->user();
        if (! $user?->branch_id) {
            return response()->json([
                'message' => 'Your account is not assigned to a branch.',
            ], 422);
        }

        $order = DB::transaction(function () use ($validated, $request, $user) {
            $orderData = collect($validated)->except('productImg')->all();

            $createdOrder = Order::create(array_merge($orderData, [
                'user_id' => $user->id,
                'branch_id' => $user->branch_id,
                'status_id' => 1,
            ]));

            if ($request->hasFile('productImg')) {
                $path = $request->file('productImg')->store('images', 'public');
                Images::create([
                    'orderimg' => $path,
                    'order_id' => $createdOrder->id,
                ]);
            }

            return $createdOrder;
        });

        return response()->json([
            'message' => 'Your New Order was successfully created',
            'order_id' => $order->id,
        ], 201);
    }
}
