<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Location;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\OrderLine;
use App\Models\OrderLineQtyHistory;
use App\Models\Product;
use App\Models\ProductArrival;
use App\Models\ProductArrivalLine;
use App\Models\ProductArrivalOrderMapping;
use App\Models\ProductMovement;
use App\Models\Supplier;
use App\Models\SupplierPurchaseOrder;
use App\Services\Todo\TodoModuleContextService;
use App\Services\Todo\TodoRuleEngineService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class OrderArrivalController extends Controller
{
    public function __construct(
        protected TodoModuleContextService $todoModuleContext,
        protected TodoRuleEngineService $ruleEngine,
    ) {}

    /**
     * Order Arrival & Order-Line Mapping page.
     */
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));
        $user = $request->user();

        $arrivalLines = ProductArrivalLine::query()
            ->with([
                'arrival.supplier:id,name',
                'arrival.receivedBranch:id,name',
                'arrival.receivedLocation:id,name',
                'arrival.createdBy:id,name',
                'arrival.supplierPurchaseOrders:id,spo_number,status',
                'product:id,odoo_reference,product_name,item_name,gold_type,category,length,image_path',
                'mappings.order:id,order_number,branch_id,status_id',
                'mappings.order.branch:id,name',
                'mappings.order.status:id,name',
                'mappings.orderLine:id,order_id,product_detail,weight_min,weight_max,ordered_qty,approved_qty,confirmed_qty,requested_qty,qty,arrived_qty,line_status',
                'mappings.transferredToBranch:id,name',
                'mappings.transferredToLocation:id,name',
            ])
            ->when($search !== '', function ($q) use ($search) {
                $q->where(function ($sub) use ($search) {
                    $sub->whereHas('arrival', function ($a) use ($search) {
                        $a->where('arrival_number', 'like', "%{$search}%")
                            ->orWhereHas('supplier', fn ($s) => $s->where('name', 'like', "%{$search}%"))
                            ->orWhereHas('receivedBranch', fn ($b) => $b->where('name', 'like', "%{$search}%"))
                            ->orWhereHas('receivedLocation', fn ($l) => $l->where('name', 'like', "%{$search}%"));
                    })->orWhereHas('product', function ($p) use ($search) {
                        $p->where('product_name', 'like', "%{$search}%")
                            ->orWhere('odoo_reference', 'like', "%{$search}%")
                            ->orWhere('item_name', 'like', "%{$search}%")
                            ->orWhere('gold_type', 'like', "%{$search}%");
                    });
                });
            })
            ->latest('id')
            ->limit(200)
            ->get()
            ->map(function (ProductArrivalLine $line) {
                $arrival = $line->arrival;
                $arrivedQty = (int) $line->arrived_qty;
                $mappedQty = (int) $line->mapped_qty;
                $remainingQty = max(0, $arrivedQty - $mappedQty);

                $latestMappedAt = $line->mappings
                    ->map(fn (ProductArrivalOrderMapping $m) => $m->created_at)
                    ->filter()
                    ->max();

                return [
                    'id' => $line->id,
                    'product_arrival_id' => $line->product_arrival_id,
                    'arrival_number' => $arrival?->arrival_number ?? "ARR-#{$line->product_arrival_id}",
                    'arrival_date' => $arrival?->arrival_date?->format('Y-m-d'),
                    'created_at' => $line->created_at?->toIso8601String(),
                    'latest_mapped_at' => $latestMappedAt?->toIso8601String(),
                    'supplier_id' => $arrival?->supplier_id,
                    'supplier_name' => $arrival?->supplier?->name ?? '-',
                    'received_branch_id' => $arrival?->received_branch_id,
                    'received_branch_name' => $arrival?->receivedBranch?->name ?? '-',
                    'received_location_id' => $arrival?->received_location_id,
                    'received_location_name' => $arrival?->receivedLocation?->name ?? '-',
                    'arrival_remark' => $arrival?->remark,
                    'created_by_name' => $arrival?->createdBy?->name ?? '-',
                    'spo_links' => ($arrival?->supplierPurchaseOrders ?? collect())
                        ->map(fn (SupplierPurchaseOrder $spo) => [
                            'id' => $spo->id,
                            'spo_number' => $spo->spo_number,
                            'status' => $spo->status,
                            'is_fully_closed' => (bool) ($spo->pivot?->is_fully_closed ?? false),
                        ])
                        ->values()
                        ->all(),
                    'product_id' => $line->product_id,
                    'odoo_reference' => $line->product?->odoo_reference,
                    'product_name' => $line->product?->product_name ?? 'Product',
                    'item_name' => $line->product?->item_name,
                    'gold_type' => $line->product?->gold_type,
                    'category' => $line->product?->category,
                    'length' => $line->product?->length,
                    'image_path' => $line->product?->image_path,
                    'weight_min' => $line->weight_min !== null ? (float) $line->weight_min : null,
                    'weight_max' => $line->weight_max !== null ? (float) $line->weight_max : null,
                    'arrived_qty' => $arrivedQty,
                    'return_qty' => (int) $line->return_qty,
                    'mapped_qty' => $mappedQty,
                    'remaining_qty' => $remainingQty,
                    'note' => $line->note,
                    'mappings' => $line->mappings->map(function (ProductArrivalOrderMapping $m) {
                        $isOrderClosed = (int) ($m->order?->status_id ?? 0) === 7
                            || strtolower((string) ($m->order?->status?->name ?? '')) === 'closed'
                            || $m->orderLine?->line_status === 'closed';

                        return [
                            'id' => $m->id,
                            'order_id' => $m->order_id,
                            'order_line_id' => $m->order_line_id,
                            'order_number' => $m->order?->order_number ?: "Order #{$m->order_id}",
                            'order_status_id' => (int) ($m->order?->status_id ?? 0),
                            'order_status_name' => $m->order?->status?->name ?? '-',
                            'is_order_closed' => $isOrderClosed,
                            'requester_branch_name' => $m->order?->branch?->name ?? '-',
                            'product_detail' => $m->orderLine?->product_detail,
                            'mapped_qty' => (int) $m->mapped_qty,
                            'transferred_qty' => (int) $m->transferred_qty,
                            'transferred_at' => $m->transferred_at?->format('Y-m-d H:i'),
                            'transferred_to_branch_name' => $m->transferredToBranch?->name,
                            'transferred_to_location_name' => $m->transferredToLocation?->name,
                            'remark' => $m->remark,
                            'mapped_at' => $m->created_at?->toIso8601String(),
                            'can_unmap' => $m->transferred_at === null && !$isOrderClosed,
                        ];
                    })->values()->all(),
                ];
            })
            ->values();

        $issuedSpos = SupplierPurchaseOrder::query()
            ->with([
                'supplier:id,name',
                'createdBy:id,name',
                'lines.approvedOrder.supplierProduct:id,lead_time_days',
            ])
            ->withCount('lines')
            ->when($search !== '', function ($q) use ($search) {
                $q->where(function ($sub) use ($search) {
                    $sub->where('spo_number', 'like', "%{$search}%")
                        ->orWhereHas('supplier', fn ($s) => $s->where('name', 'like', "%{$search}%"));
                });
            })
            ->latest('ordered_at')
            ->limit(100)
            ->get();

        $orderedTotalGrams = 0.0;
        $orderedTotalQty = 0;
        $arrivalsByDate = [];

        foreach ($issuedSpos as $spo) {
            $spoGrams = (float) ($spo->total_grams ?? 0);
            $spoQty = (int) ($spo->total_qty ?? 0);
            $orderedTotalGrams = round($orderedTotalGrams + $spoGrams, 3);
            $orderedTotalQty += $spoQty;

            $etaDate = $spo->expected_arrival_date
                ? Carbon::parse($spo->expected_arrival_date)->toDateString()
                : null;

            if (!$etaDate && $spo->lines->isNotEmpty()) {
                $maxLineEta = null;
                foreach ($spo->lines as $line) {
                    $lineEta = $line->approvedOrder?->expected_arrival_date
                        ? Carbon::parse($line->approvedOrder->expected_arrival_date)
                        : null;
                    if (!$lineEta && $spo->ordered_at && $line->approvedOrder?->supplierProduct?->lead_time_days !== null) {
                        $lineEta = Carbon::parse($spo->ordered_at)
                            ->startOfDay()
                            ->addDays(max(0, (int) $line->approvedOrder->supplierProduct->lead_time_days));
                    }
                    if ($lineEta && (!$maxLineEta || $lineEta->gt($maxLineEta))) {
                        $maxLineEta = $lineEta;
                    }
                }
                $etaDate = $maxLineEta?->toDateString();
            }

            $spo->setAttribute('resolved_eta_date', $etaDate);

            if ($spo->status !== 'arrived') {
                $dateKey = $etaDate ?: 'unscheduled';
                if (!isset($arrivalsByDate[$dateKey])) {
                    $arrivalsByDate[$dateKey] = [
                        'date' => $etaDate,
                        'date_key' => $dateKey,
                        'spo_count' => 0,
                        'line_count' => 0,
                        'total_qty' => 0,
                        'total_grams' => 0.0,
                        'suppliers' => [],
                    ];
                }
                $arrivalsByDate[$dateKey]['spo_count']++;
                $arrivalsByDate[$dateKey]['line_count'] += (int) ($spo->lines_count ?? 0);
                $arrivalsByDate[$dateKey]['total_qty'] += $spoQty;
                $arrivalsByDate[$dateKey]['total_grams'] = round($arrivalsByDate[$dateKey]['total_grams'] + $spoGrams, 3);
                if ($spo->supplier?->name && !in_array($spo->supplier->name, $arrivalsByDate[$dateKey]['suppliers'], true)) {
                    $arrivalsByDate[$dateKey]['suppliers'][] = $spo->supplier->name;
                }
            }
        }

        $estimatedArrivalsByDate = collect($arrivalsByDate)
            ->sortBy(fn ($item) => $item['date'] ? "0_{$item['date']}" : '1_unscheduled')
            ->values();

        $rawTab = (string) $request->query('tab', 'issued');
        $tab = in_array($rawTab, ['issued', 'list', 'form'], true) ? $rawTab : 'issued';
        $prefillSupplierId = $request->query('supplier_id') ? (string) ((int) $request->query('supplier_id')) : '';
        $prefillSpo = trim((string) $request->query('spo', ''));
        $prefillSpoIds = [];
        if ($request->filled('spo_ids')) {
            $rawIds = $request->query('spo_ids');
            $parts = is_array($rawIds) ? $rawIds : explode(',', (string) $rawIds);
            foreach ($parts as $p) {
                $id = (int) trim((string) $p);
                if ($id > 0) {
                    $prefillSpoIds[] = $id;
                }
            }
        }
        if ($request->filled('spo_id')) {
            $singleId = (int) $request->query('spo_id');
            if ($singleId > 0) {
                $prefillSpoIds[] = $singleId;
            }
        }
        $prefillSpoIds = array_values(array_unique($prefillSpoIds));
        $prefillLines = [];

        if (!empty($prefillSpoIds)) {
            $spos = SupplierPurchaseOrder::query()
                ->whereIn('id', $prefillSpoIds)
                ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'arrived'))
                ->with([
                    'lines' => fn ($q) => $q->where(fn ($sub) => $sub->whereNull('line_status')->orWhereNotIn('line_status', ['closed', 'canceled'])),
                    'lines.product:id,odoo_reference,product_name,item_name,length,image_path,details,category,gold_type',
                ])
                ->orderBy('id')
                ->get();

            $prefillSpoIds = $spos->pluck('id')->map(fn ($id) => (int) $id)->values()->all();

            if ($spos->isNotEmpty()) {
                if ($prefillSupplierId === '') {
                    $firstSupplierId = $spos->pluck('supplier_id')->filter()->first();
                    if ($firstSupplierId) {
                        $prefillSupplierId = (string) $firstSupplierId;
                    }
                }
                if ($prefillSpo === '') {
                    $prefillSpo = $spos->pluck('spo_number')->filter()->implode(', ');
                }

                // Group SPO lines across all selected SPOs by (product_id, weight_min, weight_max)
                $grouped = [];
                foreach ($spos as $spo) {
                    foreach ($spo->lines as $ol) {
                        if (!$ol->product_id || !$ol->product) {
                            continue;
                        }
                        $orderedQty = (int) ($ol->ordered_qty ?? $ol->approved_qty ?? $ol->qty ?? 1);
                        $alreadyArrived = (int) ($ol->arrived_qty ?? 0);
                        $remainingToArrive = max(0, $orderedQty - $alreadyArrived);
                        $qtyToPrefill = $remainingToArrive > 0 ? $remainingToArrive : max(1, $orderedQty);

                        $wMin = $ol->weight_min !== null ? (float) $ol->weight_min : null;
                        $wMax = $ol->weight_max !== null ? (float) $ol->weight_max : null;
                        $groupKey = $ol->product_id . '|' . ($wMin ?? '') . '|' . ($wMax ?? '');

                        if (!isset($grouped[$groupKey])) {
                            $grouped[$groupKey] = [
                                'product_id' => $ol->product_id,
                                'product' => $ol->product->only([
                                    'id',
                                    'odoo_reference',
                                    'product_name',
                                    'item_name',
                                    'length',
                                    'image_path',
                                    'details',
                                    'category',
                                    'gold_type',
                                ]),
                                'weight_min' => $wMin !== null ? (string) $wMin : '',
                                'weight_max' => $wMax !== null ? (string) $wMax : '',
                                'arrived_qty' => 0,
                                'return_qty' => 0,
                                'note' => '',
                            ];
                        }
                        $grouped[$groupKey]['arrived_qty'] += $qtyToPrefill;
                    }
                }

                $prefillLines = array_values($grouped);
            }
        }

        $openSpos = SupplierPurchaseOrder::query()
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'arrived'))
            ->with('supplier:id,name')
            ->latest('ordered_at')
            ->limit(200)
            ->get()
            ->map(fn (SupplierPurchaseOrder $spo) => [
                'id' => $spo->id,
                'spo_number' => $spo->spo_number,
                'supplier_id' => $spo->supplier_id,
                'supplier_name' => $spo->supplier?->name ?? '-',
                'status' => $spo->status ?? 'ordered',
                'total_qty' => (int) ($spo->total_qty ?? 0),
                'total_grams' => (float) ($spo->total_grams ?? 0),
                'ordered_date' => $spo->ordered_at?->format('Y-m-d'),
            ])
            ->values();

        return Inertia::render('Orders/ArrivalList', [
            'issuedSpos' => $issuedSpos,
            'openSpos' => $openSpos,
            'estimatedArrivalsByDate' => $estimatedArrivalsByDate,
            'orderedSummary' => [
                'spo_count' => $issuedSpos->count(),
                'total_qty' => $orderedTotalQty,
                'total_grams' => $orderedTotalGrams,
            ],
            'arrivalLines' => $arrivalLines,
            'suppliers' => Supplier::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
            'locations' => Location::orderBy('name')->get(['id', 'name']),
            'products' => Product::pickupList(250),
            'productFilterOptions' => Product::filterOptions(),
            'defaults' => [
                'arrival_date' => now()->toDateString(),
                'received_branch_id' => $user?->branch_id ? (string) $user->branch_id : '',
                'received_location_id' => $user?->location_id ? (string) $user->location_id : '',
                'supplier_id' => $prefillSupplierId,
                'remark' => $prefillSpo !== '' ? "SPO: {$prefillSpo}" : '',
                'spo_number' => $prefillSpo,
                'spo_ids' => $prefillSpoIds,
                'lines' => $prefillLines,
            ],
            'filters' => [
                'search' => $search,
                'tab' => $tab,
            ],
        ]);
    }

    /**
     * A4 Order Slip template page for an Issued Supplier Purchase Order.
     */
    public function showSpoSlip(Request $request, SupplierPurchaseOrder $spo): Response
    {
        $spo->load([
            'supplier:id,name',
            'createdBy:id,name',
            'lines.order.branch:id,name',
            'lines.product:id,odoo_reference,product_name,item_name,gold_type,category,length,image_path',
            'lines.approvedOrder.supplierProduct:id,detail,lead_time_days,youktwat,laukkha',
        ]);

        $resolvedEta = $spo->expected_arrival_date
            ? Carbon::parse($spo->expected_arrival_date)->toDateString()
            : null;

        if (!$resolvedEta && $spo->lines->isNotEmpty()) {
            $maxLineEta = null;
            foreach ($spo->lines as $line) {
                $lineEta = $line->approvedOrder?->expected_arrival_date
                    ? Carbon::parse($line->approvedOrder->expected_arrival_date)
                    : null;
                if (!$lineEta && $spo->ordered_at && $line->approvedOrder?->supplierProduct?->lead_time_days !== null) {
                    $lineEta = Carbon::parse($spo->ordered_at)
                        ->startOfDay()
                        ->addDays(max(0, (int) $line->approvedOrder->supplierProduct->lead_time_days));
                }
                if ($lineEta && (!$maxLineEta || $lineEta->gt($maxLineEta))) {
                    $maxLineEta = $lineEta;
                }
            }
            $resolvedEta = $maxLineEta?->toDateString();
        }

        $lines = $spo->lines->map(function (OrderLine $line) {
            $orderedQty = (int) ($line->ordered_qty ?? $line->effectiveQty());
            $wMin = $line->weight_min !== null ? (float) $line->weight_min : null;
            $wMax = $line->weight_max !== null ? (float) $line->weight_max : null;
            $avgWeight = (($wMin ?? 0.0) + ($wMax ?? $wMin ?? 0.0)) / 2.0;

            return [
                'id' => $line->id,
                'order_id' => $line->order_id,
                'order_number' => $line->order?->order_number ?: "Order #{$line->order_id}",
                'branch_name' => $line->order?->branch?->name ?? '-',
                'product_id' => $line->product_id,
                'odoo_reference' => $line->odoo_reference_snapshot ?? $line->product?->odoo_reference,
                'product_name' => $line->product_name_snapshot ?? $line->product?->product_name ?? 'Product',
                'item_name' => $line->product?->item_name,
                'gold_type' => $line->product?->gold_type,
                'category' => $line->product?->category,
                'length' => $line->product?->length,
                'product_detail' => $line->product_detail,
                'supplier_detail' => $line->approvedOrder?->supplierProduct?->detail,
                'weight_min' => $wMin,
                'weight_max' => $wMax,
                'size_min' => $line->size_min,
                'size_max' => $line->size_max,
                'ordered_qty' => $orderedQty,
                'arrived_qty' => (int) ($line->arrived_qty ?? 0),
                'return_qty' => (int) ($line->return_qty ?? 0),
                'est_grams' => round($avgWeight * $orderedQty, 3),
                'expected_arrival_date' => $line->approvedOrder?->expected_arrival_date
                    ? Carbon::parse($line->approvedOrder->expected_arrival_date)->toDateString()
                    : null,
                'note' => $line->note,
                'line_status' => $line->line_status ?? 'ordered',
            ];
        })->values();

        return Inertia::render('Orders/SupplierOrderSlip', [
            'spo' => [
                'id' => $spo->id,
                'spo_number' => $spo->spo_number,
                'status' => $spo->status,
                'ordered_at' => $spo->ordered_at?->toIso8601String(),
                'ordered_date' => $spo->ordered_at?->format('Y-m-d'),
                'expected_arrival_date' => $resolvedEta,
                'total_qty' => (int) ($spo->total_qty ?? $lines->sum('ordered_qty')),
                'total_grams' => (float) ($spo->total_grams ?? $lines->sum('est_grams')),
                'note' => $spo->note,
                'supplier' => $spo->supplier?->only(['id', 'name']),
                'created_by' => $spo->createdBy?->only(['id', 'name']),
            ],
            'lines' => $lines,
        ]);
    }

    /**
     * A4 Arrival Slip template page for a recorded Product Arrival.
     */
    public function showArrivalSlip(Request $request, ProductArrival $arrival): Response
    {
        $arrival->load([
            'supplier:id,name',
            'receivedBranch:id,name',
            'receivedLocation:id,name',
            'createdBy:id,name',
            'supplierPurchaseOrders:id,spo_number,status',
            'lines.product:id,odoo_reference,product_name,item_name,gold_type,category,length,image_path',
            'lines.mappings.order:id,order_number,branch_id,status_id',
            'lines.mappings.order.branch:id,name',
            'lines.mappings.order.status:id,name',
        ]);

        $lines = $arrival->lines->map(function (ProductArrivalLine $line) {
            $arrivedQty = (int) $line->arrived_qty;
            $returnQty = (int) $line->return_qty;
            $mappedQty = (int) $line->mapped_qty;
            $wMin = $line->weight_min !== null ? (float) $line->weight_min : null;
            $wMax = $line->weight_max !== null ? (float) $line->weight_max : null;
            $avgWeight = (($wMin ?? 0.0) + ($wMax ?? $wMin ?? 0.0)) / 2.0;

            return [
                'id' => $line->id,
                'product_id' => $line->product_id,
                'odoo_reference' => $line->product?->odoo_reference,
                'product_name' => $line->product?->product_name ?? 'Product',
                'item_name' => $line->product?->item_name,
                'gold_type' => $line->product?->gold_type,
                'category' => $line->product?->category,
                'length' => $line->product?->length,
                'weight_min' => $wMin,
                'weight_max' => $wMax,
                'arrived_qty' => $arrivedQty,
                'return_qty' => $returnQty,
                'mapped_qty' => $mappedQty,
                'remaining_qty' => max(0, $arrivedQty - $mappedQty),
                'est_grams' => round($avgWeight * $arrivedQty, 3),
                'note' => $line->note,
                'mappings' => $line->mappings->map(fn (ProductArrivalOrderMapping $m) => [
                    'id' => $m->id,
                    'order_id' => $m->order_id,
                    'order_number' => $m->order?->order_number ?: "Order #{$m->order_id}",
                    'branch_name' => $m->order?->branch?->name ?? '-',
                    'order_status_name' => $m->order?->status?->name ?? '-',
                    'mapped_qty' => (int) $m->mapped_qty,
                ])->values()->all(),
            ];
        })->values();

        return Inertia::render('Orders/ArrivalSlip', [
            'arrival' => [
                'id' => $arrival->id,
                'arrival_number' => $arrival->arrival_number ?: "ARR-#{$arrival->id}",
                'arrival_date' => $arrival->arrival_date?->format('Y-m-d'),
                'remark' => $arrival->remark,
                'supplier' => $arrival->supplier?->only(['id', 'name']),
                'received_branch' => $arrival->receivedBranch?->only(['id', 'name']),
                'received_location' => $arrival->receivedLocation?->only(['id', 'name']),
                'created_by' => $arrival->createdBy?->only(['id', 'name']),
                'supplier_purchase_orders' => $arrival->supplierPurchaseOrders
                    ->map(fn (SupplierPurchaseOrder $spo) => [
                        'id' => $spo->id,
                        'spo_number' => $spo->spo_number,
                        'status' => $spo->status,
                        'is_fully_closed' => (bool) ($spo->pivot?->is_fully_closed ?? false),
                    ])
                    ->values()
                    ->all(),
            ],
            'lines' => $lines,
        ]);
    }

    /**
     * Store a new Product Arrival form with one or more product lines.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'arrival_date' => ['required', 'date'],
            'received_branch_id' => ['required', 'integer', 'exists:branches,id'],
            'received_location_id' => ['required', 'integer', 'exists:locations,id'],
            'remark' => ['nullable', 'string', 'max:2000'],
            'supplier_purchase_order_ids' => ['nullable', 'array'],
            'supplier_purchase_order_ids.*' => ['integer', 'exists:supplier_purchase_orders,id'],
            'close_spo_ids' => ['nullable', 'array'],
            'close_spo_ids.*' => ['integer', 'exists:supplier_purchase_orders,id'],
            'fully_close_spos' => ['nullable', 'boolean'],
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.product_id' => ['required', 'integer', 'exists:products,id'],
            'lines.*.weight_min' => ['nullable', 'numeric', 'min:0'],
            'lines.*.weight_max' => ['nullable', 'numeric', 'min:0'],
            'lines.*.arrived_qty' => ['required', 'integer', 'min:1'],
            'lines.*.return_qty' => ['nullable', 'integer', 'min:0'],
            'lines.*.note' => ['nullable', 'string', 'max:500'],
        ]);

        foreach ($validated['lines'] as $index => $lineInput) {
            $arrivedQty = (int) $lineInput['arrived_qty'];
            $returnQty = (int) ($lineInput['return_qty'] ?? 0);
            if ($returnQty > $arrivedQty) {
                return response()->json([
                    'message' => 'Line #' . ($index + 1) . ': Return Qty cannot exceed Arrived Qty.',
                ], 422);
            }
        }

        $linkedSpoIds = array_values(array_unique(array_map('intval', $validated['supplier_purchase_order_ids'] ?? [])));
        $closeSpoIds = array_key_exists('close_spo_ids', $validated)
            ? array_values(array_unique(array_map('intval', $validated['close_spo_ids'] ?? [])))
            : (!empty($validated['fully_close_spos']) ? $linkedSpoIds : []);

        if (!empty($linkedSpoIds)) {
            $alreadyClosed = SupplierPurchaseOrder::query()
                ->whereIn('id', $linkedSpoIds)
                ->where('status', 'arrived')
                ->pluck('spo_number')
                ->all();

            if (!empty($alreadyClosed)) {
                return response()->json([
                    'message' => 'Cannot reference fully closed Supplier PO(s): ' . implode(', ', $alreadyClosed) . '.',
                ], 422);
            }
        }

        $user = $request->user();
        $remark = trim((string) ($validated['remark'] ?? ''));

        $arrival = DB::transaction(function () use ($validated, $user, $remark, $linkedSpoIds, $closeSpoIds) {
            $arrival = ProductArrival::create([
                'arrival_number' => ProductArrival::generateArrivalNumber(),
                'supplier_id' => (int) $validated['supplier_id'],
                'arrival_date' => $validated['arrival_date'],
                'received_branch_id' => (int) $validated['received_branch_id'],
                'received_location_id' => (int) $validated['received_location_id'],
                'remark' => $remark !== '' ? $remark : null,
                'created_by_user_id' => $user?->id,
            ]);

            if (!empty($linkedSpoIds)) {
                $closeSet = array_flip($closeSpoIds);
                $pivotData = [];
                $spos = SupplierPurchaseOrder::query()
                    ->whereIn('id', $linkedSpoIds)
                    ->lockForUpdate()
                    ->get();

                foreach ($spos as $spo) {
                    $shouldClose = isset($closeSet[(int) $spo->id]);
                    $pivotData[$spo->id] = ['is_fully_closed' => $shouldClose];
                    if ($shouldClose) {
                        $spo->update(['status' => 'arrived']);
                    } elseif (($spo->status ?? 'ordered') === 'ordered') {
                        $spo->update(['status' => 'partial_arrived']);
                    }
                }

                $arrival->supplierPurchaseOrders()->sync($pivotData);
            }

            foreach ($validated['lines'] as $lineInput) {
                $arrivedQty = (int) $lineInput['arrived_qty'];
                $returnQty = (int) ($lineInput['return_qty'] ?? 0);
                $weightMin = isset($lineInput['weight_min']) && $lineInput['weight_min'] !== '' ? (float) $lineInput['weight_min'] : null;
                $weightMax = isset($lineInput['weight_max']) && $lineInput['weight_max'] !== '' ? (float) $lineInput['weight_max'] : null;

                $arrivalLine = ProductArrivalLine::create([
                    'product_arrival_id' => $arrival->id,
                    'product_id' => (int) $lineInput['product_id'],
                    'weight_min' => $weightMin,
                    'weight_max' => $weightMax,
                    'arrived_qty' => $arrivedQty,
                    'return_qty' => $returnQty,
                    'mapped_qty' => 0,
                    'note' => trim((string) ($lineInput['note'] ?? '')) ?: null,
                ]);

                if ($returnQty > 0) {
                    $avgWeight = ((float) ($weightMin ?? 0) + (float) ($weightMax ?? $weightMin ?? 0)) / 2;
                    ProductMovement::create([
                        'product_id' => $arrivalLine->product_id,
                        'product_arrival_line_id' => $arrivalLine->id,
                        'branch_id' => $arrival->received_branch_id,
                        'location_id' => $arrival->received_location_id,
                        'movement_type' => ProductMovement::TYPE_RETURNED,
                        'qty' => $returnQty,
                        'weight_min' => $weightMin,
                        'weight_max' => $weightMax,
                        'actual_weight_g' => round($avgWeight * $returnQty, 3),
                        'occurred_at' => $arrival->arrival_date ?? now(),
                        'user_id' => $user?->id,
                        'remark' => "Returned on {$arrival->arrival_number}" . ($remark !== '' ? " — {$remark}" : ''),
                    ]);
                }
            }

            return $arrival->load('lines');
        });

        return response()->json([
            'message' => "Recorded arrival {$arrival->arrival_number} with {$arrival->lines->count()} line(s).",
            'arrival' => $arrival,
        ], 201);
    }

    /**
     * Fetch eligible open Order Lines matching this arrival line's product for mapping.
     */
    public function eligibleOrderLines(Request $request, ProductArrivalLine $arrivalLine): JsonResponse
    {
        $arrivalLine->load(['arrival.receivedBranch:id,name', 'arrival.receivedLocation:id,name', 'product:id,odoo_reference,product_name,length']);

        $orderLines = OrderLine::query()
            ->where('product_id', $arrivalLine->product_id)
            ->where(fn ($q) => $q->whereNull('line_status')->orWhereNotIn('line_status', ['closed', 'canceled']))
            ->whereHas('order', fn ($q) => $q->whereNotIn('status_id', [7, 8])->where('is_scheduled', false))
            ->with([
                'order:id,order_number,branch_id,status_id,created_at',
                'order.branch:id,name',
                'order.status:id,name',
            ])
            ->orderByRaw('CASE WHEN (SELECT status_id FROM orders WHERE orders.id = order_lines.order_id) = 5 THEN 0 WHEN (SELECT status_id FROM orders WHERE orders.id = order_lines.order_id) = 6 THEN 1 ELSE 2 END')
            ->orderBy('order_id')
            ->orderBy('id')
            ->get()
            ->map(function (OrderLine $ol) {
                $targetQty = $ol->effectiveQty();
                $arrivedQty = (int) ($ol->arrived_qty ?? 0);
                $remainingNeeded = max(0, $targetQty - $arrivedQty);

                return [
                    'id' => $ol->id,
                    'order_id' => $ol->order_id,
                    'order_number' => $ol->order?->order_number ?: "Order #{$ol->order_id}",
                    'order_status_id' => (int) ($ol->order?->status_id ?? 0),
                    'order_status_name' => $ol->order?->status?->name ?? '-',
                    'order_created_at' => $ol->order?->created_at?->format('Y-m-d'),
                    'branch_id' => $ol->order?->branch_id,
                    'branch_name' => $ol->order?->branch?->name ?? '-',
                    'product_detail' => $ol->product_detail,
                    'weight_min' => $ol->weight_min !== null ? (float) $ol->weight_min : null,
                    'weight_max' => $ol->weight_max !== null ? (float) $ol->weight_max : null,
                    'target_qty' => $targetQty,
                    'arrived_qty' => $arrivedQty,
                    'remaining_needed' => $remainingNeeded,
                    'line_status' => $ol->line_status,
                ];
            })
            ->values();

        return response()->json([
            'arrival_line' => [
                'id' => $arrivalLine->id,
                'arrived_qty' => (int) $arrivalLine->arrived_qty,
                'mapped_qty' => (int) $arrivalLine->mapped_qty,
                'remaining_qty' => $arrivalLine->remaining_qty,
            ],
            'order_lines' => $orderLines,
        ]);
    }

    /**
     * Map a portion of an Arrival Line's quantity to a specific Order Line.
     * Strictly prevents mapped total from exceeding the arrival line's arrived_qty.
     */
    public function mapToOrderLine(Request $request, ProductArrivalLine $arrivalLine): JsonResponse
    {
        $validated = $request->validate([
            'order_line_id' => ['required', 'integer', 'exists:order_lines,id'],
            'mapped_qty' => ['required', 'integer', 'min:1'],
            'remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $user = $request->user();
        $qty = (int) $validated['mapped_qty'];
        $remark = trim((string) ($validated['remark'] ?? ''));

        $result = DB::transaction(function () use ($arrivalLine, $validated, $qty, $remark, $user) {
            /** @var ProductArrivalLine $lockedArrivalLine */
            $lockedArrivalLine = ProductArrivalLine::query()
                ->whereKey($arrivalLine->id)
                ->lockForUpdate()
                ->with(['arrival.receivedBranch:id,name', 'arrival.receivedLocation:id,name'])
                ->firstOrFail();

            $remaining = max(0, (int) $lockedArrivalLine->arrived_qty - (int) $lockedArrivalLine->mapped_qty);
            if ($qty > $remaining) {
                return [
                    'error' => "Cannot map {$qty} pcs. Only {$remaining} pcs remaining on this arrival line (Arrived: {$lockedArrivalLine->arrived_qty}, Mapped: {$lockedArrivalLine->mapped_qty}).",
                ];
            }

            /** @var OrderLine $orderLine */
            $orderLine = OrderLine::query()
                ->whereKey((int) $validated['order_line_id'])
                ->lockForUpdate()
                ->with(['order.todoReferences.todo.status'])
                ->firstOrFail();

            if ((int) $orderLine->product_id !== (int) $lockedArrivalLine->product_id) {
                return [
                    'error' => 'Selected order line does not match the arrival product.',
                ];
            }

            $order = $orderLine->order;
            if (!$order || in_array((int) $order->status_id, [7, 8], true) || in_array($orderLine->line_status, ['closed', 'canceled'], true)) {
                return [
                    'error' => 'Cannot map arrival to a closed or canceled order line.',
                ];
            }

            $arrival = $lockedArrivalLine->arrival;
            $arrivalNumber = $arrival?->arrival_number ?? "ARR-#{$lockedArrivalLine->product_arrival_id}";
            $locName = $arrival?->receivedLocation?->name ?? $arrival?->receivedBranch?->name ?? 'Warehouse';

            $mapping = ProductArrivalOrderMapping::create([
                'product_arrival_line_id' => $lockedArrivalLine->id,
                'order_id' => $order->id,
                'order_line_id' => $orderLine->id,
                'mapped_qty' => $qty,
                'mapped_by_user_id' => $user?->id,
                'remark' => $remark !== '' ? $remark : null,
            ]);

            $lockedArrivalLine->increment('mapped_qty', $qty);

            $oldArrived = (int) ($orderLine->arrived_qty ?? 0);
            $newArrived = $oldArrived + $qty;
            $nextLineStatus = in_array($orderLine->line_status, [null, '', 'ordered'], true)
                ? 'arrived'
                : $orderLine->line_status;

            $orderLine->update([
                'arrived_qty' => $newArrived,
                'line_status' => $nextLineStatus,
            ]);

            OrderLineQtyHistory::create([
                'order_line_id' => $orderLine->id,
                'stage' => 'arrived',
                'old_qty' => $oldArrived,
                'new_qty' => $newArrived,
                'diff_qty' => $qty,
                'changed_by_user_id' => $user?->id,
                'remark' => "Mapped {$qty} pcs from {$arrivalNumber} ({$locName})" . ($remark !== '' ? " — {$remark}" : ''),
            ]);

            $avgWeight = ((float) ($lockedArrivalLine->weight_min ?? $orderLine->weight_min ?? 0)
                + (float) ($lockedArrivalLine->weight_max ?? $orderLine->weight_max ?? 0)) / 2;

            ProductMovement::create([
                'product_id' => $lockedArrivalLine->product_id,
                'order_id' => $order->id,
                'order_line_id' => $orderLine->id,
                'product_arrival_line_id' => $lockedArrivalLine->id,
                'branch_id' => $arrival?->received_branch_id ?? $order->branch_id,
                'department_id' => $order->department_id,
                'location_id' => $arrival?->received_location_id,
                'movement_type' => ProductMovement::TYPE_ARRIVED,
                'qty' => $qty,
                'weight_min' => $lockedArrivalLine->weight_min ?? $orderLine->weight_min,
                'weight_max' => $lockedArrivalLine->weight_max ?? $orderLine->weight_max,
                'actual_weight_g' => round($avgWeight * $qty, 3),
                'occurred_at' => $arrival?->arrival_date ?? now(),
                'user_id' => $user?->id,
                'remark' => "Arrived at {$locName} via {$arrivalNumber} (mapped to " . ($order->order_number ?: "Order #{$order->id}") . ')' . ($remark !== '' ? " — {$remark}" : ''),
            ]);

            // Auto-transition Order 5 -> 6 when all lines have arrived and no open Todo blocks it
            $order->load('lines');
            if ((int) $order->status_id === 5) {
                $allArrived = $order->lines->every(
                    fn (OrderLine $l) => in_array($l->line_status, ['arrived', 'closed', 'canceled'], true) || (int) $l->arrived_qty > 0
                );
                if ($allArrived) {
                    $hasOpenTodo = $order->todoReferences
                        ->pluck('todo')
                        ->contains(fn ($t) => $t && !$t->isClosed());

                    if (!$hasOpenTodo) {
                        $order->update(['status_id' => 6]);
                        OrderHistory::create([
                            'order_id' => $order->id,
                            'user_id' => $user?->id,
                            'status_id' => 6,
                            'content' => "All lines arrived (mapped from {$arrivalNumber} at {$locName}).",
                        ]);
                        $this->ruleEngine->triggerForModel(
                            $order->fresh(),
                            'state_change',
                            ['from_status_id' => 5, 'to_status_id' => 6, 'status_id' => 6],
                            $user
                        );
                    }
                }
            }

            return [
                'mapping' => $mapping,
                'order_number' => $order->order_number ?: "Order #{$order->id}",
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['message' => $result['error']], 422);
        }

        return response()->json([
            'message' => "Mapped {$qty} pcs to {$result['order_number']}.",
            'mapping' => $result['mapping'],
        ]);
    }

    /**
     * Remove an un-transferred mapping and restore the arrival line's remaining qty.
     */
    public function unmap(Request $request, ProductArrivalOrderMapping $mapping): JsonResponse
    {
        $user = $request->user();

        $result = DB::transaction(function () use ($mapping, $user) {
            /** @var ProductArrivalOrderMapping $lockedMapping */
            $lockedMapping = ProductArrivalOrderMapping::query()
                ->whereKey($mapping->id)
                ->lockForUpdate()
                ->with(['arrivalLine.arrival', 'order.status', 'orderLine'])
                ->firstOrFail();

            $isOrderClosed = (int) ($lockedMapping->order?->status_id ?? 0) === 7
                || strtolower((string) ($lockedMapping->order?->status?->name ?? '')) === 'closed'
                || $lockedMapping->orderLine?->line_status === 'closed';

            if ($lockedMapping->transferred_at !== null || $isOrderClosed) {
                return [
                    'error' => 'Cannot remove mapping after the order has been closed or transferred.',
                ];
            }

            $qty = (int) $lockedMapping->mapped_qty;
            $arrivalLine = ProductArrivalLine::query()
                ->whereKey($lockedMapping->product_arrival_line_id)
                ->lockForUpdate()
                ->first();

            if ($arrivalLine) {
                $arrivalLine->update([
                    'mapped_qty' => max(0, (int) $arrivalLine->mapped_qty - $qty),
                ]);
            }

            $orderLine = OrderLine::query()
                ->whereKey($lockedMapping->order_line_id)
                ->lockForUpdate()
                ->first();

            if ($orderLine) {
                $oldArrived = (int) ($orderLine->arrived_qty ?? 0);
                $newArrived = max(0, $oldArrived - $qty);
                $orderLine->update([
                    'arrived_qty' => $newArrived,
                    'line_status' => ($newArrived === 0 && $orderLine->line_status === 'arrived') ? 'ordered' : $orderLine->line_status,
                ]);

                OrderLineQtyHistory::create([
                    'order_line_id' => $orderLine->id,
                    'stage' => 'arrived',
                    'old_qty' => $oldArrived,
                    'new_qty' => $newArrived,
                    'diff_qty' => -$qty,
                    'changed_by_user_id' => $user?->id,
                    'remark' => 'Removed arrival mapping from ' . ($lockedMapping->arrivalLine?->arrival?->arrival_number ?? 'Arrival'),
                ]);
            }

            $lockedMapping->delete();

            return ['ok' => true];
        });

        if (isset($result['error'])) {
            return response()->json(['message' => $result['error']], 422);
        }

        return response()->json(['message' => 'Arrival mapping removed.']);
    }
}
