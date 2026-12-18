<?php

namespace App\Services\Notifications\Contracts;

use App\Models\User;
use App\Services\Notifications\DTOs\NotificationItem;

interface NotificationSourceInterface
{
    /**
     * Unique module identifier (e.g. "order", "task").
     */
    public function module(): string;

    /**
     * Human-readable module label.
     */
    public function label(): string;

    /**
     * Supported category metadata for this source.
     *
     * @return array<int, array{key: string, label: string, status_id?: int}>
     */
    public function categories(User $user): array;

    /**
     * Compute counts for this source using database queries.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     total: int,
     *     by_category: array<string, int>,
     *     by_priority: array<string, int>
     * }
     */
    public function getCounts(User $user, array $filters = []): array;

    /**
     * Compute grouped summary data for this source (e.g. status x delay buckets).
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function getSummary(User $user, array $filters = []): array;

    /**
     * Fetch a database-paginated slice of standardized NotificationItem DTOs.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     items: array<int, NotificationItem>,
     *     total: int
     * }
     */
    public function getFeed(User $user, array $filters = []): array;
}
