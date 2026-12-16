<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\ProductSupplierOrderHistory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;

class OrderProductController extends Controller
{
    public function index(Request $request): Response
    {
        $user = $request->user();
        if (!$user || !$user->can('product.view')) {
            abort(403, "Permission 'product.view' is required.");
        }

        $filters = [
            'search' => trim((string) $request->query('search', '')),
            'category' => trim((string) $request->query('category', '')),
            'gold_type' => trim((string) $request->query('gold_type', '')),
            'per_page' => max(10, min(100, (int) $request->query('per_page', 25))),
        ];

        $paginator = Product::query()
            ->withCount('supplierOrderHistories')
            ->when($filters['search'] !== '', function ($q) use ($filters) {
                $s = $filters['search'];
                $q->where(function ($sub) use ($s) {
                    $sub->where('product_name', 'like', "%{$s}%")
                        ->orWhere('odoo_reference', 'like', "%{$s}%")
                        ->orWhere('category', 'like', "%{$s}%")
                        ->orWhere('item_name', 'like', "%{$s}%")
                        ->orWhere('goldsmith', 'like', "%{$s}%")
                        ->orWhere('length', 'like', "%{$s}%");
                });
            })
            ->when($filters['category'] !== '', fn ($q) => $q->where('category', $filters['category']))
            ->when($filters['gold_type'] !== '', fn ($q) => $q->where('gold_type', $filters['gold_type']))
            ->orderBy('product_name')
            ->paginate($filters['per_page'])
            ->withQueryString();

        $categories = Product::query()
            ->whereNotNull('category')
            ->where('category', '!=', '')
            ->distinct()
            ->orderBy('category')
            ->pluck('category')
            ->values();

        $goldTypes = Product::query()
            ->whereNotNull('gold_type')
            ->where('gold_type', '!=', '')
            ->distinct()
            ->orderBy('gold_type')
            ->pluck('gold_type')
            ->values();

        return Inertia::render('Orders/ProductList', [
            'products' => $paginator->items(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            'filters' => $filters,
            'categories' => $categories,
            'goldTypes' => $goldTypes,
            'can' => [
                'create' => (bool) $user->can('product.create'),
                'edit' => (bool) $user->can('product.edit'),
                'delete' => (bool) $user->can('product.delete'),
            ],
        ]);
    }

    /**
     * Product-level supplier order & price history trace.
     */
    public function orderHistory(Request $request, Product $product): JsonResponse
    {
        $user = $request->user();
        if (!$user || !$user->can('product.view')) {
            abort(403, "Permission 'product.view' is required.");
        }

        $rows = ProductSupplierOrderHistory::query()
            ->where('product_id', $product->id)
            ->with([
                'supplier:id,name',
                'order:id,order_number,branch_id,status_id',
                'order.branch:id,name',
                'order.status:id,name',
                'approvedBy:id,name',
            ])
            ->orderByDesc('approved_at')
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->map(fn (ProductSupplierOrderHistory $h) => [
                'id' => $h->id,
                'supplier_id' => $h->supplier_id,
                'supplier_name' => $h->supplier?->name ?? 'Supplier',
                'order_id' => $h->order_id,
                'order_number' => $h->order?->order_number ?: "Order #{$h->order_id}",
                'order_status_name' => $h->order?->status?->name ?? '-',
                'branch_name' => $h->order?->branch?->name ?? '-',
                'qty' => (int) $h->qty,
                'youktwat' => (float) $h->youktwat,
                'youktwat_in_kpy' => $h->youktwat_in_kpy,
                'laukkha' => (float) $h->laukkha,
                'total_laukkha' => (float) $h->total_laukkha,
                'weight_min' => $h->weight_min !== null ? (float) $h->weight_min : null,
                'weight_max' => $h->weight_max !== null ? (float) $h->weight_max : null,
                'total_grams' => (float) $h->total_grams,
                'supplier_detail' => $h->supplier_detail,
                'remark' => $h->remark,
                'approved_by_name' => $h->approvedBy?->name ?? '-',
                'approved_at' => $h->approved_at?->format('Y-m-d H:i'),
            ])
            ->values();

        return response()->json([
            'product' => $product->only(['id', 'odoo_reference', 'product_name', 'item_name', 'gold_type', 'category', 'length', 'image_path']),
            'summary' => [
                'record_count' => $rows->count(),
                'total_qty' => (int) $rows->sum('qty'),
                'total_grams' => round((float) $rows->sum('total_grams'), 3),
                'total_laukkha' => round((float) $rows->sum('total_laukkha'), 2),
                'supplier_count' => $rows->pluck('supplier_id')->unique()->count(),
            ],
            'histories' => $rows,
        ]);
    }

    public function store(Request $request)
    {
        $user = $request->user();
        if (!$user || !$user->can('product.create')) {
            abort(403, "Permission 'product.create' is required.");
        }

        $data = $this->validated($request);
        $data['source_product_key'] = (string) Str::uuid();
        Product::create($data);

        return back()->with('success', 'Product created.');
    }

    public function update(Request $request, Product $product)
    {
        $user = $request->user();
        if (!$user || !$user->can('product.edit')) {
            abort(403, "Permission 'product.edit' is required.");
        }

        $product->update($this->validated($request));

        return back()->with('success', 'Product updated.');
    }

    public function destroy(Request $request, Product $product)
    {
        $user = $request->user();
        if (!$user || !$user->can('product.delete')) {
            abort(403, "Permission 'product.delete' is required.");
        }

        if ($product->orderLines()->exists() || $product->saleItems()->exists() || $product->movements()->exists()) {
            return back()->withErrors(['product' => 'This product is already in use and cannot be deleted.']);
        }

        $product->delete();

        return back()->with('success', 'Product deleted.');
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'product_name' => ['required', 'string', 'max:255'],
            'odoo_reference' => ['nullable', 'string', 'max:100'],
            'gold_type' => ['nullable', 'string', 'max:255'],
            'item_name' => ['nullable', 'string', 'max:255'],
            'category' => ['nullable', 'string', 'max:255'],
            'goldsmith' => ['nullable', 'string', 'max:255'],
            'length' => ['nullable', 'string', 'max:255'],
        ]);
    }
}
