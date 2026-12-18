<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\Notifications\WebPushService;
use Illuminate\Console\Command;

class SendStuckOrderBrowserPush extends Command
{
    protected $signature = 'notifications:send-order-push
        {--user= : Send only for a specific user ID}
        {--dry-run : Preview payloads without sending pushes}
        {--force : Run even on Sunday}';

    protected $description = 'Send scheduled Web Push browser notifications for stuck orders (> 24h) grouped by status (Mon-Sat).';

    public function handle(WebPushService $webPushService): int
    {
        $tz = (string) config('webpush.timezone', 'Asia/Yangon');
        $now = now($tz);

        if ($now->isSunday() && !$this->option('force')) {
            $this->info("Skipping stuck order push on Sunday ({$now->toDateTimeString()} {$tz}).");
            return self::SUCCESS;
        }

        if (!$this->option('dry-run') && !$webPushService->isConfigured()) {
            $this->warn('VAPID keys are not configured. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in .env.');
            return self::FAILURE;
        }

        $userQuery = User::query()
            ->where(function ($q) {
                $q->where('suspended', false)->orWhereNull('suspended');
            })
            ->whereHas('webPushSubscriptions')
            ->with('webPushSubscriptions');

        if ($this->option('user')) {
            $userQuery->where('id', (int) $this->option('user'));
        }

        $users = $userQuery->get();

        if ($users->isEmpty()) {
            $this->info('No subscribed users found.');
            return self::SUCCESS;
        }

        $totalSent = 0;
        $totalFailed = 0;
        $totalExpired = 0;
        $usersNotified = 0;

        foreach ($users as $user) {
            $payloads = $webPushService->buildStuckOrderPayloadsForUser($user);
            if (empty($payloads)) {
                continue;
            }

            $usersNotified++;

            if ($this->option('dry-run')) {
                $this->line("User #{$user->id} ({$user->name}) — " . count($payloads) . ' status push(es):');
                foreach ($payloads as $p) {
                    $this->line("  - [{$p['tag']}] {$p['title']} | {$p['body']} -> {$p['url']}");
                }
                continue;
            }

            $stats = $webPushService->sendPayloadsToSubscriptions($user->webPushSubscriptions, $payloads);
            $totalSent += $stats['sent'];
            $totalFailed += $stats['failed'];
            $totalExpired += $stats['expired_removed'];
        }

        if ($this->option('dry-run')) {
            $this->info("Dry run complete. {$usersNotified} user(s) would be notified.");
            return self::SUCCESS;
        }

        $this->info("Stuck order push complete: users={$usersNotified}, sent={$totalSent}, failed={$totalFailed}, expired_removed={$totalExpired}.");

        return self::SUCCESS;
    }
}
