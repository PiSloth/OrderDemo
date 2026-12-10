<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Design;
use App\Models\Product;
use App\Models\Quality;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\SupplierProductPriceHistory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class SupplierConfigController extends Controller
{
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));
        $supplierId = $request->query('supplier_id');

        $suppliers = Supplier::query()
            ->withCount('products')
            ->orderBy('name')
            ->get();

        $supplierProducts = SupplierProduct::query()
            ->with([
                'supplier:id,name',
                'quality:id,name',
                'design:id,name',
                'product:id,odoo_reference,product_name,image_path',
            ])
            ->when($supplierId, fn ($q) => $q->where('supplier_id', (int) $supplierId))
            ->when($search !== '', function ($q) use ($search) {
                $q->where(function ($sub) use ($search) {
                    $sub->where('detail', 'like', "%{$search}%")
                        ->orWhere('product_remark', 'like', "%{$search}%")
                        ->orWhere('color', 'like', "%{$search}%")
                        ->orWhereHas('supplier', fn ($s) => $s->where('name', 'like', "%{$search}%"))
                        ->orWhereHas('design', fn ($d) => $d->where('name', 'like', "%{$search}%"))
                        ->orWhereHas('quality', fn ($ql) => $ql->where('name', 'like', "%{$search}%"));
                });
            })
            ->latest('id')
            ->limit(250)
            ->get();

        return Inertia::render('Orders/SupplierConfig', [
            'suppliers' => $suppliers,
            'supplierProducts' => $supplierProducts,
            'qualities' => Quality::orderBy('name')->get(['id', 'name']),
            'designs' => Design::orderBy('name')->get(['id', 'name']),
            'products' => Product::orderBy('product_name')
                ->limit(300)
                ->get(['id', 'odoo_reference', 'product_name', 'image_path', 'category', 'gold_type']),
            'filters' => [
                'search' => $search,
                'supplier_id' => $supplierId ? (string) $supplierId : '',
            ],
        ]);
    }

    public function storeSupplier(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'address' => ['required', 'string', 'max:500'],
            'phone' => ['required', 'string', 'max:100'],
            'error_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $supplier = Supplier::create([
            'name' => $validated['name'],
            'address' => $validated['address'],
            'phone' => $validated['phone'],
            'error_rate' => $validated['error_rate'] ?? 0,
            'remark' => $validated['remark'] ?? '',
        ]);

        return response()->json([
            'message' => 'Supplier created successfully.',
            'supplier' => $supplier,
        ], 201);
    }

    public function updateSupplier(Request $request, Supplier $supplier): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'address' => ['required', 'string', 'max:500'],
            'phone' => ['required', 'string', 'max:100'],
            'error_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $supplier->update([
            'name' => $validated['name'],
            'address' => $validated['address'],
            'phone' => $validated['phone'],
            'error_rate' => $validated['error_rate'] ?? 0,
            'remark' => $validated['remark'] ?? '',
        ]);

        return response()->json([
            'message' => 'Supplier updated successfully.',
            'supplier' => $supplier->fresh(),
        ]);
    }

    public function storeProduct(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'supplier_id' => ['required', 'exists:suppliers,id'],
            'product_id' => ['nullable', 'exists:products,id'],
            'quality_id' => ['required', 'exists:qualities,id'],
            'design_id' => ['required', 'exists:designs,id'],
            'detail' => ['required', 'string', 'max:255'],
            'color' => ['nullable', 'string', 'max:100'],
            'weight' => ['required', 'numeric', 'min:0'],
            'weight_in_kpy' => ['nullable', 'string', 'max:100'],
            'youktwat' => ['nullable', 'numeric', 'min:0'],
            'youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'laukkha' => ['nullable', 'numeric', 'min:0'],
            'lead_time_days' => ['nullable', 'integer', 'min:1', 'max:365'],
            'product_remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $leadDays = !empty($validated['lead_time_days']) ? (int) $validated['lead_time_days'] : null;
        $estDate = $leadDays ? now()->addDays($leadDays)->toDateString() : now()->addDays(14)->toDateString();

        $sp = DB::transaction(function () use ($validated, $leadDays, $estDate) {
            $sp = SupplierProduct::create([
                'supplier_id' => $validated['supplier_id'],
                'product_id' => $validated['product_id'] ?? null,
                'quality_id' => $validated['quality_id'],
                'design_id' => $validated['design_id'],
                'detail' => $validated['detail'],
                'color' => $validated['color'] ?? '',
                'weight' => $validated['weight'],
                'weight_in_kpy' => $validated['weight_in_kpy'] ?? '',
                'youktwat' => $validated['youktwat'] ?? 0,
                'youktwat_in_kpy' => $validated['youktwat_in_kpy'] ?? '',
                'laukkha' => $validated['laukkha'] ?? 0,
                'lead_time_days' => $leadDays,
                'min_ar_date' => $estDate,
                'max_ar_date' => $estDate,
                'product_remark' => $validated['product_remark'] ?? '',
            ]);

            if (($validated['youktwat'] ?? 0) > 0 || ($validated['laukkha'] ?? 0) > 0) {
                SupplierProductPriceHistory::create([
                    'supplier_product_id' => $sp->id,
                    'youktwat' => $validated['youktwat'] ?? 0,
                    'youktwat_in_kpy' => $validated['youktwat_in_kpy'] ?? '',
                    'laukkha' => $validated['laukkha'] ?? 0,
                ]);
            }

            return $sp;
        });

        return response()->json([
            'message' => 'Supplier product created successfully.',
            'supplier_product' => $sp,
        ], 201);
    }

    public function updateProduct(Request $request, SupplierProduct $supplierProduct): JsonResponse
    {
        $validated = $request->validate([
            'supplier_id' => ['required', 'exists:suppliers,id'],
            'product_id' => ['nullable', 'exists:products,id'],
            'quality_id' => ['required', 'exists:qualities,id'],
            'design_id' => ['required', 'exists:designs,id'],
            'detail' => ['required', 'string', 'max:255'],
            'color' => ['nullable', 'string', 'max:100'],
            'weight' => ['required', 'numeric', 'min:0'],
            'weight_in_kpy' => ['nullable', 'string', 'max:100'],
            'youktwat' => ['nullable', 'numeric', 'min:0'],
            'youktwat_in_kpy' => ['nullable', 'string', 'max:100'],
            'laukkha' => ['nullable', 'numeric', 'min:0'],
            'lead_time_days' => ['nullable', 'integer', 'min:1', 'max:365'],
            'product_remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $priceChanged = (float) ($validated['youktwat'] ?? 0) !== (float) $supplierProduct->youktwat
            || (float) ($validated['laukkha'] ?? 0) !== (float) $supplierProduct->laukkha;

        DB::transaction(function () use ($supplierProduct, $validated, $priceChanged) {
            $supplierProduct->update([
                'supplier_id' => $validated['supplier_id'],
                'product_id' => $validated['product_id'] ?? null,
                'quality_id' => $validated['quality_id'],
                'design_id' => $validated['design_id'],
                'detail' => $validated['detail'],
                'color' => $validated['color'] ?? '',
                'weight' => $validated['weight'],
                'weight_in_kpy' => $validated['weight_in_kpy'] ?? '',
                'youktwat' => $validated['youktwat'] ?? 0,
                'youktwat_in_kpy' => $validated['youktwat_in_kpy'] ?? '',
                'laukkha' => $validated['laukkha'] ?? 0,
                'lead_time_days' => !empty($validated['lead_time_days']) ? (int) $validated['lead_time_days'] : null,
                'product_remark' => $validated['product_remark'] ?? '',
            ]);

            if ($priceChanged) {
                SupplierProductPriceHistory::create([
                    'supplier_product_id' => $supplierProduct->id,
                    'youktwat' => $validated['youktwat'] ?? 0,
                    'youktwat_in_kpy' => $validated['youktwat_in_kpy'] ?? '',
                    'laukkha' => $validated['laukkha'] ?? 0,
                ]);
            }
        });

        return response()->json([
            'message' => 'Supplier product updated successfully.',
            'supplier_product' => $supplierProduct->fresh(),
        ]);
    }
}
