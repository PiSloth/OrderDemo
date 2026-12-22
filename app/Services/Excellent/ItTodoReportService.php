<?php

namespace App\Services\Excellent;

use App\Models\Department;
use App\Models\Location;
use App\Models\TodoList;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class ItTodoReportService
{
    /**
     * Build the IT Management Todo Report payload for the requested date range and options.
     */
    public function buildReport(
        Carbon $startDate,
        Carbon $endDate,
        string $scope = 'it',
        int $monthlyTarget = 10,
        ?int $locationId = null
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);
        $start = $startDate->copy()->timezone($tz)->startOfDay();
        $end = $endDate->copy()->timezone($tz)->endOfDay();
        $resolvedScope = $scope === 'all' ? 'all' : 'it';
        $target = max(1, min(500, $monthlyTarget));

        // 1. Identify active users, IT colleagues, and IT departments
        $activeUsers = User::query()
            ->where('suspended', false)
            ->with([
                'department:id,name',
                'officePosition:id,name',
                'position:id,name',
                'location:id,name',
                'branch:id,name',
            ])
            ->orderBy('name')
            ->get();

        $itUserIds = [];
        $itColleagues = collect();
        $totalActiveEndUsers = 0;

        foreach ($activeUsers as $user) {
            if ($user->isFromItDepartment()) {
                $itUserIds[(int) $user->id] = true;
                $itColleagues->push($user);
            } else {
                $totalActiveEndUsers++;
            }
        }

        $itDepartmentIds = Department::query()
            ->get(['id', 'name'])
            ->filter(function (Department $dept) {
                $name = (string) ($dept->name ?? '');
                return (bool) preg_match('/\bIT\b/i', $name) || stripos($name, 'Information Technology') !== false;
            })
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $itDeptLookup = array_fill_keys($itDepartmentIds, true);

        // 2. Fetch non-deleted TodoList records created within the date range (stored in app timezone)
        $allTasks = TodoList::query()
            ->whereNull('deleted_at')
            ->whereBetween('created_at', [
                $start->toDateTimeString(),
                $end->toDateTimeString(),
            ])
            ->with([
                'assignedUser:id,name,email,role,department_id,location_id,branch_id,office_position_id,position_id',
                'assignedUser.department:id,name',
                'assignedUser.location:id,name',
                'assignedUser.branch:id,name',
                'assignedUser.officePosition:id,name',
                'assignedUser.position:id,name',
                'createdByUser:id,name,email,role,department_id,location_id,branch_id,office_position_id,position_id',
                'createdByUser.department:id,name',
                'createdByUser.location:id,name',
                'createdByUser.branch:id,name',
                'createdByUser.officePosition:id,name',
                'createdByUser.position:id,name',
                'closedByUser:id,name,department_id',
                'closedByUser.department:id,name',
                'department:id,name',
                'requestedByBranch:id,name',
                'dueTime:id,todo_category_id,todo_priority_id,duration',
                'dueTime.category:id,name,department_id',
                'dueTime.category.department:id,name',
                'dueTime.priority:id,level,rank,color_code',
                'priority:id,level,rank,color_code',
                'status:id,status,color_code',
            ])
            ->orderBy('created_at', 'desc')
            ->get();

        $isItTask = function (TodoList $task) use ($itDeptLookup, $itUserIds): bool {
            $assignedId = $task->assigned_user_id ? (int) $task->assigned_user_id : null;
            if ($assignedId && (isset($itUserIds[$assignedId]) || $task->assignedUser?->isFromItDepartment())) {
                return true;
            }

            $categoryDeptId = $task->dueTime?->category?->department_id;
            if ($categoryDeptId && isset($itDeptLookup[(int) $categoryDeptId])) {
                return true;
            }

            if ($assignedId === null && $task->requested_by_department_id && isset($itDeptLookup[(int) $task->requested_by_department_id])) {
                return true;
            }

            return false;
        };

        $itTasks = $allTasks->filter($isItTask)->values();
        $scopeCounts = [
            'it' => $itTasks->count(),
            'all' => $allTasks->count(),
        ];

        $tasks = $resolvedScope === 'it' ? $itTasks : $allTasks->values();

        // Helper for closed / overdue
        $isClosedFn = fn (TodoList $task): bool => $task->closed_at !== null || $task->isClosed();
        $isOverdueFn = function (TodoList $task) use ($isClosedFn, $now, $tz): bool {
            if ($isClosedFn($task) || !$task->due_date) {
                return false;
            }
            return $task->due_date->copy()->timezone($tz)->lt($now);
        };
        $isEndUserSubmittedFn = function (TodoList $task) use ($itUserIds): bool {
            if (!$task->createdByUser) {
                return false;
            }
            $creatorId = (int) $task->createdByUser->id;
            if (isset($itUserIds[$creatorId])) {
                return false;
            }
            return !$task->createdByUser->isFromItDepartment();
        };

        $totalTickets = $tasks->count();
        $closedTickets = 0;
        $openTickets = 0;
        $overdueTickets = 0;
        $endUserTickets = 0;
        $itLoggedTickets = 0;

        foreach ($tasks as $task) {
            if ($isClosedFn($task)) {
                $closedTickets++;
            } else {
                $openTickets++;
                if ($isOverdueFn($task)) {
                    $overdueTickets++;
                }
            }

            if ($isEndUserSubmittedFn($task)) {
                $endUserTickets++;
            } else {
                $itLoggedTickets++;
            }
        }

        $completionRate = $totalTickets > 0 ? round(($closedTickets / $totalTickets) * 100, 1) : 0.0;
        $adoptionRate = $totalTickets > 0 ? round(($endUserTickets / $totalTickets) * 100, 1) : 0.0;

        // 3. Section 1: End-User Engagement
        $endUserEngagement = $this->buildEndUserEngagement(
            $tasks,
            $start,
            $end,
            $tz,
            $totalActiveEndUsers,
            $endUserTickets,
            $itLoggedTickets,
            $adoptionRate,
            $isEndUserSubmittedFn
        );

        // 4. Section 2: Colleague Ticket Quota (Target: $target/month)
        $colleagueWorkload = $this->buildColleagueWorkload(
            $tasks,
            $itColleagues,
            $target,
            $isClosedFn,
            $isOverdueFn
        );

        // 5. Section 3: Issue Categories (Todo Categories)
        $issueCategories = $this->buildIssueCategories(
            $tasks,
            $totalTickets,
            $isClosedFn,
            $isOverdueFn
        );

        // 6. Section 4: Early Closure Appreciation
        $earlyClosures = $this->buildEarlyClosures($tasks, $tz);

        // 7. Section 5: Department × Branch Issue Matrix (by Location)
        $departmentBranchMatrix = $this->buildDepartmentBranchMatrix(
            $tasks,
            $locationId,
            $isClosedFn
        );

        // 8. Summary KPIs
        $topCategory = $issueCategories[0] ?? null;
        $topEarlyCloser = $earlyClosures['leaderboard'][0] ?? null;
        $colleaguesMetTarget = collect($colleagueWorkload['rows'])
            ->filter(fn (array $row) => $row['status'] === 'achieved')
            ->count();

        return [
            'meta' => [
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
                'scope' => $resolvedScope,
                'monthly_target' => $target,
                'location_id' => $locationId,
                'timezone' => $tz,
                'scope_counts' => $scopeCounts,
                'it_departments_count' => count($itDepartmentIds),
            ],
            'summary' => [
                'total_tickets' => $totalTickets,
                'closed_tickets' => $closedTickets,
                'open_tickets' => $openTickets,
                'overdue_tickets' => $overdueTickets,
                'completion_rate' => $completionRate,
                'end_user_tickets' => $endUserTickets,
                'it_logged_tickets' => $itLoggedTickets,
                'end_user_adoption_rate' => $adoptionRate,
                'colleagues_total' => count($colleagueWorkload['rows']),
                'colleagues_met_target' => $colleaguesMetTarget,
                'monthly_target' => $target,
                'top_category' => $topCategory ? [
                    'name' => $topCategory['name'],
                    'count' => $topCategory['count'],
                    'share_pct' => $topCategory['share_pct'],
                ] : null,
                'early_closed_count' => $earlyClosures['total_early_closed'],
                'closed_with_due_count' => $earlyClosures['total_closed_with_due'],
                'early_closure_rate' => $earlyClosures['overall_early_rate_pct'],
                'top_early_closer' => $topEarlyCloser ? [
                    'name' => $topEarlyCloser['name'],
                    'early_count' => $topEarlyCloser['early_count'],
                    'avg_hours_early' => $topEarlyCloser['avg_hours_early'],
                ] : null,
            ],
            'end_user_engagement' => $endUserEngagement,
            'colleague_workload' => $colleagueWorkload,
            'issue_categories' => $issueCategories,
            'early_closures' => $earlyClosures,
            'department_branch_matrix' => $departmentBranchMatrix,
        ];
    }

    /**
     * Section 1: End-User Engagement & Website Adoption.
     */
    protected function buildEndUserEngagement(
        Collection $tasks,
        Carbon $start,
        Carbon $end,
        string $tz,
        int $totalActiveEndUsers,
        int $endUserTickets,
        int $itLoggedTickets,
        float $adoptionRate,
        callable $isEndUserSubmittedFn
    ): array {
        $daysSpan = $start->diffInDays($end) + 1;
        $bucketByDay = $daysSpan <= 45;

        $buckets = [];
        if ($bucketByDay) {
            $cursor = $start->copy();
            while ($cursor->lte($end)) {
                $key = $cursor->format('Y-m-d');
                $buckets[$key] = [
                    'label' => $cursor->format('M j'),
                    'end_user' => 0,
                    'it_logged' => 0,
                ];
                $cursor->addDay();
            }
        } else {
            $cursor = $start->copy()->startOfMonth();
            $endMonth = $end->copy()->startOfMonth();
            while ($cursor->lte($endMonth)) {
                $key = $cursor->format('Y-m');
                $buckets[$key] = [
                    'label' => $cursor->format('M Y'),
                    'end_user' => 0,
                    'it_logged' => 0,
                ];
                $cursor->addMonth();
            }
        }

        $requestersMap = [];
        $activeDeptIds = [];
        $activeBranchIds = [];

        foreach ($tasks as $task) {
            $created = $task->created_at ? $task->created_at->copy()->timezone($tz) : null;
            $isEndUser = $isEndUserSubmittedFn($task);

            if ($created) {
                $bKey = $bucketByDay ? $created->format('Y-m-d') : $created->format('Y-m');
                if (!isset($buckets[$bKey])) {
                    $buckets[$bKey] = [
                        'label' => $bucketByDay ? $created->format('M j') : $created->format('M Y'),
                        'end_user' => 0,
                        'it_logged' => 0,
                    ];
                }
                if ($isEndUser) {
                    $buckets[$bKey]['end_user']++;
                } else {
                    $buckets[$bKey]['it_logged']++;
                }
            }

            if ($isEndUser && $task->createdByUser) {
                $u = $task->createdByUser;
                $uId = (int) $u->id;
                if (!isset($requestersMap[$uId])) {
                    $requestersMap[$uId] = [
                        'id' => $uId,
                        'name' => $u->name,
                        'department' => $u->department?->name ?? 'Unspecified',
                        'branch' => $u->branch?->name ?? 'Unspecified',
                        'location' => $u->location?->name ?? 'Unspecified',
                        'ticket_count' => 0,
                    ];
                }
                $requestersMap[$uId]['ticket_count']++;

                if ($u->department_id) {
                    $activeDeptIds[(int) $u->department_id] = true;
                } elseif ($task->requested_by_department_id) {
                    $activeDeptIds[(int) $task->requested_by_department_id] = true;
                }

                if ($task->requested_by_branch_id) {
                    $activeBranchIds[(int) $task->requested_by_branch_id] = true;
                } elseif ($u->branch_id) {
                    $activeBranchIds[(int) $u->branch_id] = true;
                }
            }
        }

        ksort($buckets);
        $topRequesters = array_values($requestersMap);
        usort($topRequesters, function (array $a, array $b) {
            return $b['ticket_count'] <=> $a['ticket_count'] ?: strcmp($a['name'], $b['name']);
        });
        $uniqueEndUsers = count($topRequesters);
        $topRequesters = array_slice($topRequesters, 0, 10);

        $endUserReachPct = $totalActiveEndUsers > 0
            ? round(($uniqueEndUsers / $totalActiveEndUsers) * 100, 1)
            : 0.0;

        return [
            'end_user_tickets' => $endUserTickets,
            'it_logged_tickets' => $itLoggedTickets,
            'adoption_rate_pct' => $adoptionRate,
            'unique_end_users' => $uniqueEndUsers,
            'total_active_end_users' => $totalActiveEndUsers,
            'end_user_reach_pct' => $endUserReachPct,
            'active_departments_count' => count($activeDeptIds),
            'active_branches_count' => count($activeBranchIds),
            'bucket_mode' => $bucketByDay ? 'day' : 'month',
            'trend' => [
                'labels' => array_values(array_map(fn (array $b) => $b['label'], $buckets)),
                'end_user_series' => array_values(array_map(fn (array $b) => $b['end_user'], $buckets)),
                'it_logged_series' => array_values(array_map(fn (array $b) => $b['it_logged'], $buckets)),
            ],
            'top_requesters' => $topRequesters,
        ];
    }

    /**
     * Section 2: Colleague Ticket Quota (Target: 10/month).
     */
    protected function buildColleagueWorkload(
        Collection $tasks,
        Collection $itColleagues,
        int $target,
        callable $isClosedFn,
        callable $isOverdueFn
    ): array {
        $map = [];

        // Seed all active IT colleagues so those with 0 tickets appear
        foreach ($itColleagues as $colleague) {
            $uId = (int) $colleague->id;
            $map[$uId] = [
                'id' => $uId,
                'name' => $colleague->name,
                'email' => $colleague->email,
                'department' => $colleague->department?->name ?? 'IT',
                'position' => $colleague->officePosition?->name ?? $colleague->position?->name ?? null,
                'is_it' => true,
                'assigned_count' => 0,
                'closed_count' => 0,
                'open_count' => 0,
                'overdue_count' => 0,
                'early_closed_count' => 0,
            ];
        }

        $unassignedCount = 0;

        foreach ($tasks as $task) {
            if (!$task->assigned_user_id || !$task->assignedUser) {
                $unassignedCount++;
                continue;
            }

            $u = $task->assignedUser;
            $uId = (int) $u->id;

            if (!isset($map[$uId])) {
                $map[$uId] = [
                    'id' => $uId,
                    'name' => $u->name,
                    'email' => $u->email,
                    'department' => $u->department?->name ?? 'General',
                    'position' => $u->officePosition?->name ?? $u->position?->name ?? null,
                    'is_it' => $u->isFromItDepartment(),
                    'assigned_count' => 0,
                    'closed_count' => 0,
                    'open_count' => 0,
                    'overdue_count' => 0,
                    'early_closed_count' => 0,
                ];
            }

            $map[$uId]['assigned_count']++;

            if ($isClosedFn($task)) {
                $map[$uId]['closed_count']++;
                if ($task->closed_at && $task->due_date && $task->closed_at->lt($task->due_date)) {
                    $map[$uId]['early_closed_count']++;
                }
            } else {
                $map[$uId]['open_count']++;
                if ($isOverdueFn($task)) {
                    $map[$uId]['overdue_count']++;
                }
            }
        }

        $closeThreshold = (int) ceil($target * 0.7);
        $rows = [];

        foreach ($map as $entry) {
            $assigned = $entry['assigned_count'];
            $remaining = max(0, $target - $assigned);
            $achievementPct = $target > 0 ? round(($assigned / $target) * 100, 1) : 0.0;

            $status = 'needs_push';
            if ($assigned >= $target) {
                $status = 'achieved';
            } elseif ($assigned >= $closeThreshold) {
                $status = 'close';
            }

            $rows[] = [
                ...$entry,
                'target' => $target,
                'remaining' => $remaining,
                'achievement_pct' => $achievementPct,
                'status' => $status,
            ];
        }

        usort($rows, function (array $a, array $b) {
            return $b['assigned_count'] <=> $a['assigned_count']
                ?: $b['closed_count'] <=> $a['closed_count']
                ?: strcmp($a['name'], $b['name']);
        });

        $achievedCount = count(array_filter($rows, fn (array $r) => $r['status'] === 'achieved'));
        $closeCount = count(array_filter($rows, fn (array $r) => $r['status'] === 'close'));
        $needsPushCount = count(array_filter($rows, fn (array $r) => $r['status'] === 'needs_push'));

        return [
            'target' => $target,
            'unassigned_count' => $unassignedCount,
            'achieved_count' => $achievedCount,
            'close_count' => $closeCount,
            'needs_push_count' => $needsPushCount,
            'rows' => $rows,
        ];
    }

    /**
     * Section 3: Most Frequent Issue Types (Todo Categories).
     */
    protected function buildIssueCategories(
        Collection $tasks,
        int $totalTickets,
        callable $isClosedFn,
        callable $isOverdueFn
    ): array {
        $map = [];

        foreach ($tasks as $task) {
            $cat = $task->dueTime?->category;
            $catId = $cat ? (int) $cat->id : 0;
            $catName = $cat ? (string) $cat->name : 'Uncategorized';
            $ownerDept = $cat?->department?->name ?? 'General';

            if (!isset($map[$catId])) {
                $map[$catId] = [
                    'id' => $catId,
                    'name' => $catName,
                    'owner_department' => $ownerDept,
                    'count' => 0,
                    'closed_count' => 0,
                    'open_count' => 0,
                    'overdue_count' => 0,
                    'resolution_minutes_sum' => 0.0,
                    'resolution_samples' => 0,
                ];
            }

            $map[$catId]['count']++;

            if ($isClosedFn($task)) {
                $map[$catId]['closed_count']++;
                if ($task->closed_at && $task->created_at && $task->closed_at->gte($task->created_at)) {
                    $map[$catId]['resolution_minutes_sum'] += $task->created_at->diffInMinutes($task->closed_at);
                    $map[$catId]['resolution_samples']++;
                }
            } else {
                $map[$catId]['open_count']++;
                if ($isOverdueFn($task)) {
                    $map[$catId]['overdue_count']++;
                }
            }
        }

        $rows = [];
        foreach ($map as $entry) {
            $avgResolutionHours = $entry['resolution_samples'] > 0
                ? round(($entry['resolution_minutes_sum'] / $entry['resolution_samples']) / 60, 1)
                : null;
            $sharePct = $totalTickets > 0 ? round(($entry['count'] / $totalTickets) * 100, 1) : 0.0;

            $rows[] = [
                'id' => $entry['id'],
                'name' => $entry['name'],
                'owner_department' => $entry['owner_department'],
                'count' => $entry['count'],
                'share_pct' => $sharePct,
                'closed_count' => $entry['closed_count'],
                'open_count' => $entry['open_count'],
                'overdue_count' => $entry['overdue_count'],
                'avg_resolution_hours' => $avgResolutionHours,
            ];
        }

        usort($rows, function (array $a, array $b) {
            return $b['count'] <=> $a['count'] ?: strcmp($a['name'], $b['name']);
        });

        return $rows;
    }

    /**
     * Section 4: Early Closure Appreciation (closed strictly before due_date).
     */
    protected function buildEarlyClosures(Collection $tasks, string $tz): array
    {
        $userStats = [];
        $earlyTaskItems = [];
        $totalEarlyClosed = 0;
        $totalClosedWithDue = 0;

        foreach ($tasks as $task) {
            if ($task->closed_at === null || $task->due_date === null) {
                continue;
            }

            $closedAt = $task->closed_at->copy()->timezone($tz);
            $dueDate = $task->due_date->copy()->timezone($tz);
            $totalClosedWithDue++;

            $resolver = $task->assignedUser ?? $task->closedByUser;
            $resolverId = $resolver ? (int) $resolver->id : 0;
            $resolverName = $resolver ? $resolver->name : 'Unassigned';
            $resolverDept = $resolver?->department?->name ?? 'General';

            if (!isset($userStats[$resolverId])) {
                $userStats[$resolverId] = [
                    'id' => $resolverId,
                    'name' => $resolverName,
                    'department' => $resolverDept,
                    'early_count' => 0,
                    'late_or_ontime_count' => 0,
                    'total_closed_with_due' => 0,
                    'minutes_saved_sum' => 0,
                    'fastest_minutes_early' => 0,
                ];
            }

            $userStats[$resolverId]['total_closed_with_due']++;

            if ($closedAt->lt($dueDate)) {
                $minutesSaved = (int) $closedAt->diffInMinutes($dueDate);
                $totalEarlyClosed++;
                $userStats[$resolverId]['early_count']++;
                $userStats[$resolverId]['minutes_saved_sum'] += $minutesSaved;
                if ($minutesSaved > $userStats[$resolverId]['fastest_minutes_early']) {
                    $userStats[$resolverId]['fastest_minutes_early'] = $minutesSaved;
                }

                $earlyTaskItems[] = [
                    'id' => (int) $task->id,
                    'task' => (string) $task->task,
                    'category' => $task->dueTime?->category?->name ?? 'Uncategorized',
                    'resolver_name' => $resolverName,
                    'closed_by_name' => $task->closedByUser?->name ?? $resolverName,
                    'due_date' => $dueDate->format('Y-m-d H:i'),
                    'closed_at' => $closedAt->format('Y-m-d H:i'),
                    'minutes_early' => $minutesSaved,
                    'hours_early' => round($minutesSaved / 60, 1),
                ];
            } else {
                $userStats[$resolverId]['late_or_ontime_count']++;
            }
        }

        $leaderboard = [];
        foreach ($userStats as $stat) {
            if ($stat['early_count'] <= 0) {
                continue;
            }
            $earlyRatePct = $stat['total_closed_with_due'] > 0
                ? round(($stat['early_count'] / $stat['total_closed_with_due']) * 100, 1)
                : 0.0;
            $avgHoursEarly = round(($stat['minutes_saved_sum'] / $stat['early_count']) / 60, 1);
            $totalHoursSaved = round($stat['minutes_saved_sum'] / 60, 1);
            $fastestHoursEarly = round($stat['fastest_minutes_early'] / 60, 1);

            $leaderboard[] = [
                'id' => $stat['id'],
                'name' => $stat['name'],
                'department' => $stat['department'],
                'early_count' => $stat['early_count'],
                'late_or_ontime_count' => $stat['late_or_ontime_count'],
                'total_closed_with_due' => $stat['total_closed_with_due'],
                'early_rate_pct' => $earlyRatePct,
                'avg_hours_early' => $avgHoursEarly,
                'total_hours_saved' => $totalHoursSaved,
                'fastest_hours_early' => $fastestHoursEarly,
            ];
        }

        usort($leaderboard, function (array $a, array $b) {
            return $b['early_count'] <=> $a['early_count']
                ?: $b['avg_hours_early'] <=> $a['avg_hours_early']
                ?: $b['early_rate_pct'] <=> $a['early_rate_pct']
                ?: strcmp($a['name'], $b['name']);
        });

        usort($earlyTaskItems, fn (array $a, array $b) => $b['minutes_early'] <=> $a['minutes_early']);
        $recentEarlyTasks = array_slice($earlyTaskItems, 0, 15);

        $overallEarlyRatePct = $totalClosedWithDue > 0
            ? round(($totalEarlyClosed / $totalClosedWithDue) * 100, 1)
            : 0.0;

        return [
            'total_early_closed' => $totalEarlyClosed,
            'total_closed_with_due' => $totalClosedWithDue,
            'overall_early_rate_pct' => $overallEarlyRatePct,
            'leaderboard' => $leaderboard,
            'recent_early_tasks' => $recentEarlyTasks,
        ];
    }

    /**
     * Section 5: Department × Branch Issue Matrix (grouped/filterable by Location).
     */
    protected function buildDepartmentBranchMatrix(
        Collection $tasks,
        ?int $locationId,
        callable $isClosedFn
    ): array {
        $allLocationsMap = [];
        foreach (Location::query()->orderBy('name')->get(['id', 'name']) as $loc) {
            $allLocationsMap[(int) $loc->id] = [
                'id' => (int) $loc->id,
                'name' => (string) $loc->name,
            ];
        }

        $hasUnspecifiedLocation = false;
        $branchesMap = [];
        $rowsMap = [];
        $locationCounts = [];

        foreach ($tasks as $task) {
            // Resolve Location from creator -> assignee -> Unspecified (id 0)
            $locModel = $task->createdByUser?->location ?? $task->assignedUser?->location;
            $locId = $locModel ? (int) $locModel->id : 0;
            $locName = $locModel ? (string) $locModel->name : 'Unspecified Location';
            if ($locId === 0) {
                $hasUnspecifiedLocation = true;
            } elseif (!isset($allLocationsMap[$locId])) {
                $allLocationsMap[$locId] = ['id' => $locId, 'name' => $locName];
            }
            $locationCounts[$locId] = ($locationCounts[$locId] ?? 0) + 1;

            if ($locationId !== null && $locId !== $locationId) {
                continue;
            }

            // Resolve Department from requested department -> creator's department -> Unspecified (id 0)
            $deptModel = $task->department ?? $task->createdByUser?->department;
            $deptId = $deptModel ? (int) $deptModel->id : 0;
            $deptName = $deptModel ? (string) $deptModel->name : 'Unspecified Department';

            // Resolve Branch from requestedByBranch -> creator's branch -> Unspecified (id 0)
            $branchModel = $task->requestedByBranch ?? $task->createdByUser?->branch;
            $branchId = $branchModel ? (int) $branchModel->id : 0;
            $branchName = $branchModel ? (string) $branchModel->name : 'Unspecified Branch';

            if (!isset($branchesMap[$branchId])) {
                $branchesMap[$branchId] = [
                    'id' => $branchId,
                    'name' => $branchName,
                ];
            }

            $catName = $task->dueTime?->category?->name ?? 'Uncategorized';
            $rowKey = $locId . ':' . $deptId;

            if (!isset($rowsMap[$rowKey])) {
                $rowsMap[$rowKey] = [
                    'key' => $rowKey,
                    'location_id' => $locId,
                    'location_name' => $locName,
                    'department_id' => $deptId,
                    'department_name' => $deptName,
                    'branch_counts' => [],
                    'category_counts' => [],
                    'total' => 0,
                    'open_count' => 0,
                ];
            }

            $rowsMap[$rowKey]['branch_counts'][$branchId] = ($rowsMap[$rowKey]['branch_counts'][$branchId] ?? 0) + 1;
            $rowsMap[$rowKey]['category_counts'][$catName] = ($rowsMap[$rowKey]['category_counts'][$catName] ?? 0) + 1;
            $rowsMap[$rowKey]['total']++;
            if (!$isClosedFn($task)) {
                $rowsMap[$rowKey]['open_count']++;
            }
        }

        // Build location filter list
        $locations = array_values($allLocationsMap);
        usort($locations, fn (array $a, array $b) => strcmp($a['name'], $b['name']));
        if ($hasUnspecifiedLocation) {
            $locations[] = ['id' => 0, 'name' => 'Unspecified Location'];
        }
        $locations = array_map(fn (array $loc) => [
            'id' => $loc['id'],
            'name' => $loc['name'],
            'ticket_count' => $locationCounts[$loc['id']] ?? 0,
        ], $locations);

        // Sort branch columns alphabetically with Unspecified Branch (id 0) last
        $branches = array_values($branchesMap);
        usort($branches, function (array $a, array $b) {
            if ($a['id'] === 0) return 1;
            if ($b['id'] === 0) return -1;
            return strcmp($a['name'], $b['name']);
        });

        $branchTotals = [];
        foreach ($branches as $br) {
            $branchTotals[$br['id']] = 0;
        }

        $rows = [];
        $grandTotal = 0;
        $maxCellValue = 0;

        foreach ($rowsMap as $row) {
            $normalizedBranchCounts = [];
            foreach ($branches as $br) {
                $bId = $br['id'];
                $cnt = (int) ($row['branch_counts'][$bId] ?? 0);
                $normalizedBranchCounts[$bId] = $cnt;
                $branchTotals[$bId] += $cnt;
                if ($cnt > $maxCellValue) {
                    $maxCellValue = $cnt;
                }
            }

            $catCounts = $row['category_counts'];
            arsort($catCounts);
            $topCatName = !empty($catCounts) ? (string) array_key_first($catCounts) : null;
            $topCatCount = $topCatName !== null ? (int) $catCounts[$topCatName] : 0;

            $grandTotal += $row['total'];

            $rows[] = [
                'key' => $row['key'],
                'location_id' => $row['location_id'],
                'location_name' => $row['location_name'],
                'department_id' => $row['department_id'],
                'department_name' => $row['department_name'],
                'branch_counts' => $normalizedBranchCounts,
                'total' => $row['total'],
                'open_count' => $row['open_count'],
                'top_category' => $topCatName,
                'top_category_count' => $topCatCount,
            ];
        }

        usort($rows, function (array $a, array $b) {
            return $b['total'] <=> $a['total']
                ?: strcmp($a['location_name'], $b['location_name'])
                ?: strcmp($a['department_name'], $b['department_name']);
        });

        return [
            'locations' => $locations,
            'branches' => $branches,
            'rows' => $rows,
            'branch_totals' => $branchTotals,
            'grand_total' => $grandTotal,
            'max_cell_value' => $maxCellValue,
        ];
    }

    /**
     * Extract filtered Todo tickets with plain-text titles and descriptions for AI classification.
     * Reuses the exact same date range, IT scope, and optional location rules as buildReport().
     */
    public function getFilteredTasksForAi(
        Carbon $startDate,
        Carbon $endDate,
        string $scope = 'it',
        ?int $locationId = null,
        int $limit = 150
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $start = $startDate->copy()->timezone($tz)->startOfDay();
        $end = $endDate->copy()->timezone($tz)->endOfDay();
        $resolvedScope = $scope === 'all' ? 'all' : 'it';
        $safeLimit = max(1, min(300, $limit));

        $itUserIds = User::query()
            ->where('suspended', false)
            ->with(['department:id,name', 'officePosition:id,name', 'position:id,name'])
            ->get()
            ->filter(fn (User $u) => $u->isFromItDepartment())
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
        $itUserLookup = array_fill_keys($itUserIds, true);

        $itDeptIds = Department::query()
            ->get(['id', 'name'])
            ->filter(function (Department $dept) {
                $name = (string) ($dept->name ?? '');
                return (bool) preg_match('/\bIT\b/i', $name) || stripos($name, 'Information Technology') !== false;
            })
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
        $itDeptLookup = array_fill_keys($itDeptIds, true);

        $allTasks = TodoList::query()
            ->whereNull('deleted_at')
            ->whereBetween('created_at', [
                $start->toDateTimeString(),
                $end->toDateTimeString(),
            ])
            ->with([
                'assignedUser:id,name,role,department_id,location_id,branch_id,office_position_id,position_id',
                'assignedUser.department:id,name',
                'assignedUser.location:id,name',
                'assignedUser.officePosition:id,name',
                'assignedUser.position:id,name',
                'createdByUser:id,name,role,department_id,location_id,branch_id,office_position_id,position_id',
                'createdByUser.department:id,name',
                'createdByUser.location:id,name',
                'createdByUser.branch:id,name',
                'department:id,name',
                'requestedByBranch:id,name',
                'dueTime:id,todo_category_id',
                'dueTime.category:id,name,department_id',
                'status:id,status',
            ])
            ->orderBy('created_at', 'desc')
            ->get();

        $filtered = $allTasks->filter(function (TodoList $task) use ($resolvedScope, $locationId, $itUserLookup, $itDeptLookup): bool {
            if ($resolvedScope === 'it') {
                $assignedId = $task->assigned_user_id ? (int) $task->assigned_user_id : null;
                $isIt = ($assignedId && (isset($itUserLookup[$assignedId]) || $task->assignedUser?->isFromItDepartment()))
                    || ($task->dueTime?->category?->department_id && isset($itDeptLookup[(int) $task->dueTime->category->department_id]))
                    || ($assignedId === null && $task->requested_by_department_id && isset($itDeptLookup[(int) $task->requested_by_department_id]));

                if (!$isIt) {
                    return false;
                }
            }

            if ($locationId !== null) {
                $locModel = $task->createdByUser?->location ?? $task->assignedUser?->location;
                $resolvedLocId = $locModel ? (int) $locModel->id : 0;
                if ($resolvedLocId !== $locationId) {
                    return false;
                }
            }

            return true;
        })->values();

        $totalMatching = $filtered->count();
        $truncated = $totalMatching > $safeLimit;
        $selected = $truncated ? $filtered->take($safeLimit) : $filtered;

        $tickets = $selected->map(function (TodoList $task) use ($tz): array {
            $rawDescription = (string) ($task->description ?? '');
            $plainDescription = trim((string) preg_replace('/\s+/u', ' ', strip_tags($rawDescription)));
            if (mb_strlen($plainDescription, 'UTF-8') > 320) {
                $plainDescription = mb_substr($plainDescription, 0, 317, 'UTF-8') . '...';
            }

            $locModel = $task->createdByUser?->location ?? $task->assignedUser?->location;
            $deptModel = $task->department ?? $task->createdByUser?->department;
            $branchModel = $task->requestedByBranch ?? $task->createdByUser?->branch;

            return [
                'id' => (int) $task->id,
                'task' => trim((string) $task->task),
                'description' => $plainDescription,
                'department' => $deptModel?->name ?? 'Unspecified Department',
                'branch' => $branchModel?->name ?? 'Unspecified Branch',
                'location' => $locModel?->name ?? 'Unspecified Location',
                'created_at' => $task->created_at ? $task->created_at->copy()->timezone($tz)->toDateString() : '',
            ];
        })->all();

        return [
            'total_matching' => $totalMatching,
            'analyzed_count' => count($tickets),
            'truncated' => $truncated,
            'tickets' => $tickets,
        ];
    }
}
