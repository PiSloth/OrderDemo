<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\ApprovedOrder;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\Product;
use App\Models\SupplierProduct;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class OrderApprovalController extends Controller
{
    public function __construct(
        protected TodoModuleContextService $todoModuleContext,
        protected TodoRuleEngineService $ruleEngine,
    ) {}

    /**
     * Requested Orders grouped by Product (Status 3 -> Status 4 Approval Queue).
     */
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));

        $requestedLines = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 3)->where('is_scheduled', false))
            ->whereNotNull('product_id')
            ->with([
                'order:id,order_number,branch_id,status_id',
                'product:id,odoo_reference,product_name,image_path,category,gold_type',
                'requestedOrders',
            ])
            ->get();

        $grouped = [];
        foreach ($requestedLines as $line) {
            $product = $line->product;
            if (!$product) {
                continue;
            }

            if ($search !== '') {
                $hay = strtolower(($product->odoo_reference ?? '') . ' ' . ($product->product_name ?? '') . ' ' . ($line->product_detail ?? ''));
                if (!str_contains($hay, strtolower($search))) {
                    continue;
                }
            }

            $pid = (int) $product->id;
            if (!isset($grouped[$pid])) {
                $grouped[$pid] = [
                    'product_id' => $pid,
                    'odoo_reference' => $product->odoo_reference,
                    'product_name' => $product->product_name,
                    'image_path' => $product->image_path,
                    'category' => $product->category,
                    'gold_type' => $product->gold_type,
                    'line_count' => 0,
                    'order_ids' => [],
                    'total_qty' => 0,
                    'total_grams' => 0.0,
                    'quote_count' => 0,
                ];
            }

            $qty = $line->effectiveQty();
            $grams = $line->estimatedGrams();

            $grouped[$pid]['line_count']++;
            $grouped[$pid]['order_ids'][$line->order_id] = true;
            $grouped[$pid]['total_qty'] += $qty;
            $grouped[$pid]['total_grams'] = round($grouped[$pid]['total_grams'] + $grams, 3);
            $grouped[$pid]['quote_count'] += $line->requestedOrders->count();
        }

        $productQueue = collect($grouped)
            ->map(fn ($g) => [
                'product_id' => $g['product_id'],
                'odoo_reference' => $g['odoo_reference'],
                'product_name' => $g['product_name'],
                'image_path' => $g['image_path'],
                'category' => $g['category'],
                'gold_type' => $g['gold_type'],
                'line_count' => $g['line_count'],
                'order_count' => count($g['order_ids']),
                'total_qty' => $g['total_qty'],
                'total_grams' => $g['total_grams'],
                'quote_count' => $g['quote_count'],
            ])
            ->sortByDesc('total_grams')
            ->values();

        return Inertia::render('Orders/ApprovalList', [
            'productQueue' => $productQueue,
            'filters' => [
                'search' => $search,
            ],
        ]);
    }

    /**
     * Product Approval Detail page:
     * Lists all Requested (Status 3) order lines for this product so the approver can
     * select a supplier & approved qty per line and apply (Requested -> Approved).
     */
    public function showProduct(Request $request, Product $product): Response
    {
        $lines = OrderLine::query()
            ->where('product_id', $product->id)
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 3)->where('is_scheduled', false))
            ->with([
                'order.branch:id,name',
                'order.lines:id,order_id,line_status',
                'approvedOrder.supplierProduct.supplier:id,name',
                'requestedOrders.supplierProduct.supplier:id,name',
            ])
            ->orderBy('order_id')
            ->orderBy('id')
            ->get();

        $formattedLines = $lines->map(function (OrderLine $line) {
            $order = $line->order;
            $totalOrderLines = $order?->lines?->count() ?? 1;
            $approvedOrderLines = $order?->lines
                ?->filter(fn ($l) => in_array($l->line_status, ['approved', 'ordered', 'arrived', 'closed'], true))
                ->count() ?? 0;

            // Strictly use supplier quotes settled/attached in requested_orders for this line
            $requestedQuotes = $line->requestedOrders
                ->filter(fn ($ro) => $ro->supplierProduct !== null)
                ->map(fn ($ro) => [
                    'supplier_product_id' => $ro->supplierProduct->id,
                    'supplier_name' => $ro->supplierProduct->supplier?->name ?? 'Supplier',
                    'detail' => $ro->supplierProduct->detail,
                    'weight' => $ro->supplierProduct->weight,
                    'youktwat' => $ro->supplierProduct->youktwat ?? 0,
                    'laukkha' => $ro->supplierProduct->laukkha ?? 0,
                    'lead_time_days' => $ro->supplierProduct->lead_time_days,
                ])
                ->values();

            // Include pre-selected approvedOrder's supplier if not already in requestedQuotes
            if (
                $line->approvedOrder?->supplierProduct &&
                !$requestedQuotes->contains('supplier_product_id', $line->approvedOrder->supplier_product_id)
            ) {
                $sp = $line->approvedOrder->supplierProduct;
                $requestedQuotes->push([
                    'supplier_product_id' => $sp->id,
                    'supplier_name' => $sp->supplier?->name ?? 'Supplier',
                    'detail' => $sp->detail,
                    'weight' => $sp->weight,
                    'youktwat' => $sp->youktwat ?? 0,
                    'laukkha' => $sp->laukkha ?? 0,
                    'lead_time_days' => $sp->lead_time_days,
                ]);
            }

            return [
                'id' => $line->id,
                'order_id' => $line->order_id,
                'order_number' => $order?->order_number ?: "Order #{$line->order_id}",
                'branch_name' => $order?->branch?->name ?? '-',
                'order_lines_approved' => $approvedOrderLines,
                'order_lines_total' => $totalOrderLines,
                'product_detail' => $line->product_detail,
                'counter_stock' => (int) ($line->counter_stock ?? 0),
                'sell_rate' => (float) ($line->sell_rate ?? 0),
                'weight_min' => (float) $line->weight_min,
                'weight_max' => (float) $line->weight_max,
                'size_min' => $line->size_min,
                'size_max' => $line->size_max,
                'requested_qty' => (int) ($line->requested_qty ?? $line->qty ?? 0),
                'confirmed_qty' => (int) ($line->confirmed_qty ?? $line->requested_qty ?? $line->qty ?? 0),
                'preselected_supplier_product_id' => $line->approvedOrder?->supplier_product_id,
                'supplier_options' => $requestedQuotes->values(),
            ];
        })->values();

        $users = User::query()
            ->with(['department:id,name', 'officePosition:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'office_position_id'])
            ->map(fn (User $u) => [
                'id' => $u->id,
                'name' => $u->name,
                'email' => $u->email,
                'department_name' => $u->department?->name,
                'position_name' => $u->officePosition?->name,
            ])
            ->values();

        $todoCtx = $this->todoModuleContext->resolveByTodoId(
            $request->query('todo_id') ? (int) $request->query('todo_id') : null,
            $request->user()
        );

        return Inertia::render('Orders/ApprovalProductDetail', [
            'product' => $product->only(['id', 'odoo_reference', 'product_name', 'image_path', 'category', 'gold_type']),
            'lines' => $formattedLines,
            'activeTodo' => $todoCtx['activeTodo'],
            'activeTodoTask' => $todoCtx['activeTodoTask'],
            'users' => $users,
            'todoStatuses' => TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']),
        ]);
    }

    /**
     * Apply Approval for selected lines of a Product:
     * 1. Saves locked ApprovedOrder per line + updates approved_qty & line_status = 'approved'
     * 2. Rolls up per affected Branch PO:
     *    - If ALL lines of that PO are now approved:
     *      - If user has an open responsible Todo -> returns it in `ready_todos` to trigger GlobalTodoModal!
     *      - Otherwise transitions PO Status 3 -> Status 4 (Approved) automatically.
     *    - If some lines of that PO belong to other products -> PO remains Status 3 (Approved X/Y lines).
     */
    public function applyApproval(Request $request, Product $product): JsonResponse
    {
        $validated = $request->validate([
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.order_line_id' => ['required', 'integer', 'exists:order_lines,id'],
            'lines.*.supplier_product_id' => ['required', 'integer', 'exists:supplier_products,id'],
            'lines.*.approved_qty' => ['required', 'integer', 'min:1'],
            'approve_note' => ['nullable', 'string', 'max:2000'],
        ]);

        $user = $request->user();
        $approveNote = trim((string) ($validated['approve_note'] ?? ''));
        $today = Carbon::today()->toDateString();

        $lineInputs = collect($validated['lines'])->keyBy('order_line_id');
        $lineIds = $lineInputs->keys()->map(fn ($id) => (int) $id)->all();

        $lines = OrderLine::query()
            ->where('product_id', $product->id)
            ->whereIn('id', $lineIds)
            ->whereHas('order', fn ($q) => $q->where('status_id', 3))
            ->with(['order.todoReferences.todo.status'])
            ->get();

        if ($lines->isEmpty()) {
            return response()->json([
                'message' => 'No eligible Requested order lines found for this product.',
            ], 422);
        }

        // If any target order has NO open Todo, enforce the user's own `order.approve` permission.
        $canApprovePerm = (bool) ($user && $user->can('order.approve'));
        foreach ($lines->pluck('order')->filter()->unique('id') as $targetOrder) {
            $hasOpenTodo = $targetOrder->todoReferences
                ->pluck('todo')
                ->contains(fn ($t) => $t && !$t->isClosed());
            if (!$hasOpenTodo && !$canApprovePerm) {
                abort(403, "Permission 'order.approve' is required to approve orders without an assigned Todo.");
            }
        }

        $result = DB::transaction(function () use ($lines, $lineInputs, $user, $approveNote, $today) {
            $affectedOrderIds = [];

            foreach ($lines as $line) {
                $input = $lineInputs->get($line->id);
                $sp = SupplierProduct::findOrFail((int) $input['supplier_product_id']);
                $approvedQty = (int) $input['approved_qty'];
                $oldQty = (int) ($line->approved_qty ?? $line->confirmed_qty ?? $line->requested_qty ?? $line->qty ?? 0);

                // Save locked price snapshot on ApprovedOrder
                ApprovedOrder::updateOrCreate(
                    [
                        'order_id' => $line->order_id,
                        'order_line_id' => $line->id,
                    ],
                    [
                        'supplier_product_id' => $sp->id,
                        'to_order_date' => $today,
                        'expected_arrival_date' => null, // starts when Ordered (Status 5)
                        'approve_note' => $approveNote,
                        'youktwat' => $sp->youktwat ?? 0,
                        'youktwat_in_kpy' => $sp->youktwat_in_kpy ?? '',
                        'laukkha' => $sp->laukkha ?? 0,
                    ]
                );

                $line->approved_qty = $approvedQty;
                $line->line_status = 'approved';
                $line->syncEffectiveQty();
                $line->save();

                if ($approvedQty !== $oldQty) {
                    OrderLineQtyHistory::create([
                        'order_line_id' => $line->id,
                        'stage' => 'approved',
                        'old_qty' => $oldQty,
                        'new_qty' => $approvedQty,
                        'diff_qty' => $approvedQty - $oldQty,
                        'changed_by_user_id' => $user?->id,
                        'approved_by_user_id' => $user?->id,
                        'remark' => $approveNote !== '' ? $approveNote : 'Approved by product queue',
                    ]);
                }

                $affectedOrderIds[$line->order_id] = true;
            }

            // Rollup per affected Branch PO
            $readyTodos = [];
            $autoTransitionedOrderIds = [];
            $partiallyApprovedOrderIds = [];

            foreach (array_keys($affectedOrderIds) as $orderId) {
                $order = Order::with(['lines.approvedOrder'])->find($orderId);
                if (!$order) {
                    continue;
                }

                // Keep order header total qty synced
                $order->update(['qty' => (int) $order->lines->sum('qty')]);

                $allApproved = $order->lines->every(
                    fn (OrderLine $l) => in_array($l->line_status, ['approved', 'ordered', 'arrived', 'closed'], true)
                );

                if (!$allApproved) {
                    $partiallyApprovedOrderIds[] = $order->id;
                    continue;
                }

                // All lines of this PO are now approved!
                $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
                if ($todoCtx['activeTodo'] && !$todoCtx['activeTodo']['is_closed'] && ($todoCtx['activeTodo']['is_resolver'] || $todoCtx['activeTodo']['can_approve'])) {
                    $readyTodos[] = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $todoCtx['activeTodo'],
                        'activeTodoTask' => $todoCtx['activeTodoTask'],
                    ];
                } else {
                    $order->update([
                        'status_id' => 4,
                        'validator_remark' => $approveNote !== '' ? $approveNote : $order->validator_remark,
                        'validated_by_user_id' => $user?->id,
                        'validated_at' => now(),
                    ]);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 4,
                        'content' => 'All lines approved with supplier assignment.',
                        'validator_remark' => $approveNote !== '' ? $approveNote : null,
                    ]);
                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        ['from_status_id' => 3, 'to_status_id' => 4, 'status_id' => 4],
                        $user
                    );
                    $autoTransitionedOrderIds[] = $order->id;
                }
            }

            return [
                'approved_line_count' => $lines->count(),
                'ready_todos' => $readyTodos,
                'auto_transitioned_order_ids' => $autoTransitionedOrderIds,
                'partially_approved_order_ids' => $partiallyApprovedOrderIds,
            ];
        });

        return response()->json([
            'message' => "Approved {$result['approved_line_count']} order line(s) for {$product->product_name}.",
            'ready_todos' => $result['ready_todos'],
            'auto_transitioned_order_ids' => $result['auto_transitioned_order_ids'],
            'partially_approved_order_ids' => $result['partially_approved_order_ids'],
        ]);
    }
}
