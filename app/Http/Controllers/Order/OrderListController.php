<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Order;
use App\Models\Status;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class OrderListController extends Controller
{
    public function index(Request $request): Response
    {
        $filters = [
            'search' => trim((string) $request->query('search', '')),
            'status_id' => $request->query('status_id', ''),
            'department_id' => $request->query('department_id', ''),
            'branch_id' => $request->query('branch_id', ''),
            'scheduled' => $request->query('scheduled', 'active'), // active | scheduled | all
            'date_from' => $request->query('date_from', ''),
            'date_to' => $request->query('date_to', ''),
            'per_page' => max(10, min(100, (int) $request->query('per_page', 20))),
        ];

        $query = Order::query()
            ->with([
                'user:id,name',
                'branch:id,name',
                'department:id,name',
                'status:id,name',
                'priority:id,name,color',
                'lines:id,order_id,product_id,line_status,odoo_reference_snapshot,product_name_snapshot,weight_min,weight_max,requested_qty,confirmed_qty,approved_qty,qty,arrived_qty,return_qty,closed_qty',
            ])
            ->withCount('lines');

        if ($filters['scheduled'] === 'scheduled') {
            $query->scheduledOrders();
        } elseif ($filters['scheduled'] !== 'all') {
            $query->activeOrders();
        }

        if ($filters['status_id'] !== '' && $filters['status_id'] !== null) {
            $query->where('status_id', (int) $filters['status_id']);
        }
        if ($filters['department_id'] !== '' && $filters['department_id'] !== null) {
            $query->where('department_id', (int) $filters['department_id']);
        }
        if ($filters['branch_id'] !== '' && $filters['branch_id'] !== null) {
            $query->where('branch_id', (int) $filters['branch_id']);
        }
        if ($filters['date_from'] !== '') {
            $query->whereDate('created_at', '>=', $filters['date_from']);
        }
        if ($filters['date_to'] !== '') {
            $query->whereDate('created_at', '<=', $filters['date_to']);
        }
        if ($filters['search'] !== '') {
            $s = $filters['search'];
            $query->where(function ($q) use ($s) {
                if (is_numeric($s)) {
                    $q->orWhere('id', (int) $s);
                }
                $q->orWhere('order_number', 'like', "%{$s}%")
                    ->orWhere('note', 'like', "%{$s}%")
                    ->orWhere('validator_remark', 'like', "%{$s}%")
                    ->orWhereHas('lines', function ($lq) use ($s) {
                        $lq->where('odoo_reference_snapshot', 'like', "%{$s}%")
                            ->orWhere('product_name_snapshot', 'like', "%{$s}%");
                    });
            });
        }

        $paginator = $query->orderByDesc('id')->paginate($filters['per_page'])->withQueryString();

        $rows = $paginator->getCollection()->map(function (Order $order) {
            $firstLine = $order->lines->first();
            $productLabel = $firstLine
                ? (($firstLine->odoo_reference_snapshot ? "[{$firstLine->odoo_reference_snapshot}] " : '') . ($firstLine->product_name_snapshot ?: 'Product'))
                : ($order->detail ?: 'Legacy Order');
            if ($order->lines->count() > 1) {
                $productLabel .= ' +' . ($order->lines->count() - 1) . ' more';
            }

            $activeLines = $order->lines->filter(fn ($l) => $l->line_status !== 'canceled');
            $activeCount = $activeLines->count();
            $requestedCount = $activeLines->filter(
                fn ($l) => in_array($l->line_status, ['requested', 'approved', 'ordered', 'arrived', 'closed'], true)
            )->count();
            $isPartialRequest = (int) $order->status_id === 2 && $requestedCount > 0 && $requestedCount < $activeCount;

            return [
                'id' => $order->id,
                'order_number' => $order->order_number,
                'product_summary' => $productLabel,
                'lines_count' => $order->lines_count ?: 1,
                'branch_name' => $order->branch?->name ?? '-',
                'department_name' => $order->department?->name ?? '-',
                'requester_name' => $order->user?->name ?? '-',
                'status_id' => (int) $order->status_id,
                'status_name' => $isPartialRequest ? 'Partial Request' : ($order->status?->name ?? "Status #{$order->status_id}"),
                'is_partial_request' => $isPartialRequest,
                'requested_lines_count' => $requestedCount,
                'active_lines_count' => $activeCount,
                'priority_name' => $order->priority?->name ?? '-',
                'total_qty' => $order->lines->isNotEmpty()
                    ? (int) $order->lines->sum(fn ($l) => $l->effectiveQty())
                    : (int) $order->qty,
                'estimated_grams' => $order->totalEstimatedGrams(),
                'is_scheduled' => (bool) $order->is_scheduled,
                'scheduled_for' => $order->scheduled_for?->format('Y-m-d'),
                'validator_remark' => $order->validator_remark,
                'created_at' => $order->created_at?->format('Y-m-d H:i'),
            ];
        })->values();

        $pageGrams = round((float) $rows->sum('estimated_grams'), 3);

        return Inertia::render('Orders/OrderList', [
            'orders' => $rows,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            'summary' => [
                'page_grams' => $pageGrams,
                'total_orders' => $paginator->total(),
            ],
            'filters' => $filters,
            'statuses' => Status::orderBy('id')->get(['id', 'name']),
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
        ]);
    }
}
