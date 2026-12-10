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
        $schedule->command('kpi:generate-instances')->hourly();
        $schedule->command('kpi:send-reminders')
            ->dailyAt('08:30')
            ->timezone(config('app.timezone', 'Asia/Yangon'));
        $schedule->command('training:check-due')->daily();
        $schedule->command('orders:process-scheduled')->hourly();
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
