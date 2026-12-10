<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Inertia\Inertia;

class OrderProductController extends Controller
{
    public function index(Request $request)
    {
        $search = trim((string) $request->query('search', ''));
        $products = Product::query()
            ->when($search !== '', fn ($q) => $q->where(fn ($sub) => $sub
                ->where('product_name', 'like', "%{$search}%")
                ->orWhere('odoo_reference', 'like', "%{$search}%")
                ->orWhere('category', 'like', "%{$search}%")))
            ->orderBy('product_name')->paginate(25)->withQueryString();

        return Inertia::render('Orders/ProductList', ['products' => $products, 'filters' => ['search' => $search]]);
    }

    public function store(Request $request)
    {
        $data = $this->validated($request);
        $data['source_product_key'] = (string) Str::uuid();
        Product::create($data);
        return back()->with('success', 'Product created.');
    }

    public function update(Request $request, Product $product)
    {
        $product->update($this->validated($request));
        return back()->with('success', 'Product updated.');
    }

    public function destroy(Product $product)
    {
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
