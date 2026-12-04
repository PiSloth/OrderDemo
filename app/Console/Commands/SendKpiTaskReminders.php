<?php

namespace App\Console\Commands;

use App\Models\Kpi\KpiTaskInstance;
use App\Models\TaskNotification;
use App\Models\User;
use App\Services\Mobile\ExpoPushService;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class SendKpiTaskReminders extends Command
{
    protected $signature = 'kpi:send-reminders {--user_id= : Limit reminder dispatch to a specific user ID} {--force : Ignore same-day deduplication}';

    protected $description = 'Send daily KPI task and this-week due KPI task notification reminders to users.';

    /**
     * Open statuses that still require user action/submission.
     */
    private const OPEN_STATUSES = [
        'pending',
        'rejected',
        'overdue',
    ];

    public function handle(ExpoPushService $pushService): int
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = Carbon::now($tz);
        $todayStart = $now->copy()->startOfDay();
        $todayEnd = $now->copy()->endOfDay();
        $weekEnd = $now->copy()->endOfWeek();

        $userIdOption = $this->option('user_id');
        $force = (bool) $this->option('force');

        $instances = KpiTaskInstance::query()
            ->with(['template:id,title,frequency', 'user:id,name,suspended,expo_push_token'])
            ->whereIn('status', self::OPEN_STATUSES)
            ->when($userIdOption, fn ($q) => $q->where('user_id', (int) $userIdOption))
            ->whereHas('user', function ($q) {
                $q->whereNull('suspended')->orWhere('suspended', false);
            })
            ->where(function ($q) use ($todayStart, $todayEnd, $weekEnd) {
                // Daily KPI tasks for today (or overdue daily)
                $q->where(function ($dailyQ) use ($todayEnd) {
                    $dailyQ->where('period_type', 'daily')
                        ->where(function ($dateQ) use ($todayEnd) {
                            $dateQ->whereDate('task_date', '<=', $todayEnd->toDateString())
                                ->orWhere('due_at', '<=', $todayEnd);
                        });
                })
                // Or any open KPI task due within this week (or already overdue)
                ->orWhere(function ($weekQ) use ($weekEnd) {
                    $weekQ->whereNotNull('due_at')
                        ->where('due_at', '<=', $weekEnd);
                })
                ->orWhere(function ($periodQ) use ($todayStart, $weekEnd) {
                    $periodQ->whereNull('due_at')
                        ->whereNotNull('period_end')
                        ->whereDate('period_end', '>=', $todayStart->toDateString())
                        ->whereDate('period_end', '<=', $weekEnd->toDateString());
                });
            })
            ->orderBy('due_at')
            ->get();

        if ($instances->isEmpty()) {
            $this->info('No open daily or this-week due KPI tasks found.');

            return self::SUCCESS;
        }

        $groupedByUser = $instances->groupBy('user_id');
        $sentCount = 0;

        foreach ($groupedByUser as $userId => $userInstances) {
            /** @var User|null $user */
            $user = $userInstances->first()?->user;
            if (!$user) {
                continue;
            }

            if (!$force) {
                $alreadySentToday = TaskNotification::query()
                    ->where('user_id', $user->id)
                    ->where('type', 'kpi_reminder')
                    ->whereDate('created_at', $now->toDateString())
                    ->exists();

                if ($alreadySentToday) {
                    continue;
                }
            }

            $dailyTasks = $userInstances->filter(function (KpiTaskInstance $inst) use ($todayEnd) {
                if ($inst->period_type === 'daily') {
                    return true;
                }
                if ($inst->due_at && $inst->due_at->lte($todayEnd)) {
                    return true;
                }

                return false;
            });

            $dailyIds = $dailyTasks->pluck('id')->all();

            $thisWeekDueTasks = $userInstances->filter(function (KpiTaskInstance $inst) use ($dailyIds) {
                return !in_array($inst->id, $dailyIds, true);
            });

            $dailyCount = $dailyTasks->count();
            $weekCount = $thisWeekDueTasks->count();

            if ($dailyCount === 0 && $weekCount === 0) {
                continue;
            }

            $parts = [];
            if ($dailyCount > 0) {
                $parts[] = "{$dailyCount} daily KPI " . ($dailyCount === 1 ? 'task' : 'tasks');
            }
            if ($weekCount > 0) {
                $parts[] = "{$weekCount} KPI " . ($weekCount === 1 ? 'task' : 'tasks') . ' due this week';
            }

            $sampleTitles = $userInstances
                ->take(3)
                ->map(fn (KpiTaskInstance $inst) => $inst->template?->title ?: "KPI #{$inst->id}")
                ->implode(', ');

            $title = 'KPI Task Reminder';
            $message = 'You have ' . implode(' and ', $parts) . ': ' . Str::limit($sampleTitles, 120) . '.';

            TaskNotification::create([
                'type' => 'kpi_reminder',
                'title' => $title,
                'message' => $message,
                'user_id' => $user->id,
                'data' => [
                    'daily_count' => $dailyCount,
                    'week_due_count' => $weekCount,
                    'task_instance_ids' => $userInstances->pluck('id')->values()->all(),
                    'reminder_date' => $now->toDateString(),
                ],
            ]);

            $pushService->sendToUser(
                $user,
                $title,
                $message,
                [
                    'type' => 'kpi_reminder',
                    'daily_count' => $dailyCount,
                    'week_due_count' => $weekCount,
                ],
                'kpi-reminders'
            );

            $sentCount++;
        }

        $this->info("Sent KPI reminder notifications to {$sentCount} user(s).");

        return self::SUCCESS;
    }
}
