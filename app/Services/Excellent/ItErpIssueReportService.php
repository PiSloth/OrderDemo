<?php

namespace App\Services\Excellent;

use App\IssueTracking\Models\Issue;
use App\Models\Location;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class ItErpIssueReportService
{
    /**
     * Format duration in hours using 8 hours = 1 working day.
     */
    public static function formatLeadTime(float $hours): string
    {
        $safeHours = max(0.0, $hours);
        if ($safeHours >= 8.0) {
            $days = (int) floor($safeHours / 8.0);
            $rem = round($safeHours - ($days * 8.0), 1);
            if ($rem >= 8.0) {
                $days++;
                $rem = 0.0;
            }
            if ($rem > 0.0) {
                $remStr = fmod($rem, 1.0) === 0.0 ? (string) (int) $rem : number_format($rem, 1, '.', '');
                return "{$days}d {$remStr}h";
            }

            return "{$days}d";
        }

        $rounded = round($safeHours, 1);
        $roundedStr = fmod($rounded, 1.0) === 0.0 ? (string) (int) $rounded : number_format($rounded, 1, '.', '');

        return "{$roundedStr}h";
    }

    /**
     * Build the ERP Issue Management Report payload for the requested date range and optional location.
     */
    public function buildReport(
        Carbon $startDate,
        Carbon $endDate,
        ?int $locationId = null
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);
        $start = $startDate->copy()->timezone($tz)->startOfDay();
        $end = $endDate->copy()->timezone($tz)->endOfDay();

        // 1. Load active users to resolve IT vs End-User and match issue_by names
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

        $userNameMap = [];
        $itUserIds = [];
        $totalActiveEndUsers = 0;

        foreach ($activeUsers as $u) {
            $key = mb_strtolower(trim((string) $u->name), 'UTF-8');
            if ($key !== '' && !isset($userNameMap[$key])) {
                $userNameMap[$key] = $u;
            }
            if ($u->isFromItDepartment()) {
                $itUserIds[(int) $u->id] = true;
            } else {
                $totalActiveEndUsers++;
            }
        }

        // 2. Fetch non-deleted issues relevant to the period (created, closed, or open-with-due in range)
        $rawIssues = Issue::query()
            ->whereNull('deleted_at')
            ->where(function ($q) use ($start, $end) {
                $startStr = $start->toDateTimeString();
                $endStr = $end->toDateTimeString();

                $q->whereBetween('issue_at', [$startStr, $endStr])
                    ->orWhere(function ($sub) use ($startStr, $endStr) {
                        $sub->whereNull('issue_at')
                            ->whereBetween('created_at', [$startStr, $endStr]);
                    })
                    ->orWhereBetween('closed_date', [$startStr, $endStr])
                    ->orWhere(function ($sub) use ($startStr, $endStr) {
                        $sub->whereNull('closed_date')
                            ->whereBetween('due_date', [$startStr, $endStr]);
                    });
            })
            ->with([
                'category:id,name,is_erp',
                'status:id,name,code',
                'creator:id,name,email,role,department_id,branch_id,location_id,office_position_id,position_id',
                'creator.department:id,name',
                'creator.branch:id,name',
                'creator.location:id,name',
                'creator.officePosition:id,name',
                'creator.position:id,name',
                'assignedUser:id,name,department_id',
                'assignedUser.department:id,name',
                'resolutionDepartment:id,name',
                'rootCauses:id,name,category',
            ])
            ->orderByDesc('issue_at')
            ->orderByDesc('id')
            ->get();

        // Helper closures
        $createdAtFn = function (Issue $issue) use ($tz): ?Carbon {
            $dt = $issue->issue_at ?? $issue->created_at;
            return $dt ? $dt->copy()->timezone($tz) : null;
        };

        $isCreatedInRangeFn = function (Issue $issue) use ($createdAtFn, $start, $end): bool {
            $created = $createdAtFn($issue);
            return $created !== null && $created->betweenIncluded($start, $end);
        };

        $isClosedFn = function (Issue $issue): bool {
            if ($issue->closed_date !== null) {
                return true;
            }
            $code = strtoupper((string) ($issue->status?->code ?? ''));
            return in_array($code, ['CLOSED', 'DONE'], true);
        };

        $isClosedInRangeFn = function (Issue $issue) use ($tz, $start, $end): bool {
            if ($issue->closed_date === null) {
                return false;
            }
            return $issue->closed_date->copy()->timezone($tz)->betweenIncluded($start, $end);
        };

        $isInternalFn = fn (Issue $issue): bool => !(bool) $issue->is_third_party_resolver;

        $resolveRequesterFn = function (Issue $issue) use ($userNameMap): ?User {
            $rawName = mb_strtolower(trim((string) ($issue->issue_by ?? '')), 'UTF-8');
            if ($rawName !== '' && isset($userNameMap[$rawName])) {
                return $userNameMap[$rawName];
            }
            return $issue->creator;
        };

        $isEndUserSubmittedFn = function (Issue $issue) use ($resolveRequesterFn, $itUserIds): bool {
            $requester = $resolveRequesterFn($issue);
            if (!$requester) {
                return false;
            }
            if (isset($itUserIds[(int) $requester->id])) {
                return false;
            }
            return !$requester->isFromItDepartment();
        };

        // 3. Summary counters across the selected period
        $newCreatedIssues = $rawIssues->filter($isCreatedInRangeFn)->values();
        $closedInRangeIssues = $rawIssues->filter($isClosedInRangeFn)->values();

        $newCreatedCount = $newCreatedIssues->count();
        $internalCreatedCount = $newCreatedIssues->filter($isInternalFn)->count();
        $thirdPartyCreatedCount = $newCreatedCount - $internalCreatedCount;
        $openCreatedCount = $newCreatedIssues->reject($isClosedFn)->count();

        $finishedThisPeriod = 0;
        $finishedPastPeriod = 0;
        foreach ($closedInRangeIssues as $issue) {
            $created = $createdAtFn($issue);
            if ($created && $created->betweenIncluded($start, $end)) {
                $finishedThisPeriod++;
            } else {
                $finishedPastPeriod++;
            }
        }
        $totalFinished = $finishedThisPeriod + $finishedPastPeriod;

        // 4. Weekly Internal Resolution Pass Rate & Lead Time (8h = 1 day)
        $weeklyData = $this->buildWeeklyInternalSla(
            $rawIssues,
            $start,
            $end,
            $now,
            $tz,
            $isInternalFn
        );

        // 4b. Third-Party Developer Performance (separate from internal SLA)
        $thirdPartyData = $this->buildThirdPartyPerformance(
            $rawIssues,
            $start,
            $end,
            $now,
            $tz,
            $createdAtFn,
            $isCreatedInRangeFn,
            $isClosedInRangeFn,
            $isClosedFn
        );

        // 5. Module Breakdown (issue_categories)
        $moduleBreakdown = $this->buildModuleBreakdown(
            $rawIssues,
            $start,
            $end,
            $newCreatedCount,
            $isCreatedInRangeFn,
            $isClosedInRangeFn,
            $isClosedFn,
            $createdAtFn
        );

        // 6. End-User Website Adoption (on new created issues)
        $endUserEngagement = $this->buildEndUserEngagement(
            $newCreatedIssues,
            $start,
            $end,
            $tz,
            $totalActiveEndUsers,
            $createdAtFn,
            $resolveRequesterFn,
            $isEndUserSubmittedFn
        );

        // 7. Department × Branch Issue Matrix by Location (on new created issues)
        $departmentBranchMatrix = $this->buildDepartmentBranchMatrix(
            $newCreatedIssues,
            $locationId,
            $resolveRequesterFn,
            $isClosedFn
        );

        $topModule = $moduleBreakdown[0] ?? null;

        return [
            'meta' => [
                'start_date' => $start->toDateString(),
                'end_date' => $end->toDateString(),
                'location_id' => $locationId,
                'timezone' => $tz,
                'hours_per_day' => 8,
            ],
            'summary' => [
                'new_created' => $newCreatedCount,
                'finished_this_period' => $finishedThisPeriod,
                'finished_past_period' => $finishedPastPeriod,
                'total_finished' => $totalFinished,
                'open_created' => $openCreatedCount,
                'internal_created' => $internalCreatedCount,
                'third_party_created' => $thirdPartyCreatedCount,
                'internal_pass_rate_pct' => $weeklyData['overall_pass_rate_pct'],
                'internal_passed_count' => $weeklyData['total_passed'],
                'internal_failed_count' => $weeklyData['total_failed'],
                'internal_on_track_count' => $weeklyData['total_on_track'],
                'internal_avg_lead_hours' => $weeklyData['lead_time_summary']['avg_hours'],
                'internal_avg_lead_formatted' => $weeklyData['lead_time_summary']['avg_formatted'],
                'third_party_pass_rate_pct' => $thirdPartyData['overall_pass_rate_pct'],
                'third_party_avg_lead_formatted' => $thirdPartyData['lead_time_summary']['avg_formatted'],
                'end_user_issues' => $endUserEngagement['end_user_tickets'],
                'it_logged_issues' => $endUserEngagement['it_logged_tickets'],
                'end_user_adoption_rate' => $endUserEngagement['adoption_rate_pct'],
                'top_module' => $topModule && $topModule['new_created'] > 0 ? [
                    'name' => $topModule['name'],
                    'new_created' => $topModule['new_created'],
                    'share_pct' => $topModule['share_pct'],
                ] : null,
            ],
            'weekly_internal_sla' => $weeklyData,
            'third_party_performance' => $thirdPartyData,
            'module_breakdown' => $moduleBreakdown,
            'end_user_engagement' => $endUserEngagement,
            'department_branch_matrix' => $departmentBranchMatrix,
        ];
    }

    /**
     * Build week-by-week internal resolution pass rate and lead time (8h = 1 day).
     * Strictly excludes third-party resolver issues.
     */
    protected function buildWeeklyInternalSla(
        Collection $rawIssues,
        Carbon $start,
        Carbon $end,
        Carbon $now,
        string $tz,
        callable $isInternalFn
    ): array {
        $internalIssues = $rawIssues->filter($isInternalFn)->values();

        // Build calendar weeks (Monday-Sunday) overlapping [$start, $end]
        $weeks = [];
        $cursor = $start->copy()->startOfWeek(Carbon::MONDAY);
        $limitEnd = $end->copy()->endOfWeek(Carbon::SUNDAY);

        while ($cursor->lte($limitEnd)) {
            $wStart = $cursor->copy()->startOfDay();
            $wEnd = $cursor->copy()->endOfWeek(Carbon::SUNDAY)->endOfDay();
            $displayStart = $wStart->lt($start) ? $start->copy() : $wStart->copy();
            $displayEnd = $wEnd->gt($end) ? $end->copy() : $wEnd->copy();

            $weeks[] = [
                'key' => $wStart->toDateString(),
                'label' => $displayStart->isSameDay($displayEnd)
                    ? $displayStart->format('M j')
                    : $displayStart->format('M j') . ' – ' . $displayEnd->format('M j'),
                'start' => $displayStart,
                'end' => $displayEnd,
                'passed' => 0,
                'failed' => 0,
                'on_track' => 0,
                'lead_hours' => [],
            ];

            $cursor->addWeek();
        }

        $allLeadHours = [];
        $totalPassed = 0;
        $totalFailed = 0;
        $totalOnTrack = 0;

        foreach ($weeks as &$week) {
            $wStart = $week['start'];
            $wEnd = $week['end'];

            foreach ($internalIssues as $issue) {
                $closedAt = $issue->closed_date ? $issue->closed_date->copy()->timezone($tz) : null;
                $dueAt = $issue->due_date ? $issue->due_date->copy()->timezone($tz) : null;

                $isClosedThisWeek = $closedAt !== null && $closedAt->betweenIncluded($wStart, $wEnd);
                $isOpenDueThisWeek = $closedAt === null && $dueAt !== null && $dueAt->betweenIncluded($wStart, $wEnd);

                if (!$isClosedThisWeek && !$isOpenDueThisWeek) {
                    continue;
                }

                if ($isClosedThisWeek) {
                    $passed = !$issue->is_sla_failed && ($dueAt === null || $closedAt->lte($dueAt));
                    if ($passed) {
                        $week['passed']++;
                        $totalPassed++;
                    } else {
                        $week['failed']++;
                        $totalFailed++;
                    }

                    $leadStart = $issue->started_at ?? $issue->issue_at ?? $issue->created_at;
                    if ($leadStart) {
                        $leadStartTz = $leadStart->copy()->timezone($tz);
                        if ($closedAt->gte($leadStartTz)) {
                            $hrs = $leadStartTz->diffInMinutes($closedAt) / 60.0;
                            $week['lead_hours'][] = $hrs;
                            $allLeadHours[] = $hrs;
                        }
                    }
                } else {
                    if ($issue->is_sla_failed || $dueAt->lt($now)) {
                        $week['failed']++;
                        $totalFailed++;
                    } else {
                        $week['on_track']++;
                        $totalOnTrack++;
                    }
                }
            }
        }
        unset($week);

        $formattedWeeks = array_map(function (array $week) {
            $evaluated = $week['passed'] + $week['failed'];
            $passRate = $evaluated > 0 ? round(($week['passed'] / $evaluated) * 100, 1) : null;
            $avgHours = count($week['lead_hours']) > 0
                ? round(array_sum($week['lead_hours']) / count($week['lead_hours']), 1)
                : null;

            return [
                'key' => $week['key'],
                'label' => $week['label'],
                'passed' => $week['passed'],
                'failed' => $week['failed'],
                'on_track' => $week['on_track'],
                'evaluated' => $evaluated,
                'pass_rate_pct' => $passRate,
                'avg_lead_hours' => $avgHours,
                'avg_lead_formatted' => $avgHours !== null ? self::formatLeadTime($avgHours) : '—',
                'resolved_count' => count($week['lead_hours']),
            ];
        }, $weeks);

        $totalEvaluated = $totalPassed + $totalFailed;
        $overallPassRate = $totalEvaluated > 0 ? round(($totalPassed / $totalEvaluated) * 100, 1) : null;

        sort($allLeadHours);
        $resolvedCount = count($allLeadHours);
        $avgHours = $resolvedCount > 0 ? round(array_sum($allLeadHours) / $resolvedCount, 1) : null;
        $minHours = $resolvedCount > 0 ? round($allLeadHours[0], 1) : null;
        $maxHours = $resolvedCount > 0 ? round($allLeadHours[$resolvedCount - 1], 1) : null;
        $medianHours = null;
        if ($resolvedCount > 0) {
            $mid = (int) floor($resolvedCount / 2);
            $medianHours = $resolvedCount % 2 === 1
                ? round($allLeadHours[$mid], 1)
                : round(($allLeadHours[$mid - 1] + $allLeadHours[$mid]) / 2.0, 1);
        }

        return [
            'weeks' => $formattedWeeks,
            'total_passed' => $totalPassed,
            'total_failed' => $totalFailed,
            'total_on_track' => $totalOnTrack,
            'total_evaluated' => $totalEvaluated,
            'overall_pass_rate_pct' => $overallPassRate,
            'lead_time_summary' => [
                'resolved_count' => $resolvedCount,
                'avg_hours' => $avgHours,
                'avg_formatted' => $avgHours !== null ? self::formatLeadTime($avgHours) : '—',
                'median_hours' => $medianHours,
                'median_formatted' => $medianHours !== null ? self::formatLeadTime($medianHours) : '—',
                'min_hours' => $minHours,
                'min_formatted' => $minHours !== null ? self::formatLeadTime($minHours) : '—',
                'max_hours' => $maxHours,
                'max_formatted' => $maxHours !== null ? self::formatLeadTime($maxHours) : '—',
            ],
        ];
    }

    /**
     * Build Third-Party Developer Performance report (is_third_party_resolver = true).
     * Evaluated independently from internal IT resolution using the same 8h = 1 day lead time scale.
     */
    protected function buildThirdPartyPerformance(
        Collection $rawIssues,
        Carbon $start,
        Carbon $end,
        Carbon $now,
        string $tz,
        callable $createdAtFn,
        callable $isCreatedInRangeFn,
        callable $isClosedInRangeFn,
        callable $isClosedFn
    ): array {
        $thirdPartyIssues = $rawIssues
            ->filter(fn (Issue $issue) => (bool) $issue->is_third_party_resolver)
            ->values();

        $newCreated = 0;
        $finishedThisPeriod = 0;
        $finishedPastPeriod = 0;
        $openCount = 0;
        $overdueOpenCount = 0;

        foreach ($thirdPartyIssues as $issue) {
            $isNew = $isCreatedInRangeFn($issue);
            $isClosed = $isClosedFn($issue);
            $isClosedInRange = $isClosedInRangeFn($issue);

            if ($isNew) {
                $newCreated++;
            }

            if ($isClosedInRange) {
                $created = $createdAtFn($issue);
                if ($created && $created->betweenIncluded($start, $end)) {
                    $finishedThisPeriod++;
                } else {
                    $finishedPastPeriod++;
                }
            }

            if (!$isClosed) {
                $openCount++;
                $dueAt = $issue->due_date ? $issue->due_date->copy()->timezone($tz) : null;
                if ($issue->is_sla_failed || ($dueAt !== null && $dueAt->lt($now))) {
                    $overdueOpenCount++;
                }
            }
        }

        // Reuse the exact same weekly SLA & 8h=1d lead time logic on third-party issues
        $sla = $this->buildWeeklyInternalSla(
            $thirdPartyIssues,
            $start,
            $end,
            $now,
            $tz,
            fn () => true
        );

        // Format detailed issue rows (overdue/failed first, then newest)
        $issueRows = $thirdPartyIssues->map(function (Issue $issue) use ($tz, $now, $createdAtFn, $isClosedFn) {
            $createdAt = $createdAtFn($issue);
            $dueAt = $issue->due_date ? $issue->due_date->copy()->timezone($tz) : null;
            $closedAt = $issue->closed_date ? $issue->closed_date->copy()->timezone($tz) : null;
            $isClosed = $isClosedFn($issue);

            if ($closedAt !== null) {
                $slaStatus = (!$issue->is_sla_failed && ($dueAt === null || $closedAt->lte($dueAt)))
                    ? 'PASSED'
                    : 'OVERDUE';
            } elseif ($dueAt !== null) {
                $slaStatus = ($issue->is_sla_failed || $dueAt->lt($now)) ? 'OVERDUE' : 'ON_TRACK';
            } else {
                $slaStatus = $issue->is_sla_failed ? 'OVERDUE' : 'NO_DUE';
            }

            $leadFormatted = '—';
            $leadStart = $issue->started_at ?? $issue->issue_at ?? $issue->created_at;
            if ($closedAt !== null && $leadStart) {
                $leadStartTz = $leadStart->copy()->timezone($tz);
                if ($closedAt->gte($leadStartTz)) {
                    $leadFormatted = self::formatLeadTime($leadStartTz->diffInMinutes($closedAt) / 60.0);
                }
            }

            $rootCauses = [];
            if ($isClosed && $issue->relationLoaded('rootCauses')) {
                foreach ($issue->rootCauses as $rc) {
                    $rcName = trim((string) ($rc->name ?? ''));
                    if ($rcName !== '') {
                        $rootCauses[] = $rcName;
                    }
                }
            }

            return [
                'id' => (int) $issue->id,
                'title' => (string) $issue->title,
                'module' => $issue->category?->name ?? 'Uncategorized Module',
                'status' => $issue->status?->name ?? ($isClosed ? 'Closed' : 'Open'),
                'sla_status' => $slaStatus,
                'issue_at' => $createdAt?->format('Y-m-d H:i'),
                'due_date' => $dueAt?->format('Y-m-d H:i'),
                'closed_date' => $closedAt?->format('Y-m-d H:i'),
                'lead_time_formatted' => $leadFormatted,
                'root_causes' => $rootCauses,
                '_sort_rank' => $slaStatus === 'OVERDUE' ? 0 : ($slaStatus === 'ON_TRACK' ? 1 : 2),
            ];
        })->sortBy([
            ['_sort_rank', 'asc'],
            ['id', 'desc'],
        ])->take(25)->map(function (array $row) {
            unset($row['_sort_rank']);
            return $row;
        })->values()->all();

        return [
            'new_created' => $newCreated,
            'finished_this_period' => $finishedThisPeriod,
            'finished_past_period' => $finishedPastPeriod,
            'total_finished' => $finishedThisPeriod + $finishedPastPeriod,
            'open_count' => $openCount,
            'overdue_open_count' => $overdueOpenCount,
            'total_passed' => $sla['total_passed'],
            'total_failed' => $sla['total_failed'],
            'total_on_track' => $sla['total_on_track'],
            'total_evaluated' => $sla['total_evaluated'],
            'overall_pass_rate_pct' => $sla['overall_pass_rate_pct'],
            'lead_time_summary' => $sla['lead_time_summary'],
            'weeks' => $sla['weeks'],
            'issues' => $issueRows,
        ];
    }

    /**
     * Build ERP module breakdown (issue_categories) with New Created, Finished (This/Past Period),
     * Total Finished, and Root Causes from closed issues.
     */
    protected function buildModuleBreakdown(
        Collection $rawIssues,
        Carbon $start,
        Carbon $end,
        int $totalNewCreated,
        callable $isCreatedInRangeFn,
        callable $isClosedInRangeFn,
        callable $isClosedFn,
        callable $createdAtFn
    ): array {
        $map = [];

        foreach ($rawIssues as $issue) {
            $isNew = $isCreatedInRangeFn($issue);
            $isClosedInRange = $isClosedInRangeFn($issue);

            if (!$isNew && !$isClosedInRange) {
                continue;
            }

            $cat = $issue->category;
            $catId = $cat ? (int) $cat->id : 0;
            $catName = $cat ? (string) $cat->name : 'Uncategorized Module';

            if (!isset($map[$catId])) {
                $map[$catId] = [
                    'id' => $catId,
                    'name' => $catName,
                    'is_erp' => (bool) ($cat?->is_erp ?? false),
                    'new_created' => 0,
                    'finished_this_period' => 0,
                    'finished_past_period' => 0,
                    'open_from_new' => 0,
                    'root_cause_counts' => [],
                ];
            }

            if ($isNew) {
                $map[$catId]['new_created']++;
                if (!$isClosedFn($issue)) {
                    $map[$catId]['open_from_new']++;
                }
            }

            if ($isClosedInRange) {
                $created = $createdAtFn($issue);
                if ($created && $created->betweenIncluded($start, $end)) {
                    $map[$catId]['finished_this_period']++;
                } else {
                    $map[$catId]['finished_past_period']++;
                }

                $rcs = $issue->relationLoaded('rootCauses') ? $issue->rootCauses : collect();
                if ($rcs->isEmpty()) {
                    $map[$catId]['root_cause_counts']['Not Recorded'] = ($map[$catId]['root_cause_counts']['Not Recorded'] ?? 0) + 1;
                } else {
                    foreach ($rcs as $rc) {
                        $rcName = trim((string) ($rc->name ?? 'Not Recorded')) ?: 'Not Recorded';
                        $map[$catId]['root_cause_counts'][$rcName] = ($map[$catId]['root_cause_counts'][$rcName] ?? 0) + 1;
                    }
                }
            }
        }

        $rows = [];
        foreach ($map as $entry) {
            $rcCounts = $entry['root_cause_counts'];
            arsort($rcCounts);
            $rootCauses = [];
            foreach ($rcCounts as $rcName => $rcCount) {
                $rootCauses[] = [
                    'name' => (string) $rcName,
                    'count' => (int) $rcCount,
                ];
            }

            $totalFinished = $entry['finished_this_period'] + $entry['finished_past_period'];
            $sharePct = $totalNewCreated > 0
                ? round(($entry['new_created'] / $totalNewCreated) * 100, 1)
                : 0.0;

            $rows[] = [
                'id' => $entry['id'],
                'name' => $entry['name'],
                'is_erp' => $entry['is_erp'],
                'new_created' => $entry['new_created'],
                'share_pct' => $sharePct,
                'finished_this_period' => $entry['finished_this_period'],
                'finished_past_period' => $entry['finished_past_period'],
                'total_finished' => $totalFinished,
                'open_from_new' => $entry['open_from_new'],
                'root_causes' => $rootCauses,
            ];
        }

        usort($rows, function (array $a, array $b) {
            return $b['new_created'] <=> $a['new_created']
                ?: $b['total_finished'] <=> $a['total_finished']
                ?: strcmp($a['name'], $b['name']);
        });

        return $rows;
    }

    /**
     * End-User Website Adoption for newly created ERP issues.
     */
    protected function buildEndUserEngagement(
        Collection $newCreatedIssues,
        Carbon $start,
        Carbon $end,
        string $tz,
        int $totalActiveEndUsers,
        callable $createdAtFn,
        callable $resolveRequesterFn,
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

        $endUserCount = 0;
        $itLoggedCount = 0;
        $requestersMap = [];
        $activeDeptIds = [];
        $activeBranchIds = [];

        foreach ($newCreatedIssues as $issue) {
            $created = $createdAtFn($issue);
            $isEndUser = $isEndUserSubmittedFn($issue);

            if ($isEndUser) {
                $endUserCount++;
            } else {
                $itLoggedCount++;
            }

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

            if ($isEndUser) {
                $u = $resolveRequesterFn($issue);
                if ($u) {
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
                    }
                    if ($u->branch_id) {
                        $activeBranchIds[(int) $u->branch_id] = true;
                    }
                }
            }
        }

        ksort($buckets);
        $topRequesters = array_values($requestersMap);
        usort($topRequesters, fn (array $a, array $b) => $b['ticket_count'] <=> $a['ticket_count'] ?: strcmp($a['name'], $b['name']));
        $uniqueEndUsers = count($topRequesters);
        $topRequesters = array_slice($topRequesters, 0, 10);

        $total = $endUserCount + $itLoggedCount;
        $adoptionRate = $total > 0 ? round(($endUserCount / $total) * 100, 1) : 0.0;
        $endUserReachPct = $totalActiveEndUsers > 0
            ? round(($uniqueEndUsers / $totalActiveEndUsers) * 100, 1)
            : 0.0;

        return [
            'end_user_tickets' => $endUserCount,
            'it_logged_tickets' => $itLoggedCount,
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
     * Department × Branch Issue Matrix (by Location) on newly created ERP issues.
     */
    protected function buildDepartmentBranchMatrix(
        Collection $newCreatedIssues,
        ?int $locationId,
        callable $resolveRequesterFn,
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
        $locationCounts = [];
        $branchesMap = [];
        $rowsMap = [];

        foreach ($newCreatedIssues as $issue) {
            $requester = $resolveRequesterFn($issue);

            $locModel = $requester?->location;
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

            $deptModel = $requester?->department ?? $issue->resolutionDepartment;
            $deptId = $deptModel ? (int) $deptModel->id : 0;
            $deptName = $deptModel ? (string) $deptModel->name : 'Unspecified Department';

            $branchModel = $requester?->branch;
            $branchId = $branchModel ? (int) $branchModel->id : 0;
            $branchName = $branchModel ? (string) $branchModel->name : 'Unspecified Branch';

            if (!isset($branchesMap[$branchId])) {
                $branchesMap[$branchId] = [
                    'id' => $branchId,
                    'name' => $branchName,
                ];
            }

            $modName = $issue->category?->name ?? 'Uncategorized Module';
            $rowKey = $locId . ':' . $deptId;

            if (!isset($rowsMap[$rowKey])) {
                $rowsMap[$rowKey] = [
                    'key' => $rowKey,
                    'location_id' => $locId,
                    'location_name' => $locName,
                    'department_id' => $deptId,
                    'department_name' => $deptName,
                    'branch_counts' => [],
                    'module_counts' => [],
                    'total' => 0,
                    'open_count' => 0,
                ];
            }

            $rowsMap[$rowKey]['branch_counts'][$branchId] = ($rowsMap[$rowKey]['branch_counts'][$branchId] ?? 0) + 1;
            $rowsMap[$rowKey]['module_counts'][$modName] = ($rowsMap[$rowKey]['module_counts'][$modName] ?? 0) + 1;
            $rowsMap[$rowKey]['total']++;
            if (!$isClosedFn($issue)) {
                $rowsMap[$rowKey]['open_count']++;
            }
        }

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

            $modCounts = $row['module_counts'];
            arsort($modCounts);
            $topModName = !empty($modCounts) ? (string) array_key_first($modCounts) : null;
            $topModCount = $topModName !== null ? (int) $modCounts[$topModName] : 0;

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
                'top_module' => $topModName,
                'top_module_count' => $topModCount,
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
     * Extract ERP issues created or closed in the selected range for pure user-description AI categorization.
     * Omits priority and pre-assigned category from ai_tickets while keeping exact DB metrics in issue_stats_map.
     */
    public function getFilteredIssuesForAi(
        Carbon $startDate,
        Carbon $endDate,
        ?int $locationId = null,
        int $limit = 150
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $start = $startDate->copy()->timezone($tz)->startOfDay();
        $end = $endDate->copy()->timezone($tz)->endOfDay();
        $safeLimit = max(1, min(300, $limit));

        $userNameMap = [];
        foreach (User::query()->where('suspended', false)->with(['department:id,name', 'branch:id,name', 'location:id,name'])->get() as $u) {
            $key = mb_strtolower(trim((string) $u->name), 'UTF-8');
            if ($key !== '' && !isset($userNameMap[$key])) {
                $userNameMap[$key] = $u;
            }
        }

        $startStr = $start->toDateTimeString();
        $endStr = $end->toDateTimeString();

        $issues = Issue::query()
            ->whereNull('deleted_at')
            ->where(function ($q) use ($startStr, $endStr) {
                $q->whereBetween('issue_at', [$startStr, $endStr])
                    ->orWhere(function ($sub) use ($startStr, $endStr) {
                        $sub->whereNull('issue_at')
                            ->whereBetween('created_at', [$startStr, $endStr]);
                    })
                    ->orWhereBetween('closed_date', [$startStr, $endStr]);
            })
            ->with([
                'creator:id,name,department_id,branch_id,location_id',
                'creator.department:id,name',
                'creator.branch:id,name',
                'creator.location:id,name',
                'resolutionDepartment:id,name',
                'rootCauses:id,name,category',
            ])
            ->orderByDesc('issue_at')
            ->orderByDesc('id')
            ->get();

        $filtered = $issues->filter(function (Issue $issue) use ($locationId, $userNameMap): bool {
            if ($locationId === null) {
                return true;
            }
            $rawName = mb_strtolower(trim((string) ($issue->issue_by ?? '')), 'UTF-8');
            $requester = ($rawName !== '' && isset($userNameMap[$rawName])) ? $userNameMap[$rawName] : $issue->creator;
            $locId = $requester?->location ? (int) $requester->location->id : 0;
            return $locId === $locationId;
        })->values();

        $totalMatching = $filtered->count();
        $truncated = $totalMatching > $safeLimit;
        $selected = $truncated ? $filtered->take($safeLimit) : $filtered;

        $aiTickets = [];
        $issueStatsMap = [];

        foreach ($selected as $issue) {
            $rawName = mb_strtolower(trim((string) ($issue->issue_by ?? '')), 'UTF-8');
            $requester = ($rawName !== '' && isset($userNameMap[$rawName])) ? $userNameMap[$rawName] : $issue->creator;

            $deptName = $requester?->department?->name ?? $issue->resolutionDepartment?->name ?? 'Unspecified Department';
            $branchName = $requester?->branch?->name ?? 'Unspecified Branch';
            $locName = $requester?->location?->name ?? 'Unspecified Location';

            $rawDescription = (string) ($issue->description ?? '');
            $plainDescription = trim((string) preg_replace('/\s+/u', ' ', strip_tags($rawDescription)));
            if (mb_strlen($plainDescription, 'UTF-8') > 320) {
                $plainDescription = mb_substr($plainDescription, 0, 317, 'UTF-8') . '...';
            }

            $createdDt = ($issue->issue_at ?? $issue->created_at)?->copy()->timezone($tz);
            $closedDt = $issue->closed_date?->copy()->timezone($tz);

            $isNewCreated = $createdDt !== null && $createdDt->betweenIncluded($start, $end);
            $isClosedInRange = $closedDt !== null && $closedDt->betweenIncluded($start, $end);
            $isFinishedThisPeriod = $isClosedInRange && $isNewCreated;
            $isFinishedPastPeriod = $isClosedInRange && !$isNewCreated;

            $rootCauses = [];
            if ($isClosedInRange) {
                $rcs = $issue->relationLoaded('rootCauses') ? $issue->rootCauses : collect();
                if ($rcs->isEmpty()) {
                    $rootCauses = ['Not Recorded'];
                } else {
                    foreach ($rcs as $rc) {
                        $rcName = trim((string) ($rc->name ?? 'Not Recorded')) ?: 'Not Recorded';
                        $rootCauses[] = $rcName;
                    }
                }
            }

            $id = (int) $issue->id;

            // Strictly pure user-input fields (NO priority, NO existing category/module)
            $aiTickets[] = [
                'id' => $id,
                'title' => trim((string) $issue->title),
                'description' => $plainDescription,
                'department' => $deptName,
                'branch' => $branchName,
                'location' => $locName,
            ];

            $issueStatsMap[$id] = [
                'id' => $id,
                'is_new_created' => $isNewCreated,
                'is_finished_this_period' => $isFinishedThisPeriod,
                'is_finished_past_period' => $isFinishedPastPeriod,
                'root_causes' => $rootCauses,
                'department' => $deptName,
            ];
        }

        return [
            'total_matching' => $totalMatching,
            'analyzed_count' => count($aiTickets),
            'truncated' => $truncated,
            'ai_tickets' => $aiTickets,
            'issue_stats_map' => $issueStatsMap,
        ];
    }
}
