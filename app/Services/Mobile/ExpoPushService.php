<?php

namespace App\Services\Mobile;

use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class ExpoPushService
{
    public const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

    /**
     * Send a push notification to a single user if they have a registered Expo Push Token.
     */
    public function sendToUser(
        ?User $user,
        string $title,
        string $body,
        array $data = [],
        string $channelId = 'todo-new-tasks'
    ): bool {
        if (!$user || empty($user->expo_push_token)) {
            return false;
        }

        $token = trim((string) $user->expo_push_token);
        if (!str_starts_with($token, 'ExponentPushToken[') && !str_starts_with($token, 'ExpoPushToken[')) {
            return false;
        }

        try {
            $response = Http::timeout(5)
                ->acceptJson()
                ->post(self::EXPO_PUSH_URL, [
                    'to' => $token,
                    'sound' => 'default',
                    'title' => $title,
                    'body' => $body,
                    'channelId' => $channelId,
                    'data' => $data,
                ]);

            return $response->successful();
        } catch (\Throwable $e) {
            Log::warning('Expo push notification dispatch failed', [
                'user_id' => $user->id,
                'error' => $e->getMessage(),
            ]);

            return false;
        }
    }
}
