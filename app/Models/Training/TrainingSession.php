<?php

namespace App\Models\Training;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class TrainingSession extends Model
{
    use HasFactory;

    protected $fillable = [
        'training_id',
        'parent_session_id',
        'trainer_id',
        'session_code',
        'invite_token',
        'title',
        'scheduled_at',
        'start_date',
        'end_date',
        'duration_days',
        'channel', // online, ground
        'training_place_id',
        'venue',
        'meeting_link',
        'schedule_slots',
        'status', // PENDING, OPEN, IN_PROGRESS, COMPLETED, CANCELLED
        'created_by',
        'approved_by',
        'approved_at',
        'approval_notes',
        'completion_reason',
    ];

    protected $casts = [
        'scheduled_at' => 'datetime',
        'start_date' => 'date:Y-m-d',
        'end_date' => 'date:Y-m-d',
        'duration_days' => 'integer',
        'training_place_id' => 'integer',
        'schedule_slots' => 'array',
        'approved_at' => 'datetime',
    ];

    protected $appends = [
        'session_dates',
        'schedule_state',
        'setup_missing',
        'is_setup_complete',
    ];

    protected static function booted(): void
    {
        static::creating(function (TrainingSession $session) {
            if (empty($session->invite_token)) {
                $session->invite_token = self::generateUniqueInviteToken();
            }
        });
    }

    public static function generateUniqueInviteToken(): string
    {
        do {
            $token = Str::random(32);
        } while (self::where('invite_token', $token)->exists());

        return $token;
    }

    public function ensureInviteToken(): string
    {
        if (empty($this->invite_token)) {
            $this->invite_token = self::generateUniqueInviteToken();
            $this->save();
        }

        return $this->invite_token;
    }

    public function training(): BelongsTo
    {
        return $this->belongsTo(Training::class);
    }

    public function parentSession(): BelongsTo
    {
        return $this->belongsTo(TrainingSession::class, 'parent_session_id');
    }

    public function remedialSessions(): HasMany
    {
        return $this->hasMany(TrainingSession::class, 'parent_session_id');
    }

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function place(): BelongsTo
    {
        return $this->belongsTo(TrainingPlace::class, 'training_place_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function participants(): HasMany
    {
        return $this->hasMany(TrainingSessionParticipant::class);
    }

    public function testAttempts(): HasMany
    {
        return $this->hasMany(TestAttempt::class);
    }

    /**
     * Compute array of session dates based on schedule_slots or start_date and duration_days.
     */
    public function getSessionDatesAttribute(): array
    {
        if (is_array($this->schedule_slots) && !empty($this->schedule_slots)) {
            $dates = [];
            foreach ($this->schedule_slots as $slot) {
                if (!empty($slot['date'])) {
                    $dates[] = $slot['date'];
                }
            }
            if (!empty($dates)) {
                return array_values(array_unique($dates));
            }
        }

        $baseDate = $this->start_date ?? ($this->scheduled_at ? $this->scheduled_at->copy()->startOfDay() : now()->startOfDay());
        $days = max(1, (int) ($this->duration_days ?: 1));

        $dates = [];
        for ($i = 0; $i < $days; $i++) {
            $dates[] = $baseDate->copy()->addDays($i)->format('Y-m-d');
        }

        return $dates;
    }

    /**
     * Compute schedule state: upcoming, ongoing, expired, completed, cancelled.
     */
    public function getScheduleStateAttribute(): string
    {
        if ($this->status === 'COMPLETED') {
            return 'completed';
        }
        if ($this->status === 'CANCELLED') {
            return 'cancelled';
        }

        $today = now()->startOfDay();
        $startDate = $this->start_date ? $this->start_date->copy()->startOfDay() : ($this->scheduled_at ? $this->scheduled_at->copy()->startOfDay() : null);
        $endDate = $this->end_date ? $this->end_date->copy()->endOfDay() : null;

        if (!$endDate && $startDate) {
            $days = max(1, (int) ($this->duration_days ?: 1));
            $endDate = $startDate->copy()->addDays($days - 1)->endOfDay();
        }

        if (!$startDate) {
            return 'upcoming';
        }

        if ($today->lt($startDate)) {
            return 'upcoming';
        }

        if ($today->gt($endDate)) {
            return 'expired';
        }

        return 'ongoing';
    }

    /**
     * List required HR settings missing before this session can be opened or approved.
     */
    public function getSetupMissingAttribute(): array
    {
        $missing = [];

        $hasSlotDate = is_array($this->schedule_slots) && collect($this->schedule_slots)
            ->contains(fn($s) => is_array($s) && !empty($s['date']));
        if (!$this->start_date && !$this->scheduled_at && !$hasSlotDate) {
            $missing[] = 'date';
        }

        $hasSlotTrainer = is_array($this->schedule_slots) && collect($this->schedule_slots)
            ->contains(fn($s) => is_array($s) && !empty($s['trainer_id']));
        if (empty($this->trainer_id) && !$hasSlotTrainer) {
            $missing[] = 'trainer';
        }

        if (!in_array($this->channel, ['online', 'ground'], true)) {
            $missing[] = 'channel';
        } elseif ($this->channel === 'online' && trim((string) ($this->meeting_link ?? '')) === '') {
            $missing[] = 'meeting_link';
        } elseif ($this->channel === 'ground' && empty($this->training_place_id)) {
            $missing[] = 'place';
        }

        return $missing;
    }

    public function getIsSetupCompleteAttribute(): bool
    {
        return empty($this->setup_missing);
    }
}

