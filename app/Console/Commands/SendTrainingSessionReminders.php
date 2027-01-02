<?php

namespace App\Console\Commands;

use App\Services\Training\TrainingSessionNotificationService;
use Illuminate\Console\Command;

class SendTrainingSessionReminders extends Command
{
    protected $signature = 'training:send-session-reminders {--session_id= : Limit to a specific training session ID} {--force : Ignore deduplication checks}';

    protected $description = 'Send Burmese notifications to trainees 1 day before and 30 minutes before approved training sessions.';

    public function handle(TrainingSessionNotificationService $notificationService): int
    {
        $sessionId = $this->option('session_id') ? (int) $this->option('session_id') : null;
        $force = (bool) $this->option('force');

        $stats = $notificationService->sendScheduledReminders(
            now: null,
            sessionId: $sessionId,
            force: $force,
        );

        $this->info(
            "Sent training session reminders: {$stats['reminder_1d']} (1-day before), {$stats['reminder_30m']} (30-min before)."
        );

        return self::SUCCESS;
    }
}
