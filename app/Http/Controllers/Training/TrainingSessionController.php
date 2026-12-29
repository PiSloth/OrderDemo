<?php

namespace App\Http\Controllers\Training;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\Training\TestAttempt;
use App\Models\Training\Training;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingPlace;
use App\Models\Training\TrainingSession;
use App\Models\Training\TrainingSessionParticipant;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class TrainingSessionController extends Controller
{
    /**
     * Apply HR follow-up time/readiness tab filter to a TrainingSession query.
     */
    protected function applyTimeFilter(Builder $query, string $timeFilter): void
    {
        $today = now()->toDateString();

        if ($timeFilter === 'ongoing') {
            $query->whereNotIn('status', ['COMPLETED', 'CANCELLED'])
                ->where(function ($q) use ($today) {
                    $q->where(function ($sub) use ($today) {
                        $sub->whereNotNull('start_date')
                            ->where('start_date', '<=', $today)
                            ->where(function ($sub2) use ($today) {
                                $sub2->whereNull('end_date')->orWhere('end_date', '>=', $today);
                            });
                    })->orWhere(function ($sub) use ($today) {
                        $sub->whereNull('start_date')->whereDate('scheduled_at', $today);
                    })->orWhere('status', 'IN_PROGRESS');
                });
        } elseif ($timeFilter === 'upcoming') {
            $query->whereNotIn('status', ['COMPLETED', 'CANCELLED', 'IN_PROGRESS'])
                ->where(function ($q) use ($today) {
                    $q->where(function ($sub) use ($today) {
                        $sub->whereNotNull('start_date')->where('start_date', '>', $today);
                    })->orWhere(function ($sub) {
                        $sub->whereNull('start_date')->where('scheduled_at', '>', now());
                    });
                });
        } elseif ($timeFilter === 'needs_setup') {
            $query->whereNotIn('status', ['COMPLETED', 'CANCELLED'])
                ->where(function ($q) use ($today) {
                    $q->whereNull('trainer_id')
                        ->orWhereNull('channel')
                        ->orWhereNotIn('channel', ['online', 'ground'])
                        ->orWhere(function ($sub) {
                            $sub->where('channel', 'online')
                                ->where(function ($sub2) {
                                    $sub2->whereNull('meeting_link')
                                        ->orWhereRaw("TRIM(meeting_link) = ''");
                                });
                        })
                        ->orWhere(function ($sub) {
                            $sub->where('channel', 'ground')
                                ->whereNull('training_place_id');
                        })
                        ->orWhereNull('approved_at')
                        ->orWhere(function ($sub) use ($today) {
                            $sub->whereNotNull('end_date')->where('end_date', '<', $today);
                        })
                        ->orWhere(function ($sub) use ($today) {
                            $sub->whereNull('end_date')
                                ->whereNotNull('start_date')
                                ->where('start_date', '<', $today);
                        });
                });
        } elseif ($timeFilter === 'completed') {
            $query->where(function ($q) use ($today) {
                $q->whereIn('status', ['COMPLETED', 'CANCELLED'])
                    ->orWhere(function ($sub) use ($today) {
                        $sub->whereNotNull('end_date')->where('end_date', '<', $today);
                    })
                    ->orWhere(function ($sub) use ($today) {
                        $sub->whereNull('end_date')
                            ->whereNotNull('start_date')
                            ->where('start_date', '<', $today);
                    });
            });
        }
    }

    /**
     * Validate conditional channel requirements and HR readiness gate.
     * Returns an associative array of validation errors (empty when valid).
     */
    protected function validateChannelAndReadiness(array $data): array
    {
        $errors = [];
        $channel = $data['channel'] ?? null;
        $status = $data['status'] ?? 'PENDING';
        $requiresReadiness = in_array($status, ['OPEN', 'IN_PROGRESS'], true);

        $hasDate = !empty($data['start_date'])
            || !empty($data['scheduled_at'])
            || collect($data['schedule_slots'] ?? [])->contains(fn($s) => is_array($s) && !empty($s['date']));

        $hasTrainer = !empty($data['trainer_id'])
            || collect($data['schedule_slots'] ?? [])->contains(fn($s) => is_array($s) && !empty($s['trainer_id']));

        if ($channel === 'online') {
            if (trim((string) ($data['meeting_link'] ?? '')) === '') {
                $errors['meeting_link'] = 'Meeting link is required for online training sessions.';
            }
        } elseif ($channel === 'ground') {
            if (empty($data['training_place_id'])) {
                $errors['training_place_id'] = 'Physical place is required for on-ground training sessions.';
            }
        } elseif ($requiresReadiness) {
            $errors['channel'] = 'Select a delivery channel (Online or On-Ground) before opening this session.';
        }

        if ($requiresReadiness) {
            if (!$hasDate) {
                $errors['start_date'] = 'Training date is required before opening this session.';
            }
            if (!$hasTrainer) {
                $errors['trainer_id'] = 'Assign a trainer before opening this session.';
            }
        }

        return $errors;
    }

    /**
     * Attended participants who have not yet completed a graded PASS/FAIL test attempt.
     */
    protected function getPendingTestAttendedParticipants(TrainingSession $session)
    {
        $session->loadMissing(['participants.user:id,name', 'participants.assignment.testAttempts']);

        return $session->participants->filter(function ($p) {
            if ($p->attendance_status !== 'ATTENDED') {
                return false;
            }
            $attempts = $p->assignment?->testAttempts ?? collect();
            $hasFinalResult = $attempts->contains(function ($att) {
                return $att->submitted_at !== null && in_array($att->result, ['PASSED', 'FAILED'], true);
            });
            return !$hasFinalResult;
        })->values();
    }

    /**
     * Reject date/time changes for any slot where attendance has already been recorded.
     */
    protected function validateLockedSlotDateTime(TrainingSession $session, array $validated): ?string
    {
        $session->loadMissing(['participants']);

        $recordedDates = [];
        foreach ($session->participants as $p) {
            $daily = is_array($p->daily_attendance) ? $p->daily_attendance : [];
            foreach ($daily as $dateStr => $entry) {
                if (is_array($entry) && !empty($entry['status'])) {
                    $recordedDates[$dateStr] = true;
                }
            }
        }

        if (empty($recordedDates)) {
            return null;
        }

        $oldSlots = is_array($session->schedule_slots) ? $session->schedule_slots : [];
        $newSlots = is_array($validated['schedule_slots'] ?? null) ? $validated['schedule_slots'] : [];

        if (!empty($oldSlots)) {
            $newById = [];
            foreach ($newSlots as $ns) {
                if (!empty($ns['id'])) {
                    $newById[(string) $ns['id']] = $ns;
                }
            }

            foreach ($oldSlots as $idx => $oldSlot) {
                $oldDate = (string) ($oldSlot['date'] ?? '');
                if ($oldDate === '' || !isset($recordedDates[$oldDate])) {
                    continue;
                }

                $oldTime = (string) ($oldSlot['time'] ?? '');
                $match = !empty($oldSlot['id']) && isset($newById[(string) $oldSlot['id']])
                    ? $newById[(string) $oldSlot['id']]
                    : ($newSlots[$idx] ?? null);

                if (
                    !$match ||
                    (string) ($match['date'] ?? '') !== $oldDate ||
                    (string) ($match['time'] ?? '') !== $oldTime
                ) {
                    return "Cannot change date or time for slot {$oldDate} because attendance has already been recorded.";
                }
            }
        } elseif ($session->start_date) {
            $oldStart = $session->start_date->format('Y-m-d');
            if (isset($recordedDates[$oldStart])) {
                $newStart = isset($validated['start_date']) ? substr((string) $validated['start_date'], 0, 10) : $oldStart;
                if ($newStart !== $oldStart) {
                    return "Cannot change date for {$oldStart} because attendance has already been recorded.";
                }
            }
        }

        return null;
    }

    /**
     * Require a completion reason when completing a session while attended participants still have pending tests.
     */
    protected function validateCompletionRequirement(
        TrainingSession $session,
        string $targetStatus,
        ?string $completionReason
    ): ?string {
        if ($targetStatus !== 'COMPLETED') {
            return null;
        }

        $pending = $this->getPendingTestAttendedParticipants($session);
        if ($pending->isNotEmpty() && trim((string) ($completionReason ?? '')) === '') {
            $count = $pending->count();
            return "Completion reason is required because {$count} attended participant(s) still have pending tests.";
        }

        return null;
    }

    protected function normalizeChannelFields(array &$validated): void
    {
        $channel = $validated['channel'] ?? null;
        if ($channel === 'online') {
            $validated['training_place_id'] = null;
            $validated['venue'] = null;
            $validated['meeting_link'] = isset($validated['meeting_link']) ? trim((string) $validated['meeting_link']) : null;
        } elseif ($channel === 'ground') {
            $validated['meeting_link'] = null;
            $validated['venue'] = isset($validated['venue']) ? trim((string) $validated['venue']) : null;
        }
    }

    protected function loadSupportingProps(Request $request): array
    {
        $trainings = Training::query()
            ->where('status', 'active')
            ->orderBy('title')
            ->get(['id', 'code', 'title', 'duration_days', 'passing_score']);

        $trainers = User::query()
            ->where('suspended', false)
            ->orderBy('name')
            ->get(['id', 'name', 'email']);

        $allActiveUsers = User::query()
            ->where('suspended', false)
            ->with(['department:id,name', 'officePosition:id,name', 'branch:id,name'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'department_id', 'office_position_id', 'branch_id']);

        $departments = Department::orderBy('name')->get(['id', 'name']);

        $places = TrainingPlace::query()
            ->with(['branch:id,name', 'location:id,name'])
            ->where('is_active', true)
            ->orderBy('name')
            ->get();

        $branches = Branch::orderBy('name')->get(['id', 'name']);
        $locations = Location::orderBy('name')->get(['id', 'name', 'address']);

        return [
            'trainings' => $trainings,
            'trainers' => $trainers,
            'allActiveUsers' => $allActiveUsers,
            'departments' => $departments,
            'places' => $places,
            'branches' => $branches,
            'locations' => $locations,
            'auth_user' => [
                'id' => $request->user()?->id,
                'name' => $request->user()?->name,
            ],
            'statuses' => ['PENDING', 'OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
            'today_date' => now()->toDateString(),
            'permissions' => [
                'can_read' => $request->user()?->can('training-session.read') ?? false,
                'can_create' => $request->user()?->can('training-session.create') ?? false,
                'can_update' => $request->user()?->can('training-session.update') ?? false,
                'can_delete' => $request->user()?->can('training-session.delete') ?? false,
            ],
        ];
    }

    public function index(Request $request): Response
    {
        $status = $request->input('status');
        $timeFilter = (string) $request->input('time_filter', 'all');
        if (!in_array($timeFilter, ['all', 'ongoing', 'upcoming', 'needs_setup', 'completed'], true)) {
            $timeFilter = 'all';
        }
        $channel = $request->input('channel');
        $placeId = $request->input('training_place_id');
        $trainingId = $request->input('training_id');
        $trainerId = $request->input('trainer_id');
        $search = trim((string) $request->input('search', ''));
        $perPage = (int) $request->input('per_page', 20);
        if ($perPage < 1 || $perPage > 100) {
            $perPage = 20;
        }

        // Compute live HR summary counts across all sessions
        $counts = [
            'all' => TrainingSession::query()->count(),
            'ongoing' => tap(TrainingSession::query(), fn($q) => $this->applyTimeFilter($q, 'ongoing'))->count(),
            'upcoming' => tap(TrainingSession::query(), fn($q) => $this->applyTimeFilter($q, 'upcoming'))->count(),
            'needs_setup' => tap(TrainingSession::query(), fn($q) => $this->applyTimeFilter($q, 'needs_setup'))->count(),
            'completed' => tap(TrainingSession::query(), fn($q) => $this->applyTimeFilter($q, 'completed'))->count(),
        ];

        $query = TrainingSession::query()
            ->with([
                'training:id,code,title,duration_days,passing_score',
                'trainer:id,name,email',
                'creator:id,name',
                'approver:id,name',
                'parentSession:id,session_code,title',
                'place.branch:id,name',
                'place.location:id,name',
                'participants.user.department:id,name',
                'participants.user.officePosition:id,name',
                'participants.assignment.latestAttempt',
                'participants.assignment.testAttempts',
            ])
            ->withCount([
                'participants',
                'participants as attended_count' => fn($q) => $q->where('attendance_status', 'ATTENDED'),
                'testAttempts as attempt_results_count' => function ($q) {
                    $q->whereNotNull('submitted_at')->orWhereIn('result', ['PASSED', 'FAILED']);
                },
            ]);

        if ($status) {
            $query->where('status', $status);
        }

        if ($channel && in_array($channel, ['online', 'ground'], true)) {
            $query->where('channel', $channel);
        }

        if ($placeId) {
            $query->where('training_place_id', (int) $placeId);
        }

        if ($trainingId) {
            $query->where('training_id', (int) $trainingId);
        }

        if ($trainerId) {
            $query->where('trainer_id', (int) $trainerId);
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('session_code', 'like', "%{$search}%")
                    ->orWhere('title', 'like', "%{$search}%")
                    ->orWhere('venue', 'like', "%{$search}%")
                    ->orWhereHas('training', fn($sub) => $sub->where('title', 'like', "%{$search}%")->orWhere('code', 'like', "%{$search}%"))
                    ->orWhereHas('trainer', fn($sub) => $sub->where('name', 'like', "%{$search}%"))
                    ->orWhereHas('place', fn($sub) => $sub->where('name', 'like', "%{$search}%"));
            });
        }

        $this->applyTimeFilter($query, $timeFilter);

        $sessions = $query
            ->orderByRaw('CASE WHEN start_date IS NULL THEN 1 ELSE 0 END')
            ->orderByDesc('start_date')
            ->orderByDesc('id')
            ->paginate($perPage)
            ->withQueryString();

        $trainings = Training::query()->where('status', 'active')->orderBy('title')->get(['id', 'code', 'title', 'duration_days']);
        $trainers = User::query()->where('suspended', false)->orderBy('name')->get(['id', 'name', 'email']);
        $places = TrainingPlace::query()
            ->with(['branch:id,name', 'location:id,name'])
            ->where('is_active', true)
            ->orderBy('name')
            ->get();

        return Inertia::render('Training/Sessions/Index', [
            'sessions' => $sessions,
            'counts' => $counts,
            'trainings' => $trainings,
            'trainers' => $trainers,
            'places' => $places,
            'statuses' => ['PENDING', 'OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
            'today_date' => now()->toDateString(),
            'permissions' => [
                'can_read' => $request->user()?->can('training-session.read') ?? false,
                'can_create' => $request->user()?->can('training-session.create') ?? false,
                'can_update' => $request->user()?->can('training-session.update') ?? false,
                'can_delete' => $request->user()?->can('training-session.delete') ?? false,
            ],
            'filters' => [
                'status' => $status,
                'time_filter' => $timeFilter,
                'channel' => $channel,
                'training_place_id' => $placeId,
                'training_id' => $trainingId,
                'trainer_id' => $trainerId,
                'search' => $search !== '' ? $search : null,
            ],
        ]);
    }

    public function create(Request $request): Response
    {
        return Inertia::render('Training/Sessions/Form', array_merge(
            ['session' => null],
            $this->loadSupportingProps($request)
        ));
    }

    public function show(Request $request, TrainingSession $session): Response
    {
        $session->ensureInviteToken();

        $session->load([
            'training:id,code,title,duration_days,passing_score',
            'trainer:id,name,email',
            'creator:id,name',
            'approver:id,name',
            'parentSession:id,session_code,title',
            'place.branch:id,name',
            'place.location:id,name',
            'participants.user.department:id,name',
            'participants.user.officePosition:id,name',
            'participants.assignment.latestAttempt',
            'participants.assignment.testAttempts',
        ])->loadCount([
            'participants',
            'testAttempts as attempt_results_count' => function ($q) {
                $q->whereNotNull('submitted_at')->orWhereIn('result', ['PASSED', 'FAILED']);
            },
        ]);

        return Inertia::render('Training/Sessions/Form', array_merge(
            [
                'session' => $session,
                'invitation_url' => route('training.invitations.show', ['token' => $session->invite_token]),
            ],
            $this->loadSupportingProps($request)
        ));
    }

    /**
     * Public shareable trainee invitation view (no login required).
     * Strictly excludes participant lists, attendance records, test follow-ups, and HR-only notes.
     */
    public function showInvitation(Request $request, string $token): Response
    {
        $session = TrainingSession::query()
            ->where('invite_token', $token)
            ->with([
                'training:id,code,title,description,duration_days,passing_score,training_category_id',
                'training.category:id,name',
                'training.companyDocuments:id,title',
                'trainer:id,name',
                'place:id,name,branch_id,location_id',
                'place.branch:id,name',
                'place.location:id,name',
                'parentSession:id,session_code,title',
            ])
            ->firstOrFail();

        $scheduleSlots = collect(is_array($session->schedule_slots) ? $session->schedule_slots : [])
            ->filter(fn($slot) => is_array($slot))
            ->values()
            ->map(function ($slot, $idx) {
                return [
                    'id' => $slot['id'] ?? 'slot_' . ($idx + 1),
                    'date' => $slot['date'] ?? null,
                    'time' => $slot['time'] ?? null,
                    'trainer_name' => $slot['trainer_name'] ?? null,
                    'status' => $slot['status'] ?? 'PENDING',
                    'notes' => $slot['notes'] ?? null,
                ];
            })
            ->all();

        $invitation = [
            'session_code' => $session->session_code,
            'title' => $session->title,
            'status' => $session->status,
            'schedule_state' => $session->schedule_state,
            'channel' => $session->channel,
            'start_date' => $session->start_date ? $session->start_date->format('Y-m-d') : null,
            'end_date' => $session->end_date ? $session->end_date->format('Y-m-d') : null,
            'scheduled_at' => $session->scheduled_at ? $session->scheduled_at->toIso8601String() : null,
            'duration_days' => $session->duration_days,
            'session_dates' => $session->session_dates,
            'meeting_link' => $session->channel === 'online' ? $session->meeting_link : null,
            'venue' => $session->channel === 'ground' ? $session->venue : null,
            'place' => ($session->channel === 'ground' && $session->place) ? [
                'id' => $session->place->id,
                'name' => $session->place->name,
                'full_label' => $session->place->full_label,
                'branch_name' => $session->place->branch?->name,
                'location_name' => $session->place->location?->name,
            ] : null,
            'trainer' => $session->trainer ? [
                'name' => $session->trainer->name,
            ] : null,
            'parent_session' => $session->parentSession ? [
                'session_code' => $session->parentSession->session_code,
                'title' => $session->parentSession->title,
            ] : null,
            'schedule_slots' => $scheduleSlots,
            'training' => $session->training ? [
                'code' => $session->training->code,
                'title' => $session->training->title,
                'description' => $session->training->description,
                'category_name' => $session->training->category?->name,
                'duration_days' => $session->training->duration_days,
                'passing_score' => $session->training->passing_score,
                'documents' => $session->training->companyDocuments
                    ->map(fn($d) => [
                        'id' => $d->id,
                        'title' => $d->title,
                    ])
                    ->values()
                    ->all(),
            ] : null,
            'is_approved' => $session->approved_at !== null,
        ];

        return Inertia::render('Training/Sessions/Invitation', [
            'invitation' => $invitation,
        ]);
    }

    public function regenerateInviteToken(Request $request, TrainingSession $session): JsonResponse|RedirectResponse
    {
        $session->invite_token = TrainingSession::generateUniqueInviteToken();
        $session->save();

        $url = route('training.invitations.show', ['token' => $session->invite_token]);

        if ($request->expectsJson()) {
            return response()->json([
                'invite_token' => $session->invite_token,
                'invitation_url' => $url,
            ]);
        }

        return back()->with('message', 'Invitation link regenerated.');
    }

    public function storePlace(Request $request): JsonResponse|RedirectResponse
    {
        $user = $request->user();
        abort_unless(
            $user?->can('training-session.create') || $user?->can('training-session.update'),
            403,
            'Unauthorized to create training places.'
        );

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'location_id' => ['nullable', 'integer', 'exists:locations,id'],
        ]);

        $place = TrainingPlace::create([
            'name' => trim($validated['name']),
            'branch_id' => !empty($validated['branch_id']) ? (int) $validated['branch_id'] : null,
            'location_id' => !empty($validated['location_id']) ? (int) $validated['location_id'] : null,
            'is_active' => true,
            'created_by' => $user->id,
        ]);

        $place->load(['branch:id,name', 'location:id,name']);

        if ($request->expectsJson()) {
            return response()->json($place, 201);
        }

        return back()->with('message', 'Training place created.');
    }

    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'training_id' => ['required', 'integer', 'exists:trainings,id'],
            'trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'title' => ['required', 'string', 'max:255'],
            'session_code' => ['nullable', 'string', 'max:100'],
            'scheduled_at' => ['nullable', 'date'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'duration_days' => ['nullable', 'integer', 'min:1'],
            'channel' => ['nullable', 'string', 'in:online,ground'],
            'training_place_id' => ['nullable', 'integer', 'exists:training_places,id'],
            'venue' => ['nullable', 'string', 'max:255'],
            'meeting_link' => ['nullable', 'url', 'max:500'],
            'schedule_slots' => ['nullable', 'array'],
            'schedule_slots.*.id' => ['nullable', 'string'],
            'schedule_slots.*.date' => ['nullable', 'date'],
            'schedule_slots.*.time' => ['nullable', 'string'],
            'schedule_slots.*.trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'schedule_slots.*.trainer_name' => ['nullable', 'string'],
            'schedule_slots.*.status' => ['nullable', 'string', 'in:PENDING,COMPLETED'],
            'schedule_slots.*.notes' => ['nullable', 'string'],
            'status' => ['required', 'string', 'in:PENDING,OPEN,IN_PROGRESS,COMPLETED,CANCELLED'],
        ]);

        $training = Training::findOrFail($validated['training_id']);

        if (!empty($validated['schedule_slots'])) {
            $slotDates = collect($validated['schedule_slots'])->pluck('date')->filter()->sort()->values();
            if ($slotDates->isNotEmpty()) {
                $validated['start_date'] = $slotDates->first();
                $validated['end_date'] = $slotDates->last();
                $validated['duration_days'] = count($validated['schedule_slots']);
            }
            if (empty($validated['trainer_id'])) {
                $firstSlotTrainer = collect($validated['schedule_slots'])->firstWhere('trainer_id', '!=', null);
                if ($firstSlotTrainer && !empty($firstSlotTrainer['trainer_id'])) {
                    $validated['trainer_id'] = $firstSlotTrainer['trainer_id'];
                }
            }
        }

        $readinessErrors = $this->validateChannelAndReadiness($validated);
        if (!empty($readinessErrors)) {
            return back()->withErrors($readinessErrors)->withInput();
        }

        $this->normalizeChannelFields($validated);

        if (empty($validated['duration_days'])) {
            $validated['duration_days'] = max(1, (int) ($training->duration_days ?: 1));
        }

        if (!empty($validated['start_date']) && empty($validated['end_date'])) {
            $validated['end_date'] = Carbon::parse($validated['start_date'])
                ->addDays($validated['duration_days'] - 1)
                ->toDateString();
        }

        if (empty($validated['scheduled_at']) && !empty($validated['start_date'])) {
            $firstTime = $validated['schedule_slots'][0]['time'] ?? '09:00';
            $validated['scheduled_at'] = $validated['start_date'] . ' ' . ($firstTime ?: '09:00') . ':00';
        }

        if (empty($validated['session_code'])) {
            $count = TrainingSession::where('training_id', $training->id)->count() + 1;
            $validated['session_code'] = $training->code . '-S' . str_pad((string) $count, 3, '0', STR_PAD_LEFT);
        }

        $validated['created_by'] = $request->user()->id;

        $session = TrainingSession::create($validated);

        return redirect()
            ->route('training.sessions.show', $session)
            ->with('message', 'Training session created successfully.');
    }

    public function update(Request $request, TrainingSession $session): RedirectResponse
    {
        $validated = $request->validate([
            'trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'title' => ['required', 'string', 'max:255'],
            'scheduled_at' => ['nullable', 'date'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'duration_days' => ['nullable', 'integer', 'min:1'],
            'channel' => ['nullable', 'string', 'in:online,ground'],
            'training_place_id' => ['nullable', 'integer', 'exists:training_places,id'],
            'venue' => ['nullable', 'string', 'max:255'],
            'meeting_link' => ['nullable', 'url', 'max:500'],
            'schedule_slots' => ['nullable', 'array'],
            'schedule_slots.*.id' => ['nullable', 'string'],
            'schedule_slots.*.date' => ['nullable', 'date'],
            'schedule_slots.*.time' => ['nullable', 'string'],
            'schedule_slots.*.trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'schedule_slots.*.trainer_name' => ['nullable', 'string'],
            'schedule_slots.*.status' => ['nullable', 'string', 'in:PENDING,COMPLETED'],
            'schedule_slots.*.notes' => ['nullable', 'string'],
            'status' => ['required', 'string', 'in:PENDING,OPEN,IN_PROGRESS,COMPLETED,CANCELLED'],
            'completion_reason' => ['nullable', 'string', 'max:1000'],
        ]);

        $slotLockError = $this->validateLockedSlotDateTime($session, $validated);
        if ($slotLockError !== null) {
            return back()->withErrors(['schedule_slots' => $slotLockError])->withInput();
        }

        $completionError = $this->validateCompletionRequirement(
            $session,
            $validated['status'],
            $validated['completion_reason'] ?? null
        );
        if ($completionError !== null) {
            return back()->withErrors(['completion_reason' => $completionError])->withInput();
        }

        $validated['completion_reason'] = $validated['status'] === 'COMPLETED' && trim((string) ($validated['completion_reason'] ?? '')) !== ''
            ? trim((string) $validated['completion_reason'])
            : ($validated['status'] === 'COMPLETED' ? $session->completion_reason : null);

        if (!empty($validated['schedule_slots'])) {
            $slotDates = collect($validated['schedule_slots'])->pluck('date')->filter()->sort()->values();
            if ($slotDates->isNotEmpty()) {
                $validated['start_date'] = $slotDates->first();
                $validated['end_date'] = $slotDates->last();
                $validated['duration_days'] = count($validated['schedule_slots']);
            }
            if (empty($validated['trainer_id'])) {
                $firstSlotTrainer = collect($validated['schedule_slots'])->firstWhere('trainer_id', '!=', null);
                if ($firstSlotTrainer && !empty($firstSlotTrainer['trainer_id'])) {
                    $validated['trainer_id'] = $firstSlotTrainer['trainer_id'];
                }
            }
        } elseif (!empty($validated['start_date']) && !empty($validated['duration_days'])) {
            $validated['end_date'] = Carbon::parse($validated['start_date'])
                ->addDays($validated['duration_days'] - 1)
                ->toDateString();
        }

        $readinessErrors = $this->validateChannelAndReadiness($validated);
        if (!empty($readinessErrors)) {
            return back()->withErrors($readinessErrors)->withInput();
        }

        $this->normalizeChannelFields($validated);

        if (empty($validated['scheduled_at']) && !empty($validated['start_date'])) {
            $firstTime = $validated['schedule_slots'][0]['time'] ?? '09:00';
            $validated['scheduled_at'] = $validated['start_date'] . ' ' . ($firstTime ?: '09:00') . ':00';
        }

        $session->update($validated);

        return back()->with('message', 'Training session updated.');
    }

    public function updateSlotStatus(Request $request, TrainingSession $session): RedirectResponse
    {
        $validated = $request->validate([
            'slot_index' => ['required', 'integer', 'min:0'],
            'status' => ['required', 'string', 'in:PENDING,COMPLETED'],
        ]);

        $slots = $session->schedule_slots ?: [];
        $idx = $validated['slot_index'];

        if (isset($slots[$idx])) {
            $slots[$idx]['status'] = $validated['status'];
            $session->update(['schedule_slots' => $slots]);
        }

        return back()->with('message', 'Schedule slot status updated.');
    }

    public function updateStatus(Request $request, TrainingSession $session): RedirectResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'string', 'in:PENDING,OPEN,IN_PROGRESS,COMPLETED,CANCELLED'],
            'completion_reason' => ['nullable', 'string', 'max:1000'],
        ]);

        if (in_array($validated['status'], ['OPEN', 'IN_PROGRESS'], true)) {
            $missing = $session->setup_missing;
            if (!empty($missing)) {
                return back()->withErrors([
                    'status' => 'Complete required session settings before opening: ' . implode(', ', $missing) . '.',
                ]);
            }
        }

        $completionError = $this->validateCompletionRequirement(
            $session,
            $validated['status'],
            $validated['completion_reason'] ?? null
        );
        if ($completionError !== null) {
            return back()->withErrors(['completion_reason' => $completionError]);
        }

        $payload = ['status' => $validated['status']];
        if ($validated['status'] === 'COMPLETED') {
            $reason = trim((string) ($validated['completion_reason'] ?? ''));
            if ($reason !== '') {
                $payload['completion_reason'] = $reason;
            }
        } else {
            $payload['completion_reason'] = null;
        }

        $session->update($payload);

        return back()->with('message', "Session status updated to {$validated['status']}.");
    }

    public function approveSession(Request $request, TrainingSession $session): RedirectResponse
    {
        $missing = $session->setup_missing;
        if (!empty($missing)) {
            return back()->withErrors([
                'approval' => 'Cannot approve session until required settings are completed (missing: ' . implode(', ', $missing) . ').',
            ]);
        }

        $validated = $request->validate([
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $session->update([
            'approved_by' => $request->user()->id,
            'approved_at' => now(),
            'approval_notes' => $validated['notes'] ?? null,
            'status' => in_array($session->status, ['PENDING', 'OPEN']) ? 'OPEN' : $session->status,
        ]);

        return back()->with('message', 'Training session approved! Test template is now unlocked for participating employees.');
    }

    public function addParticipant(Request $request, TrainingSession $session): RedirectResponse
    {
        if ($session->approved_at !== null && !in_array($session->status, ['PENDING', 'OPEN'])) {
            return back()->withErrors(['message' => 'Cannot modify participants of an approved or finished session.']);
        }

        $validated = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
        ]);

        $user = User::findOrFail($validated['user_id']);

        $alreadyInSession = TrainingSessionParticipant::query()
            ->where('training_session_id', $session->id)
            ->where('user_id', $user->id)
            ->exists();

        if ($alreadyInSession) {
            return back()->withErrors(['message' => "{$user->name} is already registered in this session."]);
        }

        $assignment = TrainingAssignment::firstOrCreate(
            [
                'training_id' => $session->training_id,
                'user_id' => $user->id,
            ],
            [
                'assignment_type' => 'FULL_TRAINING',
                'due_date' => now()->addDays(30),
                'status' => 'PENDING',
            ]
        );

        TrainingSessionParticipant::create([
            'training_session_id' => $session->id,
            'training_assignment_id' => $assignment->id,
            'user_id' => $user->id,
            'attendance_status' => 'REGISTERED',
        ]);

        return back()->with('message', "Added {$user->name} to session participants.");
    }

    public function removeParticipant(TrainingSession $session, $participantId): RedirectResponse
    {
        if ($session->approved_at !== null && !in_array($session->status, ['PENDING', 'OPEN'])) {
            return back()->withErrors(['message' => 'Cannot modify participants of an approved or finished session.']);
        }

        $participant = null;
        if ($participantId instanceof TrainingSessionParticipant) {
            $participant = $participantId;
        } else {
            $participant = TrainingSessionParticipant::where('training_session_id', $session->id)
                ->where(function ($q) use ($participantId) {
                    $q->where('id', $participantId)
                        ->orWhere('user_id', $participantId);
                })
                ->first();

            if (!$participant) {
                $participant = TrainingSessionParticipant::find($participantId);
            }
        }

        if (!$participant || (int) $participant->training_session_id !== (int) $session->id) {
            return back()->withErrors(['message' => 'Participant not found in this training session.']);
        }

        $assignmentId = $participant->training_assignment_id;
        $userId = $participant->user_id;

        DB::transaction(function () use ($session, $participant, $assignmentId, $userId) {
            $draftAttempts = TestAttempt::where('training_session_id', $session->id)
                ->where('user_id', $userId)
                ->whereNull('submitted_at')
                ->whereNotIn('result', ['PASSED', 'FAILED'])
                ->get();

            foreach ($draftAttempts as $att) {
                $att->answers()->delete();
                $att->delete();
            }

            $participant->delete();

            $assignment = $assignmentId ? TrainingAssignment::find($assignmentId) : null;
            if (!$assignment) {
                $assignment = TrainingAssignment::where('training_id', $session->training_id)
                    ->where('user_id', $userId)
                    ->first();
            }

            if ($assignment) {
                $hasResults = $assignment->testAttempts()
                    ->where(function ($q) {
                        $q->whereNotNull('submitted_at')->orWhereIn('result', ['PASSED', 'FAILED']);
                    })
                    ->exists();

                $hasOtherSessions = TrainingSessionParticipant::where('training_assignment_id', $assignment->id)->exists();

                if (!$hasResults && !$hasOtherSessions) {
                    foreach ($assignment->testAttempts as $att) {
                        $att->answers()->delete();
                        $att->delete();
                    }
                    $assignment->delete();
                }
            }
        });

        return back()->with('message', 'Participant and associated assignment removed from session.');
    }

    public function updateAttendance(Request $request, TrainingSession $session): RedirectResponse
    {
        $today = now()->toDateString();
        $sessionDates = $session->session_dates;

        if (!in_array($today, $sessionDates, true)) {
            return back()->withErrors([
                'attendance' => "Attendance can only be recorded on today's scheduled training date ({$today}).",
            ]);
        }

        $validated = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'],
            'participants' => ['required', 'array'],
            'participants.*.id' => ['required', 'integer', 'exists:training_session_participants,id'],
            'participants.*.today_status' => ['nullable', 'string', 'in:ATTENDED,ABSENT'],
            'participants.*.reason' => ['nullable', 'string', 'max:500'],
            'participants.*.attendance_status' => ['nullable', 'string', 'in:REGISTERED,ATTENDED,ABSENT,EXCUSED'],
            'participants.*.daily_attendance' => ['nullable', 'array'],
            'participants.*.notes' => ['nullable', 'string'],
        ]);

        if (!empty($validated['date']) && $validated['date'] !== $today) {
            return back()->withErrors([
                'attendance' => "Only today's training slot ({$today}) can be recorded or updated.",
            ]);
        }

        // Pre-validate all rows before writing so partial updates never happen
        $updates = [];
        foreach ($validated['participants'] as $pData) {
            $participant = TrainingSessionParticipant::with(['user:id,name', 'assignment.testAttempts'])
                ->where('training_session_id', $session->id)
                ->find($pData['id']);
            if (!$participant) {
                continue;
            }

            $existingDaily = is_array($participant->daily_attendance) ? $participant->daily_attendance : [];

            // Guard: reject any attempt to modify yesterday or tomorrow via daily_attendance
            if (isset($pData['daily_attendance']) && is_array($pData['daily_attendance'])) {
                $submittedDaily = $pData['daily_attendance'];
                $allDateKeys = array_unique(array_merge(array_keys($existingDaily), array_keys($submittedDaily)));
                foreach ($allDateKeys as $dateKey) {
                    if ($dateKey === $today) {
                        continue;
                    }
                    $oldStatus = $existingDaily[$dateKey]['status'] ?? null;
                    $newStatus = $submittedDaily[$dateKey]['status'] ?? null;
                    $oldNotes = (string) ($existingDaily[$dateKey]['notes'] ?? '');
                    $newNotes = (string) ($submittedDaily[$dateKey]['notes'] ?? '');
                    if ($oldStatus !== $newStatus || $oldNotes !== $newNotes) {
                        return back()->withErrors([
                            'attendance' => "Only today's training slot ({$today}) can be recorded or updated.",
                        ]);
                    }
                }
            }

            // Determine today's target status and reason
            if (!empty($pData['today_status'])) {
                $todayStatus = $pData['today_status'];
                $reason = trim((string) ($pData['reason'] ?? ''));
            } elseif (isset($pData['daily_attendance'][$today]) && is_array($pData['daily_attendance'][$today])) {
                $rawStatus = strtoupper((string) ($pData['daily_attendance'][$today]['status'] ?? 'ATTENDED'));
                $todayStatus = $rawStatus === 'ABSENT' ? 'ABSENT' : 'ATTENDED';
                $reason = trim((string) ($pData['daily_attendance'][$today]['notes'] ?? ($pData['reason'] ?? '')));
            } else {
                $todayStatus = 'ATTENDED';
                $reason = '';
            }

            if ($todayStatus === 'ABSENT' && $reason === '') {
                $empName = $participant->user?->name ?: "Participant #{$participant->id}";
                return back()->withErrors([
                    'attendance' => "A reason is required when marking {$empName} absent.",
                ]);
            }

            $updates[] = [
                'participant' => $participant,
                'existingDaily' => $existingDaily,
                'todayStatus' => $todayStatus,
                'reason' => $reason,
            ];
        }

        foreach ($updates as $item) {
            /** @var TrainingSessionParticipant $participant */
            $participant = $item['participant'];
            $daily = $item['existingDaily'];
            $daily[$today] = [
                'status' => $item['todayStatus'],
                'recorded_at' => now()->toIso8601String(),
                'notes' => $item['todayStatus'] === 'ABSENT' ? $item['reason'] : '',
            ];

            $attendedDays = 0;
            $absentDays = 0;
            foreach ($sessionDates as $dStr) {
                $st = $daily[$dStr]['status'] ?? null;
                if ($st === 'ATTENDED') {
                    $attendedDays++;
                } elseif ($st === 'ABSENT') {
                    $absentDays++;
                }
            }

            $overallStatus = $attendedDays > 0
                ? 'ATTENDED'
                : ($absentDays > 0 ? 'ABSENT' : 'REGISTERED');

            $participant->update([
                'attendance_status' => $overallStatus,
                'daily_attendance' => $daily,
                'attended_at' => $overallStatus === 'ATTENDED' ? ($participant->attended_at ?? now()) : null,
                'notes' => $item['todayStatus'] === 'ABSENT' ? $item['reason'] : $participant->notes,
            ]);

            if ($overallStatus === 'ATTENDED') {
                $assignment = $participant->assignment;
                if ($assignment && $assignment->status !== 'COMPLETED') {
                    $hasPassed = $assignment->testAttempts()->where('result', 'PASSED')->exists();
                    if ($hasPassed) {
                        $assignment->update([
                            'status' => 'COMPLETED',
                            'completed_at' => now(),
                        ]);
                    } else {
                        $assignment->update(['status' => 'IN_PROGRESS']);
                    }
                }
            }
        }

        return back()->with('message', "Today's attendance ({$today}) saved successfully.");
    }

    public function destroy(Request $request, TrainingSession $session): RedirectResponse
    {
        $canDelete = $request->user()->can('training-session.delete') || $request->user()->can('training.session.delete') || $request->user()->can('training.catalog.delete');
        abort_if(!$canDelete, 403, 'Unauthorized to delete training session.');

        $sessionIds = TrainingSession::where('parent_session_id', $session->id)
            ->pluck('id')
            ->push($session->id)
            ->all();

        $hasAttemptResults = TestAttempt::query()
            ->whereIn('training_session_id', $sessionIds)
            ->where(function ($q) {
                $q->whereNotNull('submitted_at')
                    ->orWhereIn('result', ['PASSED', 'FAILED']);
            })
            ->exists();

        if ($hasAttemptResults) {
            return back()->withErrors([
                'message' => 'Cannot delete training session because employees have already submitted assessment results for this session.',
            ]);
        }

        DB::transaction(function () use ($session, $sessionIds) {
            $attempts = TestAttempt::whereIn('training_session_id', $sessionIds)->get();
            foreach ($attempts as $attempt) {
                $assignment = $attempt->assignment;
                $attempt->answers()->delete();
                $attempt->delete();

                if ($assignment) {
                    $remainingPassed = $assignment->testAttempts()->where('result', 'PASSED')->exists();
                    if (!$remainingPassed) {
                        $assignment->update([
                            'status' => 'PENDING',
                            'completed_at' => null,
                        ]);
                    }
                }
            }

            $assignmentIds = TrainingSessionParticipant::whereIn('training_session_id', $sessionIds)
                ->pluck('training_assignment_id')
                ->filter()
                ->unique()
                ->values()
                ->all();

            TrainingSessionParticipant::whereIn('training_session_id', $sessionIds)->delete();

            if (!empty($assignmentIds)) {
                TrainingAssignment::whereIn('id', $assignmentIds)
                    ->whereDoesntHave('sessionParticipants')
                    ->whereDoesntHave('testAttempts')
                    ->delete();
            }

            TrainingSession::where('parent_session_id', $session->id)->delete();

            $session->delete();
        });

        return redirect()
            ->route('training.sessions.index')
            ->with('message', 'Training session and related assessment data cleaned up successfully.');
    }
}
