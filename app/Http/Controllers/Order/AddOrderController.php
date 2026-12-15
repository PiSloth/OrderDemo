<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Department;
use App\Models\Design;
use App\Models\Grade;
use App\Models\Images;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\Priority;
use App\Models\Product;
use App\Models\Quality;
use App\Models\TodoCreationRule;
use App\Services\Todo\TodoRuleEngineService;
use App\Services\Todo\TodoScopeResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class AddOrderController extends Controller
{
    public function __construct(
        protected TodoRuleEngineService $ruleEngine,
        protected TodoScopeResolver $scopeResolver,
    ) {}

    public function index(Request $request): Response
    {
        $user = $request->user();
        $departmentId = $user?->department_id;

        $effectiveTodoRules = TodoCreationRule::query()
            ->where('is_active', true)
            ->where('model_type', Order::class)
            ->where('trigger_type', TodoCreationRule::TRIGGER_CREATED)
            ->where(function ($q) use ($departmentId) {
                $q->whereNull('department_id');
                if ($departmentId) {
                    $q->orWhere('department_id', $departmentId);
                }
            })
            ->with(['department:id,name', 'targetStatus:id,name', 'dueTime.priority:id,level'])
            ->get()
            ->filter(fn (TodoCreationRule $rule) => $rule->matchesTrigger(TodoCreationRule::TRIGGER_CREATED, ['status_id' => 1]))
            ->map(function (TodoCreationRule $rule) {
                $assignees = $this->scopeResolver
                    ->resolveUsers($rule->assignee_scope_type, $rule->assignee_scope_ids)
                    ->load('officePosition:id,name');

                $approvers = $rule->approver_scope_type && !empty($rule->approver_scope_ids)
                    ? $this->scopeResolver->resolveUsers($rule->approver_scope_type, $rule->approver_scope_ids)
                    : collect();

                return [
                    'id' => $rule->id,
                    'name' => $rule->name,
                    'department_name' => $rule->department?->name ?? 'All Departments',
                    'completion_logic' => $rule->completion_logic,
                    'target_status_name' => $rule->targetStatus?->name,
                    'allow_skip_approval' => (bool) $rule->allow_skip_approval,
                    'editable_fields' => $rule->editable_fields ?? [],
                    'sla_hours' => $rule->dueTime?->duration,
                    'assignees' => $assignees->map(fn ($u) => [
                        'id' => $u->id,
                        'name' => $u->name,
                        'position' => $u->officePosition?->name,
                    ])->values()->all(),
                    'approvers' => $approvers->map(fn ($u) => [
                        'id' => $u->id,
                        'name' => $u->name,
                    ])->values()->all(),
                ];
            })
            ->values()
            ->all();

        return Inertia::render('Orders/AddOrder', [
            'priorities' => Priority::orderBy('name')->get(['id', 'name', 'color']),
            'grades' => Grade::orderBy('name')->get(['id', 'name']),
            'categories' => Category::orderBy('name')->get(['id', 'name']),
            'qualities' => Quality::orderBy('name')->get(['id', 'name']),
            'designs' => Design::orderBy('name')->get(['id', 'name']),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'products' => Product::orderBy('product_name')
                ->limit(250)
                ->get(['id', 'odoo_reference', 'product_name', 'item_name', 'length', 'image_path', 'details', 'category', 'gold_type']),
            'productFilterOptions' => $this->resolveProductFilterOptions(),
            'userBranch' => $user?->branch ? [
                'id' => $user->branch->id,
                'name' => $user->branch->name,
                'prefix' => $user->branch->resolvePrefix(),
            ] : null,
            'orderByName' => $user?->name ?? 'Current User',
            'orderDate' => now()->format('Y-m-d'),
            'orderNumberPreview' => $user?->branch_id
                ? Order::generateOrderNumber((int) $user->branch_id)
                : null,
            'userDepartmentId' => $user?->department_id,
            'effectiveTodoRules' => $effectiveTodoRules,
            'initialCategoryId' => $request->query('cate', ''),
        ]);
    }

    public function searchProducts(Request $request): JsonResponse
    {
        $q = trim((string) $request->query('q', ''));
        $goldType = trim((string) $request->query('gold_type', ''));
        $itemName = trim((string) $request->query('item_name', ''));
        $length = trim((string) $request->query('length', ''));
        $includeFilters = $request->boolean('include_filters', false);

        $products = Product::query()
            ->when($q !== '', function ($query) use ($q) {
                $query->where(function ($sub) use ($q) {
                    $sub->where('odoo_reference', 'like', "%{$q}%")
                        ->orWhere('product_name', 'like', "%{$q}%")
                        ->orWhere('item_name', 'like', "%{$q}%")
                        ->orWhere('length', 'like', "%{$q}%")
                        ->orWhere('gold_type', 'like', "%{$q}%");
                });
            })
            ->when($goldType !== '', fn ($query) => $query->where('gold_type', $goldType))
            ->when($itemName !== '', fn ($query) => $query->where('item_name', $itemName))
            ->when($length !== '', fn ($query) => $query->where('length', $length))
            ->orderBy('product_name')
            ->limit(60)
            ->get(['id', 'odoo_reference', 'product_name', 'item_name', 'length', 'image_path', 'details', 'category', 'gold_type']);

        $payload = ['products' => $products];

        if ($includeFilters) {
            $payload['filters'] = $this->resolveProductFilterOptions($goldType, $itemName, $length);
        }

        return response()->json($payload);
    }

    private function resolveProductFilterOptions(
        string $goldType = '',
        string $itemName = '',
        string $length = ''
    ): array {
        $distinctValues = function (string $column, array $constraints, string $selectedValue): array {
            $values = Product::query()
                ->whereNotNull($column)
                ->where($column, '!=', '')
                ->when(isset($constraints['gold_type']) && $constraints['gold_type'] !== '', fn ($q) => $q->where('gold_type', $constraints['gold_type']))
                ->when(isset($constraints['item_name']) && $constraints['item_name'] !== '', fn ($q) => $q->where('item_name', $constraints['item_name']))
                ->when(isset($constraints['length']) && $constraints['length'] !== '', fn ($q) => $q->where('length', $constraints['length']))
                ->distinct()
                ->orderBy($column)
                ->pluck($column)
                ->map(fn ($v) => (string) $v)
                ->values()
                ->all();

            if ($selectedValue !== '' && ! in_array($selectedValue, $values, true)) {
                $values[] = $selectedValue;
                sort($values, SORT_NATURAL | SORT_FLAG_CASE);
            }

            return $values;
        };

        return [
            'gold_types' => $distinctValues('gold_type', ['item_name' => $itemName, 'length' => $length], $goldType),
            'item_names' => $distinctValues('item_name', ['gold_type' => $goldType, 'length' => $length], $itemName),
            'lengths' => $distinctValues('length', ['gold_type' => $goldType, 'item_name' => $itemName], $length),
        ];
    }

    public function addProductDetail(Request $request, Product $product): JsonResponse
    {
        $validated = $request->validate([
            'detail' => ['required', 'string', 'max:255'],
        ]);

        $product->appendDetailOption($validated['detail']);

        return response()->json([
            'details' => $product->fresh()->details ?? [],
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
        $user = $request->user();
        if (! $user?->branch_id) {
            return response()->json([
                'message' => 'Your account is not assigned to a branch.',
            ], 422);
        }

        // Multi-line product order submission (new upgraded flow)
        if ($request->has('lines') && is_array($request->input('lines'))) {
            $validated = $request->validate([
                'priority_id' => ['required', 'exists:priorities,id'],
                'grade_id' => ['nullable', 'exists:grades,id'],
                'department_id' => ['nullable', 'exists:departments,id'],
                'note' => ['nullable', 'string', 'max:2000'],
                'productImg' => ['nullable', 'image', 'max:2048'],
                'productImgs' => ['nullable', 'array'],
                'productImgs.*' => ['image', 'max:2048'],
                'lines' => ['required', 'array', 'min:1'],
                'lines.*.product_id' => ['required', 'exists:products,id'],
                'lines.*.product_detail' => ['nullable', 'string', 'max:255'],
                'lines.*.counter_stock' => ['required', 'integer', 'min:0'],
                'lines.*.sell_rate' => ['nullable', 'numeric', 'min:0'],
                'lines.*.weight_min' => ['required', 'numeric', 'min:0'],
                'lines.*.weight_max' => ['required', 'numeric', 'gte:lines.*.weight_min'],
                'lines.*.size_min' => ['nullable', 'string', 'max:50'],
                'lines.*.size_max' => ['nullable', 'string', 'max:50'],
                'lines.*.requested_qty' => ['required', 'integer', 'min:1'],
                'lines.*.note' => ['nullable', 'string', 'max:1000'],
            ]);

            $order = DB::transaction(function () use ($validated, $request, $user) {
                $totalQty = collect($validated['lines'])->sum(fn ($l) => (int) $l['requested_qty']);
                $totalCounterStock = collect($validated['lines'])->sum(fn ($l) => (int) $l['counter_stock']);
                $totalSellRate = (int) round(collect($validated['lines'])->sum(fn ($l) => (float) ($l['sell_rate'] ?? 0)));

                $createdOrder = Order::create([
                    'user_id' => $user->id,
                    'branch_id' => $user->branch_id,
                    'department_id' => $validated['department_id'] ?? $user->department_id,
                    'priority_id' => $validated['priority_id'],
                    'grade_id' => $validated['grade_id'] ?? null,
                    'status_id' => 1,
                    'qty' => $totalQty,
                    'counterstock' => $totalCounterStock,
                    'sell_rate' => $totalSellRate,
                    'note' => $validated['note'] ?? '',
                ]);

                $productMap = Product::whereIn('id', collect($validated['lines'])->pluck('product_id')->unique())
                    ->get()
                    ->keyBy('id');

                foreach ($validated['lines'] as $lineData) {
                    /** @var Product|null $product */
                    $product = $productMap->get((int) $lineData['product_id']);
                    $detail = isset($lineData['product_detail']) ? trim((string) $lineData['product_detail']) : null;

                    if ($product && $detail !== null && $detail !== '') {
                        $product->appendDetailOption($detail);
                    }

                    $reqQty = (int) $lineData['requested_qty'];

                    $line = OrderLine::create([
                        'order_id' => $createdOrder->id,
                        'product_id' => $product?->id,
                        'odoo_reference_snapshot' => $product?->odoo_reference,
                        'product_name_snapshot' => $product?->product_name,
                        'product_detail' => $detail !== '' ? $detail : null,
                        'counter_stock' => (int) $lineData['counter_stock'],
                        'sell_rate' => (float) ($lineData['sell_rate'] ?? 0),
                        'weight_min' => $lineData['weight_min'],
                        'weight_max' => $lineData['weight_max'],
                        'size_min' => $lineData['size_min'] ?? null,
                        'size_max' => $lineData['size_max'] ?? null,
                        'requested_qty' => $reqQty,
                        'qty' => $reqQty,
                        'note' => $lineData['note'] ?? null,
                    ]);

                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'requested',
                        'old_qty' => null,
                        'new_qty' => $reqQty,
                        'diff_qty' => $reqQty,
                        'changed_by_user_id' => $user->id,
                        'remark' => 'Initial order request',
                    ]);
                }

                OrderHistory::create([
                    'order_id' => $createdOrder->id,
                    'user_id' => $user->id,
                    'status_id' => 1,
                    'content' => 'Created multi-line product order (' . count($validated['lines']) . ' line(s)).',
                ]);

                if ($request->hasFile('productImg')) {
                    $path = $request->file('productImg')->store('images', 'public');
                    Images::create([
                        'orderimg' => $path,
                        'order_id' => $createdOrder->id,
                    ]);
                }

                if ($request->hasFile('productImgs')) {
                    foreach ($request->file('productImgs') as $imgFile) {
                        if ($imgFile && $imgFile->isValid()) {
                            $path = $imgFile->store('images', 'public');
                            Images::create([
                                'orderimg' => $path,
                                'order_id' => $createdOrder->id,
                            ]);
                        }
                    }
                }

                return $createdOrder;
            });

            $spawnedTodos = $this->ruleEngine->triggerForModel(
                $order,
                TodoCreationRule::TRIGGER_CREATED,
                ['status_id' => 1],
                $user
            );

            return response()->json([
                'message' => 'Your New Order was successfully created',
                'order_id' => $order->id,
                'detail_url' => "/order/orders/{$order->id}",
                'spawned_todo_count' => $spawnedTodos->count(),
            ], 201);
        }

        // Legacy single-item fallback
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

        $order = DB::transaction(function () use ($validated, $request, $user) {
            $orderData = collect($validated)->except('productImg')->all();

            $createdOrder = Order::create(array_merge($orderData, [
                'user_id' => $user->id,
                'branch_id' => $user->branch_id,
                'department_id' => $user->department_id,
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

        $this->ruleEngine->triggerForModel(
            $order,
            TodoCreationRule::TRIGGER_CREATED,
            ['status_id' => 1],
            $user
        );

        return response()->json([
            'message' => 'Your New Order was successfully created',
            'order_id' => $order->id,
            'detail_url' => "/order/orders/{$order->id}",
        ], 201);
    }
}
