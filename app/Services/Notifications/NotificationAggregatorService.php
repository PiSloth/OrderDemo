<?php

namespace App\Services\Notifications;

use App\Models\User;
use App\Services\Notifications\Contracts\NotificationSourceInterface;
use App\Services\Notifications\DTOs\NotificationItem;
use App\Services\Notifications\Sources\DriveAccessRequestNotificationSource;
use App\Services\Notifications\Sources\OrderNotificationSource;

class NotificationAggregatorService
{
    /** @var array<string, NotificationSourceInterface> */
    protected array $sources = [];

    public function __construct(
        OrderNotificationSource $orderSource,
        DriveAccessRequestNotificationSource $driveSource,
    ) {
        $this->registerSource($orderSource);
        $this->registerSource($driveSource);
    }

    public function registerSource(NotificationSourceInterface $source): void
    {
        $this->sources[$source->module()] = $source;
    }

    /**
     * @return array<string, NotificationSourceInterface>
     */
    public function sources(): array
    {
        return $this->sources;
    }

    /**
     * Available modules and categories for filter controls.
     *
     * @return array<int, array{module: string, label: string, categories: array<int, array<string, mixed>>}>
     */
    public function metadata(User $user): array
    {
        $modules = [];
        foreach ($this->sources as $source) {
            $modules[] = [
                'module' => $source->module(),
                'label' => $source->label(),
                'categories' => $source->categories($user),
            ];
        }

        return $modules;
    }

    /**
     * Fetch unified, deduplicated, paginated feed across active sources.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     items: array<int, array<string, mixed>>,
     *     meta: array{current_page: int, per_page: int, total: int, last_page: int}
     * }
     */
    public function getFeed(User $user, array $filters = []): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $perPage = max(1, min(100, (int) ($filters['per_page'] ?? 20)));
        $moduleFilter = isset($filters['module']) ? trim((string) $filters['module']) : '';
        $sort = (string) ($filters['sort'] ?? 'oldest');

        $activeSources = $this->resolveSources($moduleFilter);

        if (empty($activeSources)) {
            return [
                'items' => [],
                'meta' => [
                    'current_page' => $page,
                    'per_page' => $perPage,
                    'total' => 0,
                    'last_page' => 1,
                ],
            ];
        }

        // Fast path: single source delegates pagination directly to SQL LIMIT/OFFSET
        if (count($activeSources) === 1) {
            $source = reset($activeSources);
            $result = $source->getFeed($user, [
                ...$filters,
                'page' => $page,
                'per_page' => $perPage,
                'sort' => $sort,
            ]);

            $items = $this->deduplicate($result['items']);
            $total = (int) $result['total'];

            return [
                'items' => array_map(fn (NotificationItem $item) => $item->toArray(), $items),
                'meta' => [
                    'current_page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'last_page' => max(1, (int) ceil($total / $perPage)),
                ],
            ];
        }

        // Multi-source path: fetch bounded top-N slice per source (never full tables), merge, deduplicate, sort, slice
        $windowSize = $page * $perPage;
        $combined = [];
        $total = 0;

        foreach ($activeSources as $source) {
            $result = $source->getFeed($user, [
                ...$filters,
                'page' => 1,
                'per_page' => $windowSize,
                'sort' => $sort,
            ]);

            $total += (int) $result['total'];
            foreach ($result['items'] as $item) {
                $combined[] = $item;
            }
        }

        $combined = $this->deduplicate($combined);

        usort($combined, function (NotificationItem $a, NotificationItem $b) use ($sort) {
            return $sort === 'newest'
                ? strcmp($b->createdAt, $a->createdAt)
                : strcmp($a->createdAt, $b->createdAt);
        });

        $sliced = array_slice($combined, ($page - 1) * $perPage, $perPage);

        return [
            'items' => array_map(fn (NotificationItem $item) => $item->toArray(), $sliced),
            'meta' => [
                'current_page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'last_page' => max(1, (int) ceil($total / $perPage)),
            ],
        ];
    }

    /**
     * Fetch grouped summaries per active source (e.g. Order status x delay buckets).
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function getSummary(User $user, array $filters = []): array
    {
        $moduleFilter = isset($filters['module']) ? trim((string) $filters['module']) : '';
        $activeSources = $this->resolveSources($moduleFilter);

        $modules = [];
        $totalActionable = 0;
        $byPriority = [
            'urgent' => 0,
            'high' => 0,
            'medium' => 0,
            'normal' => 0,
        ];

        foreach ($activeSources as $source) {
            $sourceSummary = $source->getSummary($user, $filters);
            $modules[$source->module()] = $sourceSummary;
            $totalActionable += (int) ($sourceSummary['total'] ?? 0);

            foreach ($byPriority as $prio => $val) {
                $byPriority[$prio] += (int) ($sourceSummary['by_priority'][$prio] ?? 0);
            }
        }

        return [
            'total_actionable' => $totalActionable,
            'by_priority' => $byPriority,
            'modules' => $modules,
            'generated_at' => now()->toIso8601String(),
        ];
    }

    /**
     * @return array<string, NotificationSourceInterface>
     */
    protected function resolveSources(string $moduleFilter): array
    {
        if ($moduleFilter === '' || $moduleFilter === 'all') {
            return $this->sources;
        }

        return isset($this->sources[$moduleFilter])
            ? [$moduleFilter => $this->sources[$moduleFilter]]
            : [];
    }

    /**
     * @param  array<int, NotificationItem>  $items
     * @return array<int, NotificationItem>
     */
    protected function deduplicate(array $items): array
    {
        $seen = [];
        $unique = [];

        foreach ($items as $item) {
            if (isset($seen[$item->id])) {
                continue;
            }
            $seen[$item->id] = true;
            $unique[] = $item;
        }

        return $unique;
    }
}
