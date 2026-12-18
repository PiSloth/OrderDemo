<?php

namespace App\Services\Notifications\Sources;

use App\Http\Controllers\Order\OrderDetailController;
use App\Models\Order;
use App\Models\Status;
use App\Models\User;
use App\Services\Notifications\Contracts\NotificationSourceInterface;
use App\Services\Notifications\DTOs\NotificationItem;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class OrderNotificationSource implements NotificationSourceInterface
{
    /**
     * Active actionable Order statuses (1..6).
     * Terminal statuses 7 (Closed) and 8 (Canceled) are excluded.
     *
     * @var array<int, array{
     *     category: string,
     *     label: string,
     *     event: string,
     *     action_label: string,
     *     next_status_id: int,
     *     workflow_url: string
     * }>
     */
    public const STATUS_CONFIG = [
        1 => [
            'category' => 'pending_confirm',
            'label' => 'Pending Confirmation',
            'event' => 'order_awaiting_confirmation',
            'action_label' => 'Confirm Order',
            'next_status_id' => 2,
            'workflow_url' => '/order/list?status_id=1',
        ],
        2 => [
            'category' => 'pending_request',
            'label' => 'Pending AGM Request',
            'event' => 'order_awaiting_request',
            'action_label' => 'Request to AGM',
            'next_status_id' => 3,
            'workflow_url' => '/order/list?status_id=2',
        ],
        3 => [
            'category' => 'pending_approval',
            'label' => 'Pending AGM Approval',
            'event' => 'order_awaiting_approval',
            'action_label' => 'Review & Approve',
            'next_status_id' => 4,
            'workflow_url' => '/order/approvals',
        ],
        4 => [
            'category' => 'pending_order',
            'label' => 'Pending Supplier Order',
            'event' => 'order_awaiting_supplier_order',
            'action_label' => 'Place Supplier Order',
            'next_status_id' => 5,
            'workflow_url' => '/order/purchases',
        ],
        5 => [
            'category' => 'pending_arrival',
            'label' => 'Pending Arrival',
            'event' => 'order_awaiting_arrival',
            'action_label' => 'Record Arrival',
            'next_status_id' => 6,
            'workflow_url' => '/order/arrivals',
        ],
        6 => [
            'category' => 'pending_close',
            'label' => 'Pending Counter Delivery',
            'event' => 'order_awaiting_close',
            'action_label' => 'Deliver & Close',
            'next_status_id' => 7,
            'workflow_url' => '/order/list?status_id=6',
        ],
    ];

    /**
     * Delay aging buckets measured from orders.created_at to now().
     * Ordered from most urgent to newest.
     *
     * @var array<string, array{key: string, label: string, short_label: string, priority: string}>
     */
    public const DELAY_BUCKETS = [
        'over_7_days' => [
            'key' => 'over_7_days',
            'label' => 'Over 7 days',
            'short_label' => '> 7d',
            'priority' => 'urgent',
        ],
        '3_to_7_days' => [
            'key' => '3_to_7_days',
            'label' => '3–7 days',
            'short_label' => '3–7d',
            'priority' => 'high',
        ],
        '1_to_3_days' => [
            'key' => '1_to_3_days',
            'label' => '1–3 days',
            'short_label' => '1–3d',
            'priority' => 'medium',
        ],
        'within_24h' => [
            'key' => 'within_24h',
            'label' => 'Within 24 hours',
            'short_label' => '< 24h',
            'priority' => 'normal',
        ],
    ];

    public function module(): string
    {
        return 'order';
    }

    public function label(): string
    {
        return 'Orders';
    }

    /**
     * Resolve the active status IDs the authenticated user is authorized to act on,
     * derived directly from OrderDetailController::STATE_PERMISSIONS.
     *
     * @return array<int, int>
     */
    public function authorizedStatusIds(User $user): array
    {
        if (method_exists($user, 'isSuperUser') && $user->isSuperUser()) {
            return array_keys(self::STATUS_CONFIG);
        }

        $allowed = [];
        foreach (self::STATUS_CONFIG as $statusId => $config) {
            $nextStatusId = $config['next_status_id'];
            $requiredPermission = OrderDetailController::STATE_PERMISSIONS[$nextStatusId] ?? null;

            if ($requiredPermission && $user->can($requiredPermission)) {
                $allowed[] = $statusId;
            }
        }

        return $allowed;
    }

    public function categories(User $user): array
    {
        $allowedStatusIds = $this->authorizedStatusIds($user);
        if (empty($allowedStatusIds)) {
            return [];
        }

        $statusNames = Status::whereIn('id', $allowedStatusIds)
            ->pluck('name', 'id');

        $result = [];
        foreach ($allowedStatusIds as $statusId) {
            $cfg = self::STATUS_CONFIG[$statusId];
            $result[] = [
                'key' => $cfg['category'],
                'label' => $cfg['label'],
                'status_id' => $statusId,
                'status_name' => (string) ($statusNames[$statusId] ?? $cfg['label']),
            ];
        }

        return $result;
    }

    public function getCounts(User $user, array $filters = []): array
    {
        $summary = $this->getSummary($user, $filters);

        $byCategory = [];
        foreach ($summary['statuses'] as $statusRow) {
            $byCategory[$statusRow['category']] = $statusRow['count'];
        }

        return [
            'total' => $summary['total'],
            'by_category' => $byCategory,
            'by_priority' => $summary['by_priority'],
        ];
    }

    /**
     * Build the Order Status x Delay Time aggregation directly in SQL.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function getSummary(User $user, array $filters = []): array
    {
        $now = now();
        $allowedStatusIds = $this->authorizedStatusIds($user);

        $emptyByPriority = [
            'urgent' => 0,
            'high' => 0,
            'medium' => 0,
            'normal' => 0,
        ];

        if (empty($allowedStatusIds)) {
            return [
                'module' => $this->module(),
                'label' => $this->label(),
                'total' => 0,
                'by_priority' => $emptyByPriority,
                'delay_buckets' => array_values(self::DELAY_BUCKETS),
                'statuses' => [],
            ];
        }

        $cutoffs = $this->delayCutoffs($now);
        $t7d = $cutoffs['7d']->toDateTimeString();
        $t3d = $cutoffs['3d']->toDateTimeString();
        $t24h = $cutoffs['24h']->toDateTimeString();

        $baseQuery = $this->baseAuthorizedQuery($allowedStatusIds, $filters, $now);

        $rows = (clone $baseQuery)
            ->select([
                'status_id',
                DB::raw('COUNT(*) as total_count'),
                DB::raw('SUM(CASE WHEN created_at <= ? THEN 1 ELSE 0 END) as over_7_days_count'),
                DB::raw('SUM(CASE WHEN created_at > ? AND created_at <= ? THEN 1 ELSE 0 END) as d3_to_7_count'),
                DB::raw('SUM(CASE WHEN created_at > ? AND created_at <= ? THEN 1 ELSE 0 END) as d1_to_3_count'),
                DB::raw('SUM(CASE WHEN created_at > ? OR created_at IS NULL THEN 1 ELSE 0 END) as within_24h_count'),
                DB::raw('MIN(created_at) as oldest_created_at'),
                DB::raw('MIN(CASE WHEN created_at <= ? THEN created_at END) as over_7_days_oldest'),
                DB::raw('MIN(CASE WHEN created_at > ? AND created_at <= ? THEN created_at END) as d3_to_7_oldest'),
                DB::raw('MIN(CASE WHEN created_at > ? AND created_at <= ? THEN created_at END) as d1_to_3_oldest'),
                DB::raw('MIN(CASE WHEN created_at > ? OR created_at IS NULL THEN created_at END) as within_24h_oldest'),
            ])
            ->addBinding([
                $t7d,
                $t7d, $t3d,
                $t3d, $t24h,
                $t24h,
                $t7d,
                $t7d, $t3d,
                $t3d, $t24h,
                $t24h,
            ], 'select')
            ->groupBy('status_id')
            ->get();

        $statusNames = Status::whereIn('id', $allowedStatusIds)
            ->pluck('name', 'id');

        // Index SQL results by status_id -> delay_bucket
        $matrix = [];
        $oldestByStatus = [];
        foreach ($rows as $row) {
            $sid = (int) $row->status_id;

            $matrix[$sid] = [
                'over_7_days' => [
                    'count' => (int) $row->over_7_days_count,
                    'oldest_created_at' => $row->over_7_days_oldest
                        ? Carbon::parse($row->over_7_days_oldest)->toIso8601String()
                        : null,
                ],
                '3_to_7_days' => [
                    'count' => (int) $row->d3_to_7_count,
                    'oldest_created_at' => $row->d3_to_7_oldest
                        ? Carbon::parse($row->d3_to_7_oldest)->toIso8601String()
                        : null,
                ],
                '1_to_3_days' => [
                    'count' => (int) $row->d1_to_3_count,
                    'oldest_created_at' => $row->d1_to_3_oldest
                        ? Carbon::parse($row->d1_to_3_oldest)->toIso8601String()
                        : null,
                ],
                'within_24h' => [
                    'count' => (int) $row->within_24h_count,
                    'oldest_created_at' => $row->within_24h_oldest
                        ? Carbon::parse($row->within_24h_oldest)->toIso8601String()
                        : null,
                ],
            ];

            if ($row->oldest_created_at) {
                $oldestByStatus[$sid] = Carbon::parse($row->oldest_created_at);
            }
        }

        $total = 0;
        $byPriority = $emptyByPriority;
        $statuses = [];

        foreach ($allowedStatusIds as $statusId) {
            $cfg = self::STATUS_CONFIG[$statusId];
            $statusTotal = 0;
            $groups = [];

            foreach (self::DELAY_BUCKETS as $bucketKey => $bucketMeta) {
                $bucketCount = $matrix[$statusId][$bucketKey]['count'] ?? 0;
                $statusTotal += $bucketCount;
                $byPriority[$bucketMeta['priority']] += $bucketCount;

                $groups[] = [
                    'key' => $bucketKey,
                    'label' => $bucketMeta['label'],
                    'short_label' => $bucketMeta['short_label'],
                    'priority' => $bucketMeta['priority'],
                    'count' => $bucketCount,
                    'oldest_created_at' => $matrix[$statusId][$bucketKey]['oldest_created_at'] ?? null,
                    'action_url' => $this->buildDelayGroupUrl($statusId, $bucketKey, $now),
                ];
            }

            $total += $statusTotal;

            $statuses[] = [
                'status_id' => $statusId,
                'status_name' => (string) ($statusNames[$statusId] ?? $cfg['label']),
                'category' => $cfg['category'],
                'label' => $cfg['label'],
                'action_label' => $cfg['action_label'],
                'workflow_url' => $cfg['workflow_url'],
                'list_url' => '/order/list?status_id=' . $statusId,
                'count' => $statusTotal,
                'oldest_created_at' => isset($oldestByStatus[$statusId])
                    ? $oldestByStatus[$statusId]->toIso8601String()
                    : null,
                'delay_groups' => $groups,
            ];
        }

        return [
            'module' => $this->module(),
            'label' => $this->label(),
            'total' => $total,
            'by_priority' => $byPriority,
            'delay_buckets' => array_values(self::DELAY_BUCKETS),
            'statuses' => $statuses,
        ];
    }

    /**
     * Fetch database-paginated NotificationItem DTOs for actionable orders.
     *
     * @param  array<string, mixed>  $filters
     * @return array{items: array<int, NotificationItem>, total: int}
     */
    public function getFeed(User $user, array $filters = []): array
    {
        $now = now();
        $allowedStatusIds = $this->authorizedStatusIds($user);

        if (empty($allowedStatusIds)) {
            return ['items' => [], 'total' => 0];
        }

        $query = $this->baseAuthorizedQuery($allowedStatusIds, $filters, $now);

        $total = (clone $query)->count();
        if ($total === 0) {
            return ['items' => [], 'total' => 0];
        }

        $page = max(1, (int) ($filters['page'] ?? 1));
        $perPage = max(1, min(100, (int) ($filters['per_page'] ?? 20)));
        $sort = (string) ($filters['sort'] ?? 'oldest');

        if ($sort === 'newest') {
            $query->orderByDesc('created_at')->orderByDesc('id');
        } else {
            // Default: oldest (most delayed) first so urgent orders surface at top
            $query->orderBy('created_at', 'asc')->orderBy('id', 'asc');
        }

        $orders = $query
            ->with([
                'user:id,name',
                'branch:id,name',
                'department:id,name',
                'status:id,name',
                'priority:id,name',
            ])
            ->offset(($page - 1) * $perPage)
            ->limit($perPage)
            ->get([
                'id',
                'order_number',
                'user_id',
                'branch_id',
                'department_id',
                'status_id',
                'priority_id',
                'qty',
                'detail',
                'created_at',
            ]);

        $items = $orders->map(fn (Order $order) => $this->toNotificationItem($order, $now))->all();

        return [
            'items' => $items,
            'total' => $total,
        ];
    }

    /**
     * Base database query scoped strictly to authorized, active, non-terminal orders
     * with unified filters applied in SQL.
     *
     * @param  array<int, int>  $allowedStatusIds
     * @param  array<string, mixed>  $filters
     */
    protected function baseAuthorizedQuery(array $allowedStatusIds, array $filters, Carbon $now): Builder
    {
        $query = Order::query()
            ->activeOrders()
            ->whereIn('status_id', $allowedStatusIds);

        // Filter by category key (e.g. pending_approval)
        $category = isset($filters['category']) ? trim((string) $filters['category']) : '';
        if ($category !== '') {
            $matchedStatusId = $this->statusIdForCategory($category);
            if ($matchedStatusId === null || !in_array($matchedStatusId, $allowedStatusIds, true)) {
                return $query->whereRaw('1 = 0');
            }
            $query->where('status_id', $matchedStatusId);
        }

        // Filter by explicit status_id
        if (!empty($filters['status_id'])) {
            $sid = (int) $filters['status_id'];
            if (!in_array($sid, $allowedStatusIds, true)) {
                return $query->whereRaw('1 = 0');
            }
            $query->where('status_id', $sid);
        }

        // Filter by delay_bucket or priority (which maps 1-to-1 to delay_bucket)
        $delayBucket = isset($filters['delay_bucket']) ? trim((string) $filters['delay_bucket']) : '';
        $priority = isset($filters['priority']) ? trim((string) $filters['priority']) : '';

        if ($delayBucket === '' && $priority !== '') {
            $delayBucket = $this->delayBucketForPriority($priority) ?? '';
            if ($delayBucket === '') {
                return $query->whereRaw('1 = 0');
            }
        }

        if ($delayBucket !== '') {
            $this->applyDelayBucketFilter($query, $delayBucket, $now);
        }

        if (!empty($filters['branch_id'])) {
            $query->where('branch_id', (int) $filters['branch_id']);
        }

        $search = isset($filters['search']) ? trim((string) $filters['search']) : '';
        if ($search !== '') {
            $query->where(function (Builder $sub) use ($search) {
                if (is_numeric($search)) {
                    $sub->orWhere('id', (int) $search);
                }
                $sub->orWhere('order_number', 'like', "%{$search}%")
                    ->orWhere('detail', 'like', "%{$search}%")
                    ->orWhere('note', 'like', "%{$search}%");
            });
        }

        return $query;
    }

    protected function applyDelayBucketFilter(Builder $query, string $bucketKey, Carbon $now): void
    {
        $cutoffs = $this->delayCutoffs($now);

        match ($bucketKey) {
            'over_7_days' => $query->where('created_at', '<=', $cutoffs['7d']),
            '3_to_7_days' => $query->where('created_at', '>', $cutoffs['7d'])
                ->where('created_at', '<=', $cutoffs['3d']),
            '1_to_3_days' => $query->where('created_at', '>', $cutoffs['3d'])
                ->where('created_at', '<=', $cutoffs['24h']),
            'within_24h' => $query->where(function (Builder $q) use ($cutoffs) {
                $q->where('created_at', '>', $cutoffs['24h'])
                    ->orWhereNull('created_at');
            }),
            default => $query->whereRaw('1 = 0'),
        };
    }

    /**
     * @return array{24h: Carbon, 3d: Carbon, 7d: Carbon}
     */
    protected function delayCutoffs(Carbon $now): array
    {
        return [
            '24h' => $now->copy()->subHours(24),
            '3d' => $now->copy()->subDays(3),
            '7d' => $now->copy()->subDays(7),
        ];
    }

    protected function resolveDelayBucket(?Carbon $createdAt, Carbon $now): string
    {
        if (!$createdAt) {
            return 'within_24h';
        }

        $cutoffs = $this->delayCutoffs($now);

        if ($createdAt->lte($cutoffs['7d'])) {
            return 'over_7_days';
        }
        if ($createdAt->lte($cutoffs['3d'])) {
            return '3_to_7_days';
        }
        if ($createdAt->lte($cutoffs['24h'])) {
            return '1_to_3_days';
        }

        return 'within_24h';
    }

    protected function statusIdForCategory(string $category): ?int
    {
        foreach (self::STATUS_CONFIG as $statusId => $cfg) {
            if ($cfg['category'] === $category) {
                return $statusId;
            }
        }

        return null;
    }

    protected function delayBucketForPriority(string $priority): ?string
    {
        foreach (self::DELAY_BUCKETS as $key => $meta) {
            if ($meta['priority'] === $priority) {
                return $key;
            }
        }

        return null;
    }

    /**
     * Build the deep-link URL to the related Order list view pre-filtered by status_id and delay date range.
     */
    public function buildDelayGroupUrl(int $statusId, string $bucketKey, Carbon $now): string
    {
        $params = [
            'status_id' => $statusId,
            'scheduled' => 'active',
        ];

        $cutoffs = $this->delayCutoffs($now);

        switch ($bucketKey) {
            case 'within_24h':
                $params['date_from'] = $cutoffs['24h']->toDateString();
                $params['date_to'] = $now->toDateString();
                break;
            case '1_to_3_days':
                $params['date_from'] = $cutoffs['3d']->toDateString();
                $params['date_to'] = $cutoffs['24h']->toDateString();
                break;
            case '3_to_7_days':
                $params['date_from'] = $cutoffs['7d']->toDateString();
                $params['date_to'] = $cutoffs['3d']->toDateString();
                break;
            case 'over_7_days':
                $params['date_to'] = $cutoffs['7d']->toDateString();
                break;
        }

        return '/order/list?' . http_build_query($params);
    }

    protected function toNotificationItem(Order $order, Carbon $now): NotificationItem
    {
        $statusId = (int) $order->status_id;
        $cfg = self::STATUS_CONFIG[$statusId];
        $createdAt = $order->created_at ? Carbon::parse($order->created_at) : $now;
        $bucketKey = $this->resolveDelayBucket($createdAt, $now);
        $bucketMeta = self::DELAY_BUCKETS[$bucketKey];

        $orderRef = $order->order_number ?: ("Order #{$order->id}");
        $statusName = $order->status?->name ?? $cfg['label'];
        $branchLabel = $order->branch?->name;

        $message = $branchLabel
            ? "{$orderRef} ({$branchLabel}) has been in \"{$statusName}\" for {$createdAt->diffForHumans($now, ['parts' => 2, 'syntax' => Carbon::DIFF_ABSOLUTE])}."
            : "{$orderRef} has been in \"{$statusName}\" for {$createdAt->diffForHumans($now, ['parts' => 2, 'syntax' => Carbon::DIFF_ABSOLUTE])}.";

        return new NotificationItem(
            id: "order:{$order->id}:status:{$statusId}",
            module: $this->module(),
            category: $cfg['category'],
            event: $cfg['event'],
            title: "{$cfg['label']} — {$orderRef}",
            message: $message,
            priority: $bucketMeta['priority'],
            actor: $order->user ? [
                'id' => (int) $order->user->id,
                'name' => (string) $order->user->name,
            ] : null,
            subject: [
                'type' => 'order',
                'id' => (int) $order->id,
                'order_number' => $order->order_number,
                'status_id' => $statusId,
                'status_name' => $statusName,
                'branch_name' => $branchLabel,
                'department_name' => $order->department?->name,
                'delay_bucket' => $bucketKey,
                'delay_label' => $bucketMeta['label'],
                'action_label' => $cfg['action_label'],
            ],
            actionUrl: "/order/orders/{$order->id}",
            createdAt: $createdAt->toIso8601String(),
            isActionable: true,
        );
    }
}
