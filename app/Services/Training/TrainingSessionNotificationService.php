<?php

namespace App\Services\Training;

use App\Models\TaskNotification;
use App\Models\Training\TrainingSession;
use App\Models\User;
use App\Models\WebPushSubscription;
use App\Services\Mobile\ExpoPushService;
use App\Services\Notifications\WebPushService;
use Carbon\Carbon;
use Illuminate\Support\Facades\Log;

class TrainingSessionNotificationService
{
    public const TYPE_APPROVED = 'training_session_approved';
    public const TYPE_REMINDER_1D = 'training_session_reminder_1d';
    public const TYPE_REMINDER_30M = 'training_session_reminder_30m';

    public function __construct(
        protected ExpoPushService $expoPushService,
        protected WebPushService $webPushService,
    ) {}

    public function notifySessionApproved(TrainingSession $session, bool $force = false): int
    {
        $session->loadMissing([
            'training:id,code,title',
            'trainer:id,name',
            'place:id,name,branch_id,location_id',
            'place.branch:id,name',
            'place.location:id,name',
            'participants.user:id,name,suspended,expo_push_token',
        ]);

        if ($session->approved_at === null && $session->status !== 'APPROVED') {
            return 0;
        }

        $tz = config('app.timezone', 'Asia/Yangon');
        $occurrences = $this->extractSessionOccurrences($session, $tz);
        $first = $occurrences[0] ?? null;

        $displayTitle = $this->resolveDisplayTitle($session);
        $dateLabel = $this->formatDateRangeShort($session, $first['date'] ?? null);
        $timeLabel = $this->formatTime12h($first['time'] ?? null);
        $trainerName = $first['trainer_name'] ?? $session->trainer?->name;
        $trainerPart = $trainerName ? "သင်တန်းဆရာ - {$trainerName}၊ " : '';
        $locationLabel = $this->formatLocationBurmese($session);

        $title = 'သင်တန်းအချိန်ဇယား အတည်ပြုပြီးပါပြီ';
        $message = "\"{$displayTitle}\" သင်တန်းကို အတည်ပြုပြီးဖြစ်ပါသည်။ ရက်စွဲ - {$dateLabel}၊ အချိန် - {$timeLabel}၊ {$trainerPart}နေရာ - {$locationLabel}။ သင်တန်းဖိတ်စာနှင့် အသေးစိတ်အချက်အလက်များကို My Skill & Performance တွင် ကြည့်ရှုနိုင်ပါသည်။";

        $dedupeKey = "session:{$session->id}:approved";
        $sent = 0;

        foreach ($session->participants as $participant) {
            $user = $participant->user;
            if (!$this->isNotifiableUser($user)) {
                continue;
            }

            $ok = $this->dispatchToUser(
                user: $user,
                session: $session,
                type: self::TYPE_APPROVED,
                title: $title,
                message: $message,
                slotDate: $first['date'] ?? null,
                slotTime: $first['time'] ?? null,
                dedupeKey: $dedupeKey,
                force: $force,
            );

            if ($ok) {
                $sent++;
            }
        }

        return $sent;
    }

    public function notifyParticipantAddedToApprovedSession(TrainingSession $session, User $user): bool
    {
        if ($session->approved_at === null && $session->status !== 'APPROVED') {
            return false;
        }

        if (!$this->isNotifiableUser($user)) {
            return false;
        }

        $session->loadMissing([
            'training:id,code,title',
            'trainer:id,name',
            'place:id,name,branch_id,location_id',
            'place.branch:id,name',
            'place.location:id,name',
        ]);

        $tz = config('app.timezone', 'Asia/Yangon');
        $occurrences = $this->extractSessionOccurrences($session, $tz);
        $first = $occurrences[0] ?? null;

        $displayTitle = $this->resolveDisplayTitle($session);
        $dateLabel = $this->formatDateRangeShort($session, $first['date'] ?? null);
        $timeLabel = $this->formatTime12h($first['time'] ?? null);
        $trainerName = $first['trainer_name'] ?? $session->trainer?->name;
        $trainerPart = $trainerName ? "သင်တန်းဆရာ - {$trainerName}၊ " : '';
        $locationLabel = $this->formatLocationBurmese($session);

        $title = 'သင်တန်းအချိန်ဇယား အတည်ပြုပြီးပါပြီ';
        $message = "\"{$displayTitle}\" သင်တန်းကို အတည်ပြုပြီးဖြစ်ပါသည်။ ရက်စွဲ - {$dateLabel}၊ အချိန် - {$timeLabel}၊ {$trainerPart}နေရာ - {$locationLabel}။ သင်တန်းဖိတ်စာနှင့် အသေးစိတ်အချက်အလက်များကို My Skill & Performance တွင် ကြည့်ရှုနိုင်ပါသည်။";

        return $this->dispatchToUser(
            user: $user,
            session: $session,
            type: self::TYPE_APPROVED,
            title: $title,
            message: $message,
            slotDate: $first['date'] ?? null,
            slotTime: $first['time'] ?? null,
            dedupeKey: "session:{$session->id}:approved",
            force: false,
        );
    }

    /**
     * Send scheduled Burmese reminders:
     * - 1 day before each training day (starting at 08:30 local time)
     * - 30 minutes before each training day/slot start time
     *
     * @return array{reminder_1d: int, reminder_30m: int}
     */
    public function sendScheduledReminders(?Carbon $now = null, ?int $sessionId = null, bool $force = false): array
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $nowLocal = $now ? $now->copy()->timezone($tz) : Carbon::now($tz);
        $todayStr = $nowLocal->toDateString();
        $tomorrowStr = $nowLocal->copy()->addDay()->toDateString();
        $stats = ['reminder_1d' => 0, 'reminder_30m' => 0];

        $sessions = TrainingSession::query()
            ->whereNotIn('status', ['COMPLETED', 'CANCELLED'])
            ->where(function ($q) {
                $q->whereNotNull('approved_at')
                    ->orWhere('status', 'APPROVED');
            })
            ->when($sessionId, fn ($q) => $q->where('id', $sessionId))
            ->with([
                'training:id,code,title',
                'trainer:id,name',
                'place:id,name,branch_id,location_id',
                'place.branch:id,name',
                'place.location:id,name',
                'participants.user:id,name,suspended,expo_push_token',
            ])
            ->get();

        foreach ($sessions as $session) {
            $occurrences = $this->extractSessionOccurrences($session, $tz);
            if (empty($occurrences)) {
                continue;
            }

            $displayTitle = $this->resolveDisplayTitle($session);
            $locationLabel = $this->formatLocationBurmese($session);

            foreach ($occurrences as $occ) {
                $slotDate = $occ['date'];
                $slotTime = $occ['time'];
                $timeLabel = $this->formatTime12h($slotTime);
                $dateLabel = $this->formatDateShort($slotDate);
                $trainerName = $occ['trainer_name'] ?? $session->trainer?->name;
                $trainerPart = $trainerName ? "သင်တန်းဆရာ - {$trainerName}၊ " : '';

                // 1) 1 day before training day (send from 08:30 AM onward)
                if ($slotDate === $tomorrowStr && ($force || $nowLocal->format('H:i') >= '08:30')) {
                    $title = 'မနက်ဖြန် သင်တန်းတက်ရောက်ရန် သတိပေးချက်';
                    $message = "မနက်ဖြန် ({$dateLabel}) တွင် \"{$displayTitle}\" သင်တန်း ရှိပါသည်။ အချိန် - {$timeLabel}၊ {$trainerPart}နေရာ - {$locationLabel}။ ကြိုတင်ပြင်ဆင်ထားပါရန် သတိပေးအပ်ပါသည်။";
                    $dedupeKey = "session:{$session->id}:1d:{$slotDate}";

                    foreach ($session->participants as $participant) {
                        $user = $participant->user;
                        if (!$this->isNotifiableUser($user)) {
                            continue;
                        }

                        if ($this->dispatchToUser(
                            user: $user,
                            session: $session,
                            type: self::TYPE_REMINDER_1D,
                            title: $title,
                            message: $message,
                            slotDate: $slotDate,
                            slotTime: $slotTime,
                            dedupeKey: $dedupeKey,
                            force: $force,
                        )) {
                            $stats['reminder_1d']++;
                        }
                    }
                }

                // 2) At training day, 30 minutes before start (0 < mins <= 35)
                if ($slotDate === $todayStr && $slotTime) {
                    try {
                        $slotStart = Carbon::createFromFormat('Y-m-d H:i', "{$slotDate} {$slotTime}", $tz);
                    } catch (\Throwable) {
                        continue;
                    }

                    $minsUntilStart = $nowLocal->diffInMinutes($slotStart, false);
                    if ($force || ($minsUntilStart > 0 && $minsUntilStart <= 35)) {
                        $title = 'သင်တန်းစတင်ရန် မိနစ် ၃၀ သာလိုတော့သည်';
                        $message = "\"{$displayTitle}\" သင်တန်းသည် {$timeLabel} တွင် စတင်တော့မည်ဖြစ်ပါသည်။ နေရာ - {$locationLabel}။ အချိန်မီ (၁၀ မိနစ်ကြိုတင်၍) တက်ရောက်ပေးပါရန် သတိပေးအပ်ပါသည်။";
                        $dedupeKey = "session:{$session->id}:30m:{$slotDate}:{$slotTime}";

                        foreach ($session->participants as $participant) {
                            $user = $participant->user;
                            if (!$this->isNotifiableUser($user)) {
                                continue;
                            }

                            if ($this->dispatchToUser(
                                user: $user,
                                session: $session,
                                type: self::TYPE_REMINDER_30M,
                                title: $title,
                                message: $message,
                                slotDate: $slotDate,
                                slotTime: $slotTime,
                                dedupeKey: $dedupeKey,
                                force: $force,
                            )) {
                                $stats['reminder_30m']++;
                            }
                        }
                    }
                }
            }
        }

        return $stats;
    }

    protected function dispatchToUser(
        User $user,
        TrainingSession $session,
        string $type,
        string $title,
        string $message,
        ?string $slotDate,
        ?string $slotTime,
        string $dedupeKey,
        bool $force = false,
    ): bool {
        if (!$force) {
            $exists = TaskNotification::query()
                ->where('user_id', $user->id)
                ->where('type', $type)
                ->where('data->dedupe_key', $dedupeKey)
                ->exists();

            if ($exists) {
                return false;
            }
        }

        $data = [
            'type' => $type,
            'session_id' => $session->id,
            'session_code' => $session->session_code,
            'invite_token' => $session->invite_token,
            'channel' => $session->channel,
            'meeting_link' => $session->channel === 'online' ? $session->meeting_link : null,
            'slot_date' => $slotDate,
            'slot_time' => $slotTime,
            'dedupe_key' => $dedupeKey,
        ];

        TaskNotification::create([
            'user_id' => $user->id,
            'type' => $type,
            'title' => $title,
            'message' => $message,
            'data' => $data,
            'read' => false,
        ]);

        try {
            $this->expoPushService->sendToUser(
                $user,
                $title,
                $message,
                $data,
                'training-reminders'
            );
        } catch (\Throwable $e) {
            Log::warning('Training Expo push failed', [
                'user_id' => $user->id,
                'session_id' => $session->id,
                'type' => $type,
                'error' => $e->getMessage(),
            ]);
        }

        if ($this->webPushService->isConfigured()) {
            try {
                $subs = WebPushSubscription::query()
                    ->where('user_id', $user->id)
                    ->get();

                if ($subs->isNotEmpty()) {
                    $this->webPushService->sendPayloadsToSubscriptions($subs, [[
                        'title' => $title,
                        'body' => $message,
                        'url' => '/training/my-trainings',
                        'tag' => $dedupeKey,
                        'icon' => '/images/logo.png',
                        'badge' => '/images/logo.png',
                    ]]);
                }
            } catch (\Throwable $e) {
                Log::warning('Training WebPush failed', [
                    'user_id' => $user->id,
                    'session_id' => $session->id,
                    'type' => $type,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return true;
    }

    protected function isNotifiableUser(?User $user): bool
    {
        return $user !== null && empty($user->suspended);
    }

    protected function resolveDisplayTitle(TrainingSession $session): string
    {
        $title = trim((string) ($session->title ?: $session->training?->title ?: 'သင်တန်း'));
        return $title !== '' ? $title : 'သင်တန်း';
    }

    protected function formatLocationBurmese(TrainingSession $session): string
    {
        if ($session->channel === 'online') {
            return 'အွန်လိုင်း (Online)';
        }

        if ($session->channel === 'ground') {
            $parts = array_filter([
                $session->place?->full_label,
                $session->venue ? trim((string) $session->venue) : null,
            ]);
            return !empty($parts) ? implode(' · ', $parts) : 'သင်တန်းခန်းမ (သတ်မှတ်ရန်)';
        }

        return 'သတ်မှတ်ရန်';
    }

    protected function formatTime12h(?string $time): string
    {
        if (!$time || trim($time) === '') {
            return 'သတ်မှတ်ရန်';
        }
        if (preg_match('/^(\d{1,2}):(\d{2})/', trim($time), $m)) {
            $hour = (int) $m[1];
            $minute = $m[2];
            $suffix = $hour >= 12 ? 'PM' : 'AM';
            $h12 = $hour % 12 ?: 12;
            return "{$h12}:{$minute} {$suffix}";
        }
        return trim($time);
    }

    protected function formatDateShort(?string $date): string
    {
        if (!$date || trim($date) === '') {
            return 'သတ်မှတ်ရန်';
        }
        try {
            return Carbon::parse($date)->format('d M Y');
        } catch (\Throwable) {
            return $date;
        }
    }

    protected function formatDateRangeShort(TrainingSession $session, ?string $fallbackDate = null): string
    {
        $start = $session->start_date
            ? $session->start_date->format('Y-m-d')
            : ($session->scheduled_at ? $session->scheduled_at->format('Y-m-d') : $fallbackDate);
        $end = $session->end_date ? $session->end_date->format('Y-m-d') : null;

        if (!$start) {
            return 'သတ်မှတ်ရန်';
        }

        if ($end && $end !== $start) {
            return $this->formatDateShort($start) . ' – ' . $this->formatDateShort($end);
        }

        return $this->formatDateShort($start);
    }

    /**
     * Extract non-completed session date/time occurrences.
     *
     * @return array<int, array{date: string, time: string, trainer_name: ?string}>
     */
    protected function extractSessionOccurrences(TrainingSession $session, string $tz): array
    {
        $defaultTime = $session->scheduled_at
            ? $session->scheduled_at->copy()->timezone($tz)->format('H:i')
            : '09:00';

        $slots = is_array($session->schedule_slots) ? $session->schedule_slots : [];
        if (!empty($slots)) {
            $out = [];
            foreach ($slots as $slot) {
                if (!is_array($slot)) {
                    continue;
                }
                if (($slot['status'] ?? 'PENDING') === 'COMPLETED') {
                    continue;
                }
                $date = trim((string) ($slot['date'] ?? ''));
                if ($date === '') {
                    continue;
                }
                $timeRaw = trim((string) ($slot['time'] ?? ''));
                $time = preg_match('/^(\d{1,2}):(\d{2})/', $timeRaw, $m)
                    ? sprintf('%02d:%02d', (int) $m[1], (int) $m[2])
                    : $defaultTime;

                $out[] = [
                    'date' => substr($date, 0, 10),
                    'time' => $time,
                    'trainer_name' => !empty($slot['trainer_name']) ? (string) $slot['trainer_name'] : $session->trainer?->name,
                ];
            }
            if (!empty($out)) {
                return $out;
            }
        }

        if (!$session->start_date && !$session->scheduled_at) {
            return [];
        }

        $out = [];
        foreach ($session->session_dates as $dateStr) {
            if (!is_string($dateStr) || trim($dateStr) === '') {
                continue;
            }
            $out[] = [
                'date' => substr($dateStr, 0, 10),
                'time' => $defaultTime,
                'trainer_name' => $session->trainer?->name,
            ];
        }

        return $out;
    }
}
