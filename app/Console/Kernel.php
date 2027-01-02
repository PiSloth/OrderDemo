<?php

namespace App\Console;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Console\Kernel as ConsoleKernel;

class Kernel extends ConsoleKernel
{
    /**
     * Define the application's command schedule.
     */
    protected function schedule(Schedule $schedule): void
    {
        // Drain queued jobs (extraction + rate-limited Gemini embeddings) on shared hosting without Supervisor
        $schedule->command('queue:work --queue=default,gemini-embedding --stop-when-empty --tries=3 --timeout=180 --max-time=50')
            ->everyMinute()
            ->withoutOverlapping();

        // Recover stale batches and dispatch next ready Gemini embedding batch respecting global RPM limiter
        $schedule->command('di:dispatch-embedding-batches')
            ->everyMinute()
            ->withoutOverlapping();

        $schedule->command('kpi:generate-instances')->hourly();
        $schedule->command('kpi:send-reminders')
            ->dailyAt('08:30')
            ->timezone(config('app.timezone', 'Asia/Yangon'));
        $schedule->command('training:check-due')->daily();
        $schedule->command('training:send-session-reminders')
            ->everyFiveMinutes()
            ->timezone(config('app.timezone', 'Asia/Yangon'))
            ->withoutOverlapping();
        $schedule->command('orders:process-scheduled')->hourly();
        $schedule->command('meetings:cleanup-temp-chunks')->daily();
        $schedule->command('report-feedback:prune')->daily();

        // Stuck Order Browser Push Notifications (9:15 AM, 11:00 AM, 2:00 PM, 4:00 PM — Mon–Sat, excluding Sunday)
        foreach (config('webpush.order_schedule_times', ['09:15', '11:00', '14:00', '16:00']) as $time) {
            $schedule->command('notifications:send-order-push')
                ->dailyAt($time)
                ->days([1, 2, 3, 4, 5, 6])
                ->timezone(config('webpush.timezone', 'Asia/Yangon'))
                ->withoutOverlapping();
        }
    }

    /**
     * Register the commands for the application.
     */
    protected function commands(): void
    {
        $this->load(__DIR__.'/Commands');

        require base_path('routes/console.php');
    }
}
