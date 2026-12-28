<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\DailyReportRecord;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\ProductArrivalOrderMapping;
use App\Models\TodoStatus;
use App\Models\User;
use App\Services\Order\MonthlyOrderSaleBalanceService;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class OrderConfirmController extends Controller
{
    public function __construct(
        protected TodoModuleContextService $todoModuleContext,
        protected TodoRuleEngineService $ruleEngine,
        protected MonthlyOrderSaleBalanceService $balanceService,
    ) {}

    /**
     * Confirm Queue page (New / Status #1 order lines awaiting confirmation):
     * - Top Hero Card: Monthly Total Ordered Gram (created this month, excluding canceled,
     *   excluding arrived grams from supplier named "Inventory") + per-branch columns for
     *   Order Gram (this month) and Total Sale Gram (this month: Gold + 18K + Pandora).
     * - List of New order lines sorted by product name, filterable by Branch and Gold Type.
     */
    public function index(Request $request): Response
    {
        $user = $request->user();
        $branchIdFilter = $request->query('branch_id') ? (int) $request->query('branch_id') : null;
        $goldTypeFilter = trim((string) $request->query('gold_type', ''));
        $search = trim((string) $request->query('search', ''));

        $monthStart = Carbon::now()->startOfMonth()->startOfDay();
        $monthEnd = Carbon::now()->endOfMonth()->endOfDay();

        // 1. Fetch New (Status #1) active unconfirmed order lines
        $rawLines = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['confirmed', 'requested', 'approved', 'ordered', 'arrived', 'closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->where('status_id', 1)->where('is_scheduled', false))
            ->with([
                'order:id,order_number,branch_id,department_id,status_id,created_at,note',
                'order.branch:id,name',
                'order.lines:id,order_id,line_status',
                'order.todoReferences.todo.status',
                'product:id,odoo_reference,product_name,item_name,gold_type,category,length,image_path',
            ])
            ->get();

        // Collect filter options from active Status #1 lines (plus all branches)
        $goldTypes = $rawLines
            ->map(fn (OrderLine $l) => trim((string) ($l->product?->gold_type ?? '')))
            ->filter()
            ->unique()
            ->sort()
            ->values()
            ->all();

        $branches = Branch::orderBy('name')->get(['id', 'name', 'is_jewelry_shop']);

        $canConfirmPerm = (bool) ($user && $user->can('order.confirm'));
        $canCancelPerm = (bool) ($user && ($user->can('order.cancel') || $user->can('order.confirm') || $user->can('order.draft')));
        $todoCtxCache = [];

        $formattedLines = $rawLines
            ->filter(function (OrderLine $line) use ($branchIdFilter, $goldTypeFilter, $search) {
                if ($branchIdFilter && (int) ($line->order?->branch_id ?? 0) !== $branchIdFilter) {
                    return false;
                }
                if ($goldTypeFilter !== '') {
                    $gt = trim((string) ($line->product?->gold_type ?? ''));
                    if (strcasecmp($gt, $goldTypeFilter) !== 0) {
                        return false;
                    }
                }
                if ($search !== '') {
                    $hay = implode(' ', array_filter([
                        $line->product_name_snapshot,
                        $line->product?->product_name,
                        $line->odoo_reference_snapshot,
                        $line->product?->odoo_reference,
                        $line->product?->gold_type,
                        $line->product?->length,
                        $line->product_detail,
                        $line->order?->order_number,
                        $line->order?->branch?->name,
                    ]));
                    if (stripos($hay, $search) === false) {
                        return false;
                    }
                }
                return true;
            })
            ->map(function (OrderLine $line) use ($user, $canConfirmPerm, $canCancelPerm, &$todoCtxCache) {
                $order = $line->order;
                $orderId = (int) $line->order_id;
                $productName = $line->product_name_snapshot ?: ($line->product?->product_name ?: 'Product');

                $activeOrderLines = ($order?->lines ?? collect())->filter(
                    fn (OrderLine $l) => $l->line_status !== 'canceled'
                );
                $totalLines = $activeOrderLines->count();
                $confirmedLines = $activeOrderLines->filter(
                    fn (OrderLine $l) => in_array($l->line_status, ['confirmed', 'requested', 'approved', 'ordered', 'arrived', 'closed'], true)
                )->count();

                $hasOpenTodo = $order?->todoReferences
                    ?->pluck('todo')
                    ?->contains(fn ($t) => $t && !$t->isClosed()) ?? false;

                $canActViaTodo = false;
                if ($hasOpenTodo && $order) {
                    if (!array_key_exists($orderId, $todoCtxCache)) {
                        $todoCtxCache[$orderId] = $this->todoModuleContext->resolveForModel($order, $user);
                    }
                    $activeTodo = $todoCtxCache[$orderId]['activeTodo'] ?? null;
                    $canActViaTodo = (bool) (
                        $activeTodo
                        && empty($activeTodo['is_closed'])
                        && (!empty($activeTodo['is_resolver']) || !empty($activeTodo['can_approve']))
                    );
                }

                $canConfirm = $hasOpenTodo ? $canActViaTodo : $canConfirmPerm;

                $reqQty = (int) ($line->requested_qty ?? $line->qty ?? 0);
                $confQty = (int) ($line->confirmed_qty ?? $reqQty);
                $createdAt = $line->created_at ?? $order?->created_at;
                $elapsedMinutes = $createdAt ? max(0, (int) $createdAt->diffInMinutes(Carbon::now(), false)) : 0;
                $hoursElapsed = round($elapsedMinutes / 60, 1);
                $isOverdue = $hoursElapsed > 48.0;

                return [
                    'id' => $line->id,
                    'order_id' => $orderId,
                    'order_number' => $order?->order_number ?: "Order #{$orderId}",
                    'order_created_at' => $order?->created_at?->format('Y-m-d'),
                    'created_at_display' => $createdAt?->format('Y-m-d H:i'),
                    'hours_elapsed' => $hoursElapsed,
                    'is_overdue' => $isOverdue,
                    'branch_id' => $order?->branch_id,
                    'branch_name' => $order?->branch?->name ?? '-',
                    'product_id' => $line->product_id,
                    'odoo_reference' => $line->odoo_reference_snapshot ?? $line->product?->odoo_reference,
                    'product_name' => $productName,
                    'item_name' => $line->product?->item_name,
                    'gold_type' => $line->product?->gold_type,
                    'category' => $line->product?->category,
                    'length' => $line->product?->length,
                    'image_path' => $line->product?->image_path,
                    'product_detail' => $line->product_detail,
                    'weight_min' => $line->weight_min !== null ? (float) $line->weight_min : null,
                    'weight_max' => $line->weight_max !== null ? (float) $line->weight_max : null,
                    'counter_stock' => (int) ($line->counter_stock ?? 0),
                    'sell_rate' => (float) ($line->sell_rate ?? 0),
                    'requested_qty' => $reqQty,
                    'confirmed_qty' => $confQty,
                    'note' => $line->note,
                    'order_lines_confirmed' => $confirmedLines,
                    'order_lines_total' => $totalLines,
                    'can_confirm' => $canConfirm,
                    'can_cancel' => $canCancelPerm,
                ];
            })
            ->sortBy(
                fn (array $row) => [
                    mb_strtolower((string) $row['product_name']),
                    mb_strtolower((string) ($row['gold_type'] ?? '')),
                    (int) $row['order_id'],
                    (int) $row['id'],
                ]
            )
            ->values();

        // 2. Hero Card Metrics (This Month)
        $heroStats = $this->balanceService->buildMonthlyHeroStats($monthStart, $monthEnd, $branches);

        // 3. Responsible Confirmers: active users with `order.confirm` permission from C&C department
        $responsibleConfirmers = User::permission('order.confirm')
            ->where(fn ($q) => $q->whereNull('suspended')->orWhere('suspended', false))
            ->whereHas('department', function ($q) {
                $q->whereRaw("REPLACE(LOWER(name), ' ', '') LIKE ?", ['%c&c%']);
            })
            ->with('department:id,name')
            ->orderBy('name')
            ->get(['id', 'name', 'department_id'])
            ->map(fn (User $u) => [
                'id' => $u->id,
                'name' => $u->name,
                'department_name' => $u->department?->name,
            ])
            ->values();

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
            $user
        );

        return Inertia::render('Orders/ConfirmList', [
            'lines' => $formattedLines,
            'hero' => $heroStats,
            'responsibleConfirmers' => $responsibleConfirmers,
            'branches' => $branches->map(fn (Branch $b) => ['id' => $b->id, 'name' => $b->name])->values(),
            'goldTypes' => $goldTypes,
            'filters' => [
                'branch_id' => $branchIdFilter ? (string) $branchIdFilter : '',
                'gold_type' => $goldTypeFilter,
                'search' => $search,
            ],
            'activeTodo' => $todoCtx['activeTodo'],
            'activeTodoTask' => $todoCtx['activeTodoTask'],
            'users' => $users,
            'todoStatuses' => TodoStatus::orderBy('id')->get(['id', 'status', 'color_code']),
        ]);
    }

    /**
     * Build the Hero Card summary for the current month:
     * - Total Ordered Gram: orders created within this month (excluding canceled orders/lines),
     *   excluding arrived grams from supplier named "Inventory".
     * - Per-branch rows: Branch Name | Order Gram (this month) | Total Sale (this month: Gold + 18K + Pandora).
     */
    protected function buildMonthlyHeroStats(Carbon $monthStart, Carbon $monthEnd, $branches): array
    {
        // All non-canceled order lines from orders created within this month
        $monthlyLines = OrderLine::query()
            ->where(fn ($q) => $q->whereNull('line_status')->orWhere('line_status', '!=', 'canceled'))
            ->whereHas('order', function ($q) use ($monthStart, $monthEnd) {
                $q->where('is_scheduled', false)
                    ->where('status_id', '!=', 8)
                    ->whereBetween('created_at', [$monthStart, $monthEnd]);
            })
            ->with([
                'order:id,branch_id,status_id,created_at',
                'approvedOrder.supplierProduct.supplier:id,name',
            ])
            ->get();

        $monthlyLineIds = $monthlyLines->pluck('id')->all();

        // Arrived grams from supplier named "Inventory" via ProductArrivalOrderMapping for these monthly lines
        $inventoryMappedGramsByLine = [];
        if (!empty($monthlyLineIds)) {
            $invMappings = ProductArrivalOrderMapping::query()
                ->whereIn('order_line_id', $monthlyLineIds)
                ->whereHas('arrivalLine.arrival.supplier', function ($q) {
                    $q->whereRaw('LOWER(TRIM(name)) = ?', ['inventory']);
                })
                ->with(['arrivalLine:id,weight_min,weight_max'])
                ->get();

            foreach ($invMappings as $mapping) {
                $lid = (int) $mapping->order_line_id;
                $wMin = (float) ($mapping->arrivalLine?->weight_min ?? 0);
                $wMax = (float) ($mapping->arrivalLine?->weight_max ?? 0);
                $avgW = ($wMin + $wMax) / 2;
                $qty = max(0, (int) $mapping->mapped_qty);
                $inventoryMappedGramsByLine[$lid] = ($inventoryMappedGramsByLine[$lid] ?? 0.0) + ($avgW * $qty);
            }
        }

        $orderGramsByBranch = [];
        $totalOrderedGrams = 0.0;
        $totalInventoryArrivedExcluded = 0.0;

        foreach ($monthlyLines as $line) {
            $branchId = (int) ($line->order?->branch_id ?? 0);
            $lineGrams = (float) $line->estimatedGrams();

            // Subtract arrived gram from supplier named "Inventory"
            $invArrivedGrams = 0.0;
            if (isset($inventoryMappedGramsByLine[$line->id])) {
                $invArrivedGrams = $inventoryMappedGramsByLine[$line->id];
            } else {
                $supplierName = strtolower(trim((string) ($line->approvedOrder?->supplierProduct?->supplier?->name ?? '')));
                $arrivedQty = max(0, (int) ($line->arrived_qty ?? 0));
                if ($supplierName === 'inventory' && $arrivedQty > 0) {
                    $avgW = (((float) $line->weight_min) + ((float) $line->weight_max)) / 2;
                    $invArrivedGrams = $avgW * $arrivedQty;
                }
            }

            $netLineGrams = max(0.0, $lineGrams - $invArrivedGrams);
            $totalInventoryArrivedExcluded += $invArrivedGrams;
            $totalOrderedGrams += $netLineGrams;
            $orderGramsByBranch[$branchId] = ($orderGramsByBranch[$branchId] ?? 0.0) + $netLineGrams;
        }

        // Branch Total Sale (This Month): canonical gold gram + 18K gram + pandora gram
        // Mirrors KpiSaleKpiController: scope='sale', matric_type='weight', product_type in ['gold','pandora','18K']
        $saleRecords = DailyReportRecord::query()
            ->join('daily_reports', 'daily_reports.id', '=', 'daily_report_records.daily_report_id')
            ->whereBetween('daily_report_records.report_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->select(
                'daily_report_records.branch_id',
                'daily_report_records.number',
                'daily_reports.properties',
                'daily_reports.is_sale_gram'
            )
            ->get();

        $saleGramsByBranch = [];
        $totalSaleGrams = 0.0;

        foreach ($saleRecords as $rec) {
            $props = is_string($rec->properties) ? json_decode($rec->properties, true) : $rec->properties;
            $isMatch = false;

            if (is_array($props) && !empty($props)) {
                $scope = strtolower((string) ($props['scope'] ?? ''));
                $matric = strtolower((string) ($props['matric_type'] ?? ''));
                $type = strtolower((string) ($props['product_type'] ?? ''));

                if ($scope === 'sale' && $matric === 'weight' && in_array($type, ['gold', '18k', 'pandora'], true)) {
                    $isMatch = true;
                }
            } elseif (!empty($rec->is_sale_gram)) {
                $isMatch = true;
            }

            if (!$isMatch) {
                continue;
            }

            $bId = (int) $rec->branch_id;
            $val = (float) ($rec->number ?? 0);
            $saleGramsByBranch[$bId] = ($saleGramsByBranch[$bId] ?? 0.0) + $val;
            $totalSaleGrams += $val;
        }

        // Build per-branch rows (include jewelry shops + any branch with orders or sales this month)
        $branchRows = [];
        foreach ($branches as $branch) {
            $bId = (int) $branch->id;
            $ordG = round((float) ($orderGramsByBranch[$bId] ?? 0.0), 3);
            $saleG = round((float) ($saleGramsByBranch[$bId] ?? 0.0), 2);

            if (!$branch->is_jewelry_shop && $ordG <= 0 && $saleG <= 0) {
                continue;
            }

            $branchRows[] = [
                'branch_id' => $bId,
                'branch_name' => $branch->name,
                'order_gram' => $ordG,
                'sale_gram' => $saleG,
            ];
        }

        return [
            'month_label' => $monthStart->format('F Y'),
            'total_ordered_gram' => round($totalOrderedGrams, 3),
            'total_sale_gram' => round($totalSaleGrams, 2),
            'excluded_inventory_arrived_gram' => round($totalInventoryArrivedExcluded, 3),
            'branches' => $branchRows,
        ];
    }

    /**
     * Confirm a single New (Status #1) OrderLine with confirmed_qty.
     * When all non-canceled lines of its parent PO are confirmed:
     * - If the PO has an open Todo assigned to this user -> returns `ready_todos` for GlobalTodoModal.
     * - Otherwise transitions the PO from Status #1 (New) -> Status #2 (Confirmed).
     */
    public function confirmLine(Request $request, OrderLine $line): JsonResponse
    {
        $validated = $request->validate([
            'confirmed_qty' => ['required', 'integer', 'min:1'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $user = $request->user();
        $order = Order::with(['lines', 'todoReferences.todo.status'])->findOrFail($line->order_id);

        if ($order->is_scheduled || (int) $order->status_id !== 1) {
            return response()->json([
                'message' => 'Only active New (Status #1) order lines can be confirmed here.',
            ], 422);
        }

        if (in_array($line->line_status, ['confirmed', 'requested', 'approved', 'ordered', 'arrived', 'closed', 'canceled'], true)) {
            return response()->json([
                'message' => 'This order line is already confirmed or closed.',
            ], 422);
        }

        $hasOpenTodo = $order->todoReferences
            ->pluck('todo')
            ->contains(fn ($t) => $t && !$t->isClosed());

        if (!$hasOpenTodo && (!$user || !$user->can('order.confirm'))) {
            abort(403, "Permission 'order.confirm' is required to confirm order lines.");
        }

        $confirmedQty = (int) $validated['confirmed_qty'];
        $remark = trim((string) ($validated['remark'] ?? ''));

        $result = DB::transaction(function () use ($order, $line, $confirmedQty, $remark, $user) {
            $oldQty = (int) ($line->confirmed_qty ?? $line->requested_qty ?? $line->qty ?? 0);

            $line->confirmed_qty = $confirmedQty;
            $line->line_status = 'confirmed';
            $line->syncEffectiveQty();
            $line->save();

            if ($confirmedQty !== $oldQty) {
                OrderLineQtyHistory::create([
                    'order_line_id' => $line->id,
                    'stage' => 'confirmed',
                    'old_qty' => $oldQty,
                    'new_qty' => $confirmedQty,
                    'diff_qty' => $confirmedQty - $oldQty,
                    'changed_by_user_id' => $user?->id,
                    'remark' => $remark !== '' ? $remark : 'Confirmed from Confirm Queue',
                ]);
            }

            $order->load('lines');
            $activeLines = $order->lines->filter(fn (OrderLine $l) => $l->line_status !== 'canceled');
            $order->update(['qty' => (int) $activeLines->sum('qty')]);

            $allConfirmed = $activeLines->isNotEmpty() && $activeLines->every(
                fn (OrderLine $l) => in_array($l->line_status, ['confirmed', 'requested', 'approved', 'ordered', 'arrived', 'closed'], true)
            );

            $readyTodos = [];
            $orderTransitioned = false;

            if ($allConfirmed) {
                $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
                if (
                    $todoCtx['activeTodo']
                    && !$todoCtx['activeTodo']['is_closed']
                    && ($todoCtx['activeTodo']['is_resolver'] || $todoCtx['activeTodo']['can_approve'])
                ) {
                    $readyTodos[] = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $todoCtx['activeTodo'],
                        'activeTodoTask' => $todoCtx['activeTodoTask'],
                    ];
                } else {
                    $order->update([
                        'status_id' => 2,
                        'validator_remark' => $remark !== '' ? $remark : $order->validator_remark,
                        'validated_by_user_id' => $user?->id,
                        'validated_at' => now(),
                    ]);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 2,
                        'content' => "All lines confirmed by {$user->name}.",
                        'validator_remark' => $remark !== '' ? $remark : null,
                    ]);
                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        ['from_status_id' => 1, 'to_status_id' => 2, 'status_id' => 2],
                        $user
                    );
                    $orderTransitioned = true;
                }
            }

            return [
                'ready_todos' => $readyTodos,
                'order_transitioned' => $orderTransitioned,
                'all_confirmed' => $allConfirmed,
            ];
        });

        $orderNumber = $order->order_number ?: "Order #{$order->id}";
        $msg = $result['order_transitioned']
            ? "Line confirmed. {$orderNumber} moved to Confirmed."
            : ($result['all_confirmed']
                ? "Line confirmed. Complete the assigned Todo to advance {$orderNumber}."
                : "Line confirmed. {$orderNumber} still has other line(s) awaiting confirmation.");

        return response()->json([
            'message' => $msg,
            'ready_todos' => $result['ready_todos'],
            'order_transitioned' => $result['order_transitioned'],
            'all_confirmed' => $result['all_confirmed'],
        ]);
    }

    /**
     * Cancel a single New (Status #1) OrderLine with a REQUIRED remark.
     * - If all lines of the PO become canceled -> cancels the PO (Status #8).
     * - If remaining active lines are all already confirmed -> advances PO to Status #2 (or returns ready_todos).
     */
    public function cancelLine(Request $request, OrderLine $line): JsonResponse
    {
        $validated = $request->validate([
            'cancel_reason' => ['required', 'string', 'min:1', 'max:1000'],
        ]);

        $user = $request->user();
        $order = Order::with(['lines', 'todoReferences.todo.status'])->findOrFail($line->order_id);

        if ($order->is_scheduled || (int) $order->status_id !== 1) {
            return response()->json([
                'message' => 'Only active New (Status #1) order lines can be canceled here.',
            ], 422);
        }

        $canCancel = (bool) (
            $user && ($user->can('order.cancel') || $user->can('order.confirm') || $user->can('order.draft'))
        );
        if (!$canCancel) {
            abort(403, 'You do not have permission to cancel this order line.');
        }

        if (in_array($line->line_status, ['canceled', 'closed'], true)) {
            return response()->json([
                'message' => 'This order line is already canceled or closed.',
            ], 422);
        }

        $reason = trim((string) $validated['cancel_reason']);

        $result = DB::transaction(function () use ($order, $line, $reason, $user) {
            $oldQty = $line->effectiveQty();
            $productLabel = $line->product_name_snapshot ?: ($line->product?->product_name ?: "Line #{$line->id}");
            $nextNote = $line->note ? "{$line->note} | Canceled: {$reason}" : "Canceled: {$reason}";

            $line->update([
                'line_status' => 'canceled',
                'note' => $nextNote,
            ]);

            OrderLineQtyHistory::create([
                'order_line_id' => $line->id,
                'stage' => 'canceled',
                'old_qty' => $oldQty,
                'new_qty' => 0,
                'diff_qty' => -$oldQty,
                'changed_by_user_id' => $user?->id,
                'remark' => "Line canceled: {$reason}",
            ]);

            OrderHistory::create([
                'order_id' => $order->id,
                'user_id' => $user?->id,
                'status_id' => 1,
                'content' => "Order line ({$productLabel}) canceled by {$user->name}: {$reason}",
                'validator_remark' => $reason,
            ]);

            $order->load('lines');
            $activeLines = $order->lines->filter(fn (OrderLine $l) => $l->line_status !== 'canceled');
            $order->update(['qty' => (int) $activeLines->sum('qty')]);

            $orderCanceled = false;
            $orderTransitioned = false;
            $readyTodos = [];

            if ($activeLines->isEmpty()) {
                $orderCanceled = true;
                $orderReason = "All lines canceled ({$reason})";
                $order->update([
                    'status_id' => 8,
                    'is_scheduled' => false,
                    'validator_remark' => $orderReason,
                    'validated_by_user_id' => $user?->id,
                    'validated_at' => now(),
                ]);

                OrderHistory::create([
                    'order_id' => $order->id,
                    'user_id' => $user?->id,
                    'status_id' => 8,
                    'content' => 'Order automatically canceled because all lines were canceled.',
                    'validator_remark' => $orderReason,
                ]);
            } elseif ($activeLines->every(fn (OrderLine $l) => in_array($l->line_status, ['confirmed', 'requested', 'approved', 'ordered', 'arrived', 'closed'], true))) {
                // Remaining active lines are already confirmed -> advance PO to Status #2
                $todoCtx = $this->todoModuleContext->resolveForModel($order, $user);
                if (
                    $todoCtx['activeTodo']
                    && !$todoCtx['activeTodo']['is_closed']
                    && ($todoCtx['activeTodo']['is_resolver'] || $todoCtx['activeTodo']['can_approve'])
                ) {
                    $readyTodos[] = [
                        'order_id' => $order->id,
                        'order_number' => $order->order_number ?: "Order #{$order->id}",
                        'activeTodo' => $todoCtx['activeTodo'],
                        'activeTodoTask' => $todoCtx['activeTodoTask'],
                    ];
                } else {
                    $order->update([
                        'status_id' => 2,
                        'validated_by_user_id' => $user?->id,
                        'validated_at' => now(),
                    ]);
                    OrderHistory::create([
                        'order_id' => $order->id,
                        'user_id' => $user?->id,
                        'status_id' => 2,
                        'content' => "Remaining lines confirmed by {$user->name} after line cancellation.",
                    ]);
                    $this->ruleEngine->triggerForModel(
                        $order->fresh(),
                        'state_change',
                        ['from_status_id' => 1, 'to_status_id' => 2, 'status_id' => 2],
                        $user
                    );
                    $orderTransitioned = true;
                }
            }

            return [
                'order_canceled' => $orderCanceled,
                'order_transitioned' => $orderTransitioned,
                'ready_todos' => $readyTodos,
            ];
        });

        $orderNumber = $order->order_number ?: "Order #{$order->id}";
        $msg = $result['order_canceled']
            ? "Line canceled. All lines canceled so {$orderNumber} was canceled."
            : ($result['order_transitioned']
                ? "Line canceled. Remaining lines are confirmed so {$orderNumber} moved to Confirmed."
                : 'Order line canceled.');

        return response()->json([
            'message' => $msg,
            'order_canceled' => $result['order_canceled'],
            'order_transitioned' => $result['order_transitioned'],
            'ready_todos' => $result['ready_todos'],
        ]);
    }
}
