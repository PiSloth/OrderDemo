<?php

namespace App\Services\Notifications;

use App\Models\User;

class NotificationCountService
{
    public function __construct(
        protected NotificationAggregatorService $aggregator,
    ) {}

    /**
     * Compute lightweight counts across all registered sources.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     total_actionable: int,
     *     by_module: array<string, int>,
     *     by_category: array<string, int>,
     *     by_priority: array<string, int>
     * }
     */
    public function getCounts(User $user, array $filters = []): array
    {
        $moduleFilter = isset($filters['module']) ? trim((string) $filters['module']) : '';

        $total = 0;
        $byModule = [];
        $byCategory = [];
        $byPriority = [
            'urgent' => 0,
            'high' => 0,
            'medium' => 0,
            'normal' => 0,
        ];

        foreach ($this->aggregator->sources() as $moduleKey => $source) {
            if ($moduleFilter !== '' && $moduleFilter !== 'all' && $moduleKey !== $moduleFilter) {
                continue;
            }

            $counts = $source->getCounts($user, $filters);
            $moduleTotal = (int) ($counts['total'] ?? 0);

            $total += $moduleTotal;
            $byModule[$moduleKey] = $moduleTotal;

            foreach (($counts['by_category'] ?? []) as $cat => $cnt) {
                $byCategory[$cat] = ($byCategory[$cat] ?? 0) + (int) $cnt;
            }

            foreach ($byPriority as $prio => $val) {
                $byPriority[$prio] += (int) ($counts['by_priority'][$prio] ?? 0);
            }
        }

        return [
            'total_actionable' => $total,
            'by_module' => $byModule,
            'by_category' => $byCategory,
            'by_priority' => $byPriority,
        ];
    }

    /**
     * Convenience helper for the global Bell badge count.
     */
    public function getActionableCount(User $user): int
    {
        return $this->getCounts($user)['total_actionable'];
    }
}
