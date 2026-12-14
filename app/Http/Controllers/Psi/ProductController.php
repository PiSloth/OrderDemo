<?php

namespace App\Http\Controllers\Psi;

use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Design;
use App\Models\ManufactureTechnique;
use App\Models\ProductPhoto;
use App\Models\PsiProduct;
use App\Models\Quality;
use App\Models\Shape;
use App\Models\Uom;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class ProductController extends Controller
{
    protected function formOptions(): array
    {
        return [
            'uoms' => Uom::orderBy('name')->get(['id', 'name']),
            'categories' => Category::orderBy('name')->get(['id', 'name']),
            'qualities' => Quality::orderBy('name')->get(['id', 'name']),
            'designs' => Design::orderBy('name')->get(['id', 'name']),
            'shapes' => Shape::orderBy('name')->get(['id', 'name']),
            'techniques' => ManufactureTechnique::orderBy('name')->get(['id', 'name']),
        ];
    }

    public function create(): Response
    {
        return Inertia::render('Psi/CreateProduct', $this->formOptions());
    }

    public function storeShape(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
        ]);

        $shape = Shape::firstOrCreate(['name' => trim($validated['name'])]);

        return response()->json([
            'message' => 'Shape created successfully.',
            'shape' => $shape->only(['id', 'name']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'category_id' => ['required', 'exists:categories,id'],
            'design_id' => ['required', 'exists:designs,id'],
            'weight' => ['required', 'numeric'],
            'length' => ['nullable', 'numeric'],
            'uom_id' => ['required', 'exists:uoms,id'],
            'shape_id' => ['required', 'exists:shapes,id'],
            'quality_id' => ['required', 'exists:qualities,id'],
            'manufacture_technique_id' => ['required', 'exists:manufacture_techniques,id'],
            'remark' => ['nullable', 'string', 'max:255'],
            'product_img' => ['required', 'image', 'max:4096'],
        ]);

        $product = DB::transaction(function () use ($validated, $request) {
            $data = collect($validated)->except('product_img')->all();
            $data['user_id'] = $request->user()->id;

            $product = PsiProduct::create($data);

            $path = $request->file('product_img')->store('images', 'public');
            ProductPhoto::create([
                'image' => $path,
                'psi_product_id' => $product->id,
            ]);

            return $product;
        });

        return response()->json([
            'message' => 'Product created successfully.',
            'product_id' => $product->id,
        ]);
    }

    public function edit(Request $request): Response|RedirectResponse
    {
        $id = (int) $request->query('selected');
        if (!$id) {
            return redirect()->route('mainboard');
        }

        $product = PsiProduct::with('productPhoto')->findOrFail($id);

        return Inertia::render('Psi/EditProduct', array_merge($this->formOptions(), [
            'product' => [
                'id' => $product->id,
                'category_id' => $product->category_id,
                'quality_id' => $product->quality_id,
                'design_id' => $product->design_id,
                'weight' => $product->weight,
                'shape_id' => $product->shape_id,
                'uom_id' => $product->uom_id,
                'manufacture_technique_id' => $product->manufacture_technique_id,
                'length' => $product->length,
                'remark' => $product->remark,
                'is_suspended' => (bool) ($product->is_suspended === true || $product->is_suspended === 1 || $product->is_suspended === 'true'),
                'photo' => $product->productPhoto?->image,
            ],
        ]));
    }

    public function update(Request $request, PsiProduct $product): JsonResponse
    {
        $validated = $request->validate([
            'category_id' => ['required', 'exists:categories,id'],
            'quality_id' => ['required', 'exists:qualities,id'],
            'design_id' => ['required', 'exists:designs,id'],
            'weight' => ['required', 'numeric'],
            'shape_id' => ['required', 'exists:shapes,id'],
            'uom_id' => ['required', 'exists:uoms,id'],
            'manufacture_technique_id' => ['required', 'exists:manufacture_techniques,id'],
            'length' => ['nullable', 'numeric'],
            'remark' => ['nullable', 'string', 'max:255'],
            'is_suspended' => ['boolean'],
            'photo' => ['nullable', 'image', 'max:2048'],
        ]);

        DB::transaction(function () use ($product, $validated, $request) {
            $isSuspended = $request->boolean('is_suspended');

            $product->update([
                'category_id' => $validated['category_id'],
                'quality_id' => $validated['quality_id'],
                'design_id' => $validated['design_id'],
                'weight' => $validated['weight'],
                'shape_id' => $validated['shape_id'],
                'uom_id' => $validated['uom_id'],
                'manufacture_technique_id' => $validated['manufacture_technique_id'],
                'length' => $validated['length'] ?? null,
                'remark' => $validated['remark'] ?? null,
                'is_suspended' => $isSuspended ? 'true' : 'false',
            ]);

            if ($isSuspended) {
                $product->branchProducts()->update(['is_suspended' => 'true']);
            }

            if ($request->hasFile('photo')) {
                $path = $request->file('photo')->store('images', 'public');
                $product->productPhoto()->updateOrCreate(
                    ['psi_product_id' => $product->id],
                    ['image' => $path]
                );
            }
        });

        return response()->json([
            'message' => 'Product updated successfully.',
        ]);
    }
}
