<?php

namespace App\Support;

use App\Models\Department;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\Cache;

class OnlineUserTracker
{
    public const ONLINE_WINDOW_MINUTES = 5;
    public const RECENT_WINDOW_MINUTES = 30;
    private const REGISTRY_KEY = 'online_users:registry';
    private const DEPT_NAMES_KEY = 'online_users:dept_names_map';

    /**
     * Record an authenticated user's activity in Cache without touching the DB per request.
     */
    public static function record(?User $user): void
    {
        if (! $user) {
            return;
        }

        $now = Carbon::now();
        $nowTs = $now->timestamp;
        $cutoffTs = $now->copy()->subMinutes(self::RECENT_WINDOW_MINUTES)->timestamp;

        $deptName = self::resolveDepartmentName($user->department_id);

        $registry = Cache::get(self::REGISTRY_KEY, []);
        if (! is_array($registry)) {
            $registry = [];
        }

        // Prune expired entries (> 30 minutes old)
        foreach ($registry as $uid => $entry) {
            if (($entry['last_seen'] ?? 0) < $cutoffTs) {
                unset($registry[$uid]);
            }
        }

        $registry[$user->id] = [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'department' => $deptName,
            'last_seen' => $nowTs,
        ];

        Cache::put(self::REGISTRY_KEY, $registry, now()->addMinutes(self::RECENT_WINDOW_MINUTES + 5));

        // Count a department visit at most once per 5 minutes per user (prevents refresh skew)
        $tickKey = 'online_users:visit_tick:' . $user->id;
        if (Cache::add($tickKey, true, now()->addMinutes(self::ONLINE_WINDOW_MINUTES))) {
            $todayKey = self::deptVisitsKey($now);
            $visits = Cache::get($todayKey, []);
            if (! is_array($visits)) {
                $visits = [];
            }

            $visits[$deptName] = ($visits[$deptName] ?? 0) + 1;
            Cache::put($todayKey, $visits, now()->endOfDay()->addHours(2));
        }
    }

    /**
     * Get recently active users (default last 30 minutes), sorted by most recent first.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function getRecentlyOnline(int $minutes = self::RECENT_WINDOW_MINUTES): array
    {
        $nowTs = Carbon::now()->timestamp;
        $recentCutoff = $nowTs - ($minutes * 60);
        $onlineCutoff = $nowTs - (self::ONLINE_WINDOW_MINUTES * 60);

        $registry = Cache::get(self::REGISTRY_KEY, []);
        if (! is_array($registry)) {
            return [];
        }

        $items = [];
        foreach ($registry as $entry) {
            $lastSeen = (int) ($entry['last_seen'] ?? 0);
            if ($lastSeen < $recentCutoff) {
                continue;
            }

            $items[] = [
                'id' => $entry['id'] ?? null,
                'name' => $entry['name'] ?? 'Unknown',
                'email' => $entry['email'] ?? '',
                'department' => $entry['department'] ?? 'Unassigned',
                'last_seen' => $lastSeen,
                'last_seen_human' => Carbon::createFromTimestamp($lastSeen)->diffForHumans(),
                'is_online' => $lastSeen >= $onlineCutoff,
            ];
        }

        usort($items, fn (array $a, array $b): int => $b['last_seen'] <=> $a['last_seen']);

        return $items;
    }

    /**
     * Count of users active within the last 5 minutes.
     */
    public static function getOnlineCount(): int
    {
        return count(array_filter(
            self::getRecentlyOnline(self::ONLINE_WINDOW_MINUTES),
            fn (array $item): bool => $item['is_online']
        ));
    }

    /**
     * Get department visit leaderboard for today (sorted descending).
     *
     * @return array<int, array{department: string, visits: int}>
     */
    public static function getDepartmentVisitsToday(): array
    {
        $visits = Cache::get(self::deptVisitsKey(Carbon::now()), []);
        if (! is_array($visits) || empty($visits)) {
            return [];
        }

        arsort($visits);

        $result = [];
        foreach ($visits as $department => $count) {
            $result[] = [
                'department' => (string) $department,
                'visits' => (int) $count,
            ];
        }

        return $result;
    }

    /**
     * Get today's #1 most visiting department.
     *
     * @return array{department: string, visits: int}|null
     */
    public static function getTopVisitorDepartment(): ?array
    {
        $list = self::getDepartmentVisitsToday();

        return $list[0] ?? null;
    }

    private static function resolveDepartmentName(?int $departmentId): string
    {
        if (! $departmentId) {
            return 'Unassigned';
        }

        $map = Cache::remember(self::DEPT_NAMES_KEY, now()->addHour(), function (): array {
            return Department::pluck('name', 'id')->all();
        });

        return (string) ($map[$departmentId] ?? 'Unassigned');
    }

    private static function deptVisitsKey(Carbon $date): string
    {
        return 'online_users:dept_visits:' . $date->format('Y-m-d');
    }
}
