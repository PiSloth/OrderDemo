<?php

namespace App\Services\Notifications;

use App\Models\User;
use App\Models\WebPushSubscription;
use App\Services\Notifications\Sources\OrderNotificationSource;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;

class WebPushService
{
    public function __construct(
        protected OrderNotificationSource $orderSource,
    ) {}

    public function publicKey(): string
    {
        return (string) config('webpush.vapid.public_key', '');
    }

    public function isConfigured(): bool
    {
        return $this->publicKey() !== ''
            && (string) config('webpush.vapid.private_key', '') !== '';
    }

    /**
     * Build 1 grouped browser push payload per Order status that has stuck orders (> 24h by default).
     *
     * @param  array<string, mixed>  $filters
     * @return array<int, array<string, mixed>>
     */
    public function buildStuckOrderPayloadsForUser(User $user, array $filters = []): array
    {
        $stuckBuckets = config('webpush.order_stuck_buckets', [
            'over_7_days',
            '3_to_7_days',
            '1_to_3_days',
        ]);

        $summary = $this->orderSource->getSummary($user, $filters);
        $payloads = [];

        foreach ($summary['statuses'] ?? [] as $status) {
            $stuckParts = [];
            $stuckCount = 0;

            foreach ($status['delay_groups'] ?? [] as $group) {
                if (!in_array($group['key'], $stuckBuckets, true)) {
                    continue;
                }
                $cnt = (int) ($group['count'] ?? 0);
                if ($cnt > 0) {
                    $stuckCount += $cnt;
                    $stuckParts[] = "{$group['short_label']}: {$cnt}";
                }
            }

            if ($stuckCount === 0) {
                continue;
            }

            $noun = $stuckCount === 1 ? 'order' : 'orders';
            $breakdown = implode(' · ', $stuckParts);

            $payloads[] = [
                'title' => "{$status['label']}: {$stuckCount} stuck {$noun}",
                'body' => "{$breakdown} — Click to open {$status['action_label']}.",
                'url' => $status['workflow_url'],
                'tag' => "order-stuck-status-{$status['status_id']}",
                'icon' => '/images/logo.png',
                'badge' => '/images/logo.png',
                'status_id' => (int) $status['status_id'],
                'stuck_count' => $stuckCount,
            ];
        }

        return $payloads;
    }

    /**
     * Send an array of JSON notification payloads to a collection of WebPushSubscription records.
     *
     * @param  Collection<int, WebPushSubscription>  $subscriptions
     * @param  array<int, array<string, mixed>>  $payloads
     * @return array{sent: int, failed: int, expired_removed: int}
     */
    public function sendPayloadsToSubscriptions(Collection $subscriptions, array $payloads): array
    {
        $stats = ['sent' => 0, 'failed' => 0, 'expired_removed' => 0];

        if ($subscriptions->isEmpty() || empty($payloads) || !$this->isConfigured()) {
            return $stats;
        }

        $webPush = $this->makeWebPushClient();
        $subByEndpoint = [];

        foreach ($subscriptions as $sub) {
            $subByEndpoint[$sub->endpoint] = $sub;
            $pushSub = Subscription::create([
                'endpoint' => $sub->endpoint,
                'publicKey' => $sub->public_key,
                'authToken' => $sub->auth_token,
                'contentEncoding' => $sub->content_encoding ?: 'aesgcm',
            ]);

            foreach ($payloads as $payload) {
                $webPush->queueNotification(
                    $pushSub,
                    json_encode($payload, JSON_UNESCAPED_UNICODE)
                );
            }
        }

        $notifiedIds = [];
        $expiredIds = [];

        foreach ($webPush->flush() as $report) {
            $endpoint = $report->getRequest()->getUri()->__toString();
            $sub = $subByEndpoint[$endpoint] ?? null;

            if ($report->isSuccess()) {
                $stats['sent']++;
                if ($sub) {
                    $notifiedIds[$sub->id] = true;
                }
            } else {
                $stats['failed']++;
                if ($report->isSubscriptionExpired() && $sub) {
                    $expiredIds[$sub->id] = true;
                } else {
                    Log::warning('Web Push delivery failed', [
                        'endpoint' => substr($endpoint, 0, 120),
                        'reason' => $report->getReason(),
                    ]);
                }
            }
        }

        if (!empty($expiredIds)) {
            $deleted = WebPushSubscription::whereIn('id', array_keys($expiredIds))->delete();
            $stats['expired_removed'] = $deleted;
        }

        if (!empty($notifiedIds)) {
            $validNotified = array_diff(array_keys($notifiedIds), array_keys($expiredIds));
            if (!empty($validNotified)) {
                WebPushSubscription::whereIn('id', $validNotified)->update([
                    'last_notified_at' => now(),
                ]);
            }
        }

        return $stats;
    }

    protected function makeWebPushClient(): WebPush
    {
        if (!getenv('OPENSSL_CONF')) {
            $phpDir = dirname(PHP_BINARY);
            foreach ([
                $phpDir . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf',
                $phpDir . DIRECTORY_SEPARATOR . 'openssl.cnf',
            ] as $path) {
                if (is_file($path)) {
                    putenv("OPENSSL_CONF={$path}");
                    break;
                }
            }
        }

        return new WebPush([
            'VAPID' => [
                'subject' => (string) config('webpush.vapid.subject', 'mailto:admin@localhost'),
                'publicKey' => $this->publicKey(),
                'privateKey' => (string) config('webpush.vapid.private_key', ''),
            ],
        ]);
    }
}
