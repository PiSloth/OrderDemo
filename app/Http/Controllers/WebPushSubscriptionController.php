<?php

namespace App\Http\Controllers;

use App\Models\WebPushSubscription;
use App\Services\Notifications\WebPushService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WebPushSubscriptionController extends Controller
{
    public function __construct(
        protected WebPushService $webPushService,
    ) {}

    public function status(Request $request): JsonResponse
    {
        $user = $request->user();
        $count = WebPushSubscription::where('user_id', $user->id)->count();

        return response()->json([
            'configured' => $this->webPushService->isConfigured(),
            'vapid_public_key' => $this->webPushService->publicKey(),
            'subscribed' => $count > 0,
            'subscription_count' => $count,
            'schedule_times' => config('webpush.order_schedule_times', ['09:15', '11:00', '14:00', '16:00']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'endpoint' => ['required', 'string', 'max:500', 'url'],
            'keys.p256dh' => ['required', 'string', 'max:255'],
            'keys.auth' => ['required', 'string', 'max:255'],
            'content_encoding' => ['nullable', 'string', 'max:32'],
        ]);

        $user = $request->user();
        $endpoint = $validated['endpoint'];
        $hash = WebPushSubscription::hashEndpoint($endpoint);

        $subscription = WebPushSubscription::updateOrCreate(
            ['endpoint_hash' => $hash],
            [
                'user_id' => $user->id,
                'endpoint' => $endpoint,
                'public_key' => $validated['keys']['p256dh'],
                'auth_token' => $validated['keys']['auth'],
                'content_encoding' => $validated['content_encoding'] ?? 'aesgcm',
                'user_agent' => substr((string) $request->userAgent(), 0, 255),
            ]
        );

        return response()->json([
            'message' => 'Browser push alerts enabled.',
            'subscription_id' => $subscription->id,
        ]);
    }

    public function test(Request $request): JsonResponse
    {
        $user = $request->user();

        if (!$this->webPushService->isConfigured()) {
            return response()->json([
                'message' => 'Web Push VAPID keys are not configured on the server.',
            ], 422);
        }

        $subscriptions = WebPushSubscription::where('user_id', $user->id)->get();
        if ($subscriptions->isEmpty()) {
            return response()->json([
                'message' => 'No active browser push subscription found for your account.',
            ], 422);
        }

        $payloads = $this->webPushService->buildStuckOrderPayloadsForUser($user);
        if (empty($payloads)) {
            $payloads = [[
                'title' => 'Order Alerts Connected',
                'body' => 'Browser notifications are active. You have no stuck orders (> 24h) right now.',
                'url' => '/notifications',
                'tag' => 'order-push-test',
                'icon' => '/images/logo.png',
                'badge' => '/images/logo.png',
            ]];
        }

        $stats = $this->webPushService->sendPayloadsToSubscriptions($subscriptions, $payloads);

        return response()->json([
            'message' => $stats['sent'] > 0
                ? 'Test browser notification sent.'
                : 'Could not deliver test notification. Please re-enable browser alerts.',
            'stats' => $stats,
        ]);
    }
}
