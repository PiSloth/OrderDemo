<?php

return [
    'vapid' => [
        'subject' => env('VAPID_SUBJECT', env('APP_URL', 'mailto:admin@localhost')),
        'public_key' => env('VAPID_PUBLIC_KEY', ''),
        'private_key' => env('VAPID_PRIVATE_KEY', ''),
    ],

    /*
    |--------------------------------------------------------------------------
    | Order Stuck Push Reminder Schedule
    |--------------------------------------------------------------------------
    | Stuck threshold: orders delayed beyond these delay_buckets (> 24 hours).
    */
    'order_stuck_buckets' => [
        'over_7_days',
        '3_to_7_days',
        '1_to_3_days',
    ],

    'order_schedule_times' => [
        '09:15',
        '11:00',
        '14:00',
        '16:00',
    ],

    'timezone' => env('APP_TIMEZONE', 'Asia/Yangon'),
];
