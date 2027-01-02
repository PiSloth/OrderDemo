<?php

namespace App\Services\Training;

use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingSession;
use App\Models\User;
use Illuminate\Support\Collection;

class EmployeeSkillDashboardService
{
    public function buildForUser(User $user): array
    {
        // Auto-heal status for any existing assignments that reached attempt limit and failed
        $activeAssignments = TrainingAssignment::query()
            ->where('user_id', $user->id)
            ->whereIn('status', ['PENDING', 'IN_PROGRESS'])
            ->with(['training.test', 'testAttempts'])
            ->get();

        foreach ($activeAssignments as $assign) {
            $test = $assign->training?->test;
            if ($test && $test->attempt_limit) {
                $attempts = $assign->testAttempts->where('test_id', $test->id);
                $hasPassed = $attempts->contains('result', 'PASSED');
                $hasPendingGrading = $attempts->contains('result', 'PENDING_GRADING');
                if (!$hasPassed && !$hasPendingGrading && $attempts->count() >= $test->attempt_limit) {
                    $assign->update(['status' => 'FAILED']);
                }
            }
        }

        $assignments = TrainingAssignment::query()
            ->where('user_id', $user->id)
            ->with([
                'training.category',
                'training.test.questions',
                'trigger',
                'sessionParticipants.session.trainer',
                'sessionParticipants.session.approver',
                'sessionParticipants.session.place.branch:id,name',
                'sessionParticipants.session.place.location:id,name',
                'testAttempts' => fn($q) => $q->with('answers')->latest(),
            ])
            ->orderByRaw("FIELD(status, 'PENDING', 'IN_PROGRESS', 'OVERDUE', 'FAILED', 'COMPLETED', 'EXPIRED')")
            ->orderBy('due_date')
            ->get();

        $user->loadMissing(['department:id,name', 'officePosition:id,name']);

        // Compute Self Skill & Competency Dashboard grouped by unique training catalog
        // BEFORE sanitizing expired scores on individual assignment attempts.
        $bucketMeta = [
            'mastery' => ['label' => 'Mastery (90%+)', 'color' => '#D97706'],
            'proficient' => ['label' => 'Proficient (80–89%)', 'color' => '#059669'],
            'competent' => ['label' => 'Competent (Passed)', 'color' => '#0284C7'],
            'pending' => ['label' => 'In Progress / Pending', 'color' => '#7C3AED'],
            'needs_retraining' => ['label' => 'Needs Retraining', 'color' => '#E11D48'],
        ];
        $levelCounts = array_fill_keys(array_keys($bucketMeta), 0);
        $categoryMap = [];
        $competencies = [];

        $groupedByTraining = $assignments->filter(fn ($a) => $a->training !== null)->groupBy('training_id');

        foreach ($groupedByTraining as $trainingId => $group) {
            // Prefer latest COMPLETED / passed assignment, else latest assignment
            $primary = $group->first(function ($a) {
                return $a->status === 'COMPLETED' || $a->testAttempts->contains('result', 'PASSED');
            }) ?? $group->sortByDesc('id')->first();

            $training = $primary->training;
            $categoryName = $training->category?->name ?? 'General';
            $passedAttempt = $primary->testAttempts->firstWhere('result', 'PASSED');
            $latestAttempt = $primary->testAttempts->first();

            $isExpired = $passedAttempt ? $passedAttempt->isSelfResultExpired() : false;
            $expiresAt = $passedAttempt ? $passedAttempt->selfResultExpiresAt()?->toIso8601String() : null;
            $isCertified = $passedAttempt !== null || $primary->status === 'COMPLETED';

            $rawPct = $passedAttempt
                ? (float) $passedAttempt->percentage
                : ($latestAttempt && $latestAttempt->result !== 'PENDING_GRADING' && $latestAttempt->percentage !== null
                    ? (float) $latestAttempt->percentage
                    : null);

            if ($isCertified) {
                if ($rawPct !== null && $rawPct >= 90.0) {
                    $levelKey = 'mastery';
                } elseif ($rawPct !== null && $rawPct >= 80.0) {
                    $levelKey = 'proficient';
                } else {
                    $levelKey = 'competent';
                }
            } elseif (in_array($primary->status, ['FAILED', 'OVERDUE'], true)) {
                $levelKey = 'needs_retraining';
            } else {
                $levelKey = 'pending';
            }

            $levelCounts[$levelKey]++;

            if (!isset($categoryMap[$categoryName])) {
                $categoryMap[$categoryName] = [
                    'category' => $categoryName,
                    'total' => 0,
                    'certified' => 0,
                    'pending' => 0,
                    'rate' => 0,
                ];
            }
            $categoryMap[$categoryName]['total']++;
            if ($isCertified) {
                $categoryMap[$categoryName]['certified']++;
            } else {
                $categoryMap[$categoryName]['pending']++;
            }

            $exposedScore = null;
            if (!$isExpired && $rawPct !== null && ($isCertified || ($latestAttempt && $latestAttempt->result !== 'PENDING_GRADING'))) {
                $exposedScore = round($rawPct, 1);
            }

            $competencies[] = [
                'assignment_id' => $primary->id,
                'training_id' => (int) $trainingId,
                'test_id' => $training->test?->id,
                'code' => $training->code,
                'title' => $training->title,
                'category' => $categoryName,
                'level_key' => $levelKey,
                'level_label' => $bucketMeta[$levelKey]['label'],
                'level_color' => $bucketMeta[$levelKey]['color'],
                'is_certified' => $isCertified,
                'assignment_status' => $primary->status,
                'completed_at' => $primary->completed_at ? $primary->completed_at->toDateString() : null,
                'due_date' => $primary->due_date ? (string) $primary->due_date : null,
                'self_result_expired' => $isExpired,
                'self_result_expires_at' => $expiresAt,
                'score' => $exposedScore,
            ];
        }

        $categoryBreakdown = collect($categoryMap)
            ->map(function ($row) {
                $row['rate'] = $row['total'] > 0 ? (int) round(($row['certified'] / $row['total']) * 100) : 0;
                return $row;
            })
            ->sortBy([['total', 'desc'], ['category', 'asc']])
            ->values()
            ->all();

        $levelDistribution = collect($bucketMeta)
            ->map(fn ($meta, $key) => [
                'key' => $key,
                'label' => $meta['label'],
                'count' => $levelCounts[$key],
                'color' => $meta['color'],
            ])
            ->values()
            ->all();

        $totalSkills = count($competencies);
        $certifiedSkills = collect($competencies)->where('is_certified', true)->count();
        $masterySkills = $levelCounts['mastery'];
        $pendingTasks = $assignments->filter(
            fn ($a) => !in_array($a->status, ['COMPLETED', 'EXPIRED'], true)
        )->count();
        $completionRate = $totalSkills > 0 ? (int) round(($certifiedSkills / $totalSkills) * 100) : 0;

        if ($totalSkills === 0) {
            $overallLevel = 'No Skills Assigned';
            $overallDescription = 'You currently have no assigned training competencies.';
            $overallTone = 'slate';
        } elseif ($masterySkills === $totalSkills) {
            $overallLevel = 'Mastery (Star Performer)';
            $overallDescription = 'All assigned competencies are certified at 90% or above.';
            $overallTone = 'amber';
        } elseif ($certifiedSkills === $totalSkills && ($levelCounts['mastery'] + $levelCounts['proficient']) === $totalSkills) {
            $overallLevel = 'Proficient Practitioner';
            $overallDescription = 'All assigned competencies are certified with strong proficiency.';
            $overallTone = 'emerald';
        } elseif ($certifiedSkills >= ($totalSkills / 2)) {
            $overallLevel = 'Competent Contributor';
            $overallDescription = 'Half or more of your competencies are certified. Complete pending tasks to level up.';
            $overallTone = 'sky';
        } elseif ($levelCounts['needs_retraining'] > 0) {
            $overallLevel = 'Needs Retraining';
            $overallDescription = 'One or more assigned assessments require attention or remedial retraining.';
            $overallTone = 'rose';
        } else {
            $overallLevel = 'Developing';
            $overallDescription = 'Complete your pending assessments to build your verified skill profile.';
            $overallTone = 'violet';
        }

        // Sanitize expired self-result scores/answers on the assignments prop
        foreach ($assignments as $assign) {
            $passedAttempt = $assign->testAttempts->firstWhere('result', 'PASSED');
            $isExpired = $passedAttempt ? $passedAttempt->isSelfResultExpired() : false;
            $expiresAt = $passedAttempt ? $passedAttempt->selfResultExpiresAt()?->toIso8601String() : null;

            $assign->setAttribute('self_result_expired', $isExpired);
            $assign->setAttribute('self_result_expires_at', $expiresAt);

            if ($isExpired) {
                $assign->testAttempts->each(function ($attempt) {
                    $attempt->setAttribute('score', null);
                    $attempt->setAttribute('max_score', null);
                    $attempt->setAttribute('percentage', null);
                    $attempt->setAttribute('grader_notes', null);
                    $attempt->setRelation('answers', collect());
                });
            }
        }

        $upcomingSessions = $this->getUpcomingSessionsForUser($user);
        $needToTakeTasks = $this->buildNeedToTakeTasks($assignments);
        $actionQueue = $this->buildActionQueue($upcomingSessions, $needToTakeTasks);

        return [
            'assignments' => $assignments,
            'employeeProfile' => [
                'name' => $user->name,
                'department' => $user->department?->name ?? 'Unassigned Department',
                'office_position' => $user->officePosition?->name ?? 'Staff Member',
            ],
            'skillDashboard' => [
                'summary' => [
                    'total_skills' => $totalSkills,
                    'certified_skills' => $certifiedSkills,
                    'mastery_skills' => $masterySkills,
                    'pending_tasks' => $pendingTasks,
                    'completion_rate' => $completionRate,
                    'overall_level' => $overallLevel,
                    'overall_description' => $overallDescription,
                    'overall_tone' => $overallTone,
                ],
                'level_distribution' => $levelDistribution,
                'category_breakdown' => $categoryBreakdown,
                'competencies' => $competencies,
            ],
            'upcomingSessions' => $upcomingSessions,
            'needToTakeTasks' => $needToTakeTasks,
            'actionQueue' => $actionQueue,
        ];
    }

    /**
     * Build public/mobile-safe invitation payload for a training session.
     * Strictly excludes participant lists, attendance records, and HR-only notes.
     */
    public function buildInvitationPayload(TrainingSession $session): array
    {
        $session->loadMissing([
            'training:id,code,title,description,duration_days,passing_score,training_category_id',
            'training.category:id,name',
            'training.companyDocuments:id,title',
            'trainer:id,name',
            'place:id,name,branch_id,location_id',
            'place.branch:id,name',
            'place.location:id,name',
            'parentSession:id,session_code,title',
        ]);

        $scheduleSlots = collect(is_array($session->schedule_slots) ? $session->schedule_slots : [])
            ->filter(fn ($slot) => is_array($slot))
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

        return [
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
                    ->map(fn ($d) => [
                        'id' => $d->id,
                        'title' => $d->title,
                    ])
                    ->values()
                    ->all(),
            ] : null,
            'is_approved' => $session->approved_at !== null,
        ];
    }

    /**
     * Fetch approved ongoing or upcoming training sessions containing the given user.
     */
    protected function getUpcomingSessionsForUser(User $user): array
    {
        $todayDate = now()->toDateString();

        $sessions = TrainingSession::query()
            ->whereNotIn('status', ['COMPLETED', 'CANCELLED'])
            ->where(function ($q) {
                $q->whereNotNull('approved_at')
                    ->orWhere('status', 'APPROVED');
            })
            ->whereHas('participants', fn ($q) => $q->where('user_id', $user->id))
            ->with([
                'training:id,code,title,duration_days,passing_score,training_category_id',
                'training.category:id,name',
                'trainer:id,name',
                'place:id,name,branch_id,location_id',
                'place.branch:id,name',
                'place.location:id,name',
                'participants' => fn ($q) => $q->where('user_id', $user->id),
            ])
            ->orderByRaw('COALESCE(start_date, DATE(scheduled_at)) ASC')
            ->orderBy('id', 'asc')
            ->get();

        return $sessions
            ->unique('id')
            ->map(function (TrainingSession $session) use ($todayDate) {
                $effectiveState = null;

                if ($session->status === 'IN_PROGRESS' || $session->schedule_state === 'ongoing') {
                    $effectiveState = 'ongoing';
                } elseif ($session->schedule_state === 'upcoming') {
                    $effectiveState = 'upcoming';
                } elseif (collect($session->session_dates)->contains(fn ($d) => $d >= $todayDate)) {
                    $effectiveState = in_array($todayDate, $session->session_dates, true)
                        ? 'ongoing'
                        : 'upcoming';
                }

                if ($effectiveState === null) {
                    return null;
                }

                $myParticipant = $session->participants->first();

                return [
                    'id' => $session->id,
                    'session_code' => $session->session_code,
                    'title' => $session->title,
                    'status' => $session->status,
                    'schedule_state' => $effectiveState,
                    'channel' => $session->channel,
                    'start_date' => $session->start_date
                        ? $session->start_date->format('Y-m-d')
                        : ($session->scheduled_at ? $session->scheduled_at->format('Y-m-d') : null),
                    'end_date' => $session->end_date ? $session->end_date->format('Y-m-d') : null,
                    'scheduled_at' => $session->scheduled_at ? $session->scheduled_at->toIso8601String() : null,
                    'duration_days' => max(1, (int) ($session->duration_days ?: 1)),
                    'session_dates' => $session->session_dates,
                    'meeting_link' => $session->channel === 'online' ? $session->meeting_link : null,
                    'venue' => $session->channel === 'ground' ? $session->venue : null,
                    'place_label' => ($session->channel === 'ground' && $session->place) ? $session->place->full_label : null,
                    'trainer_name' => $session->trainer?->name,
                    'invite_token' => $session->invite_token,
                    'invitation_path' => $session->invite_token ? '/training/invitations/' . $session->invite_token : null,
                    'approved_at' => $session->approved_at ? $session->approved_at->toIso8601String() : null,
                    'schedule_slots' => collect(is_array($session->schedule_slots) ? $session->schedule_slots : [])
                        ->filter(fn ($s) => is_array($s))
                        ->values()
                        ->map(fn ($s, $idx) => [
                            'id' => $s['id'] ?? 'slot_' . ($idx + 1),
                            'date' => $s['date'] ?? null,
                            'time' => $s['time'] ?? null,
                            'trainer_name' => $s['trainer_name'] ?? null,
                            'status' => $s['status'] ?? 'PENDING',
                            'notes' => $s['notes'] ?? null,
                        ])
                        ->all(),
                    'training' => $session->training ? [
                        'id' => $session->training->id,
                        'code' => $session->training->code,
                        'title' => $session->training->title,
                        'category_name' => $session->training->category?->name ?? 'General',
                        'passing_score' => $session->training->passing_score,
                    ] : null,
                    'my_attendance_status' => $myParticipant?->attendance_status ?? 'REGISTERED',
                    'training_assignment_id' => $myParticipant?->training_assignment_id,
                ];
            })
            ->filter()
            ->sortBy(function (array $item) {
                $stateRank = $item['schedule_state'] === 'ongoing' ? 0 : 1;
                $dateKey = $item['start_date'] ?? '9999-12-31';
                return sprintf('%d_%s_%010d', $stateRank, $dateKey, $item['id']);
            })
            ->values()
            ->all();
    }

    /**
     * Build pre-computed "Need to Take" tasks for mobile API consumption.
     */
    public function buildNeedToTakeTasks(Collection $assignments): array
    {
        return $assignments
            ->filter(fn ($a) => !in_array($a->status, ['COMPLETED', 'EXPIRED'], true))
            ->map(function (TrainingAssignment $assignment) {
                $training = $assignment->training;
                $test = $training?->test;
                $activeParticipant = $assignment->sessionParticipants->first();
                $session = $activeParticipant?->session;
                $latestAttempt = $assignment->testAttempts->first();

                $isPendingGrading = $latestAttempt?->result === 'PENDING_GRADING';
                $isTestOnly = $assignment->assignment_type === 'TEST_ONLY';
                $isSessionApproved = (bool) (
                    $session && (
                        $session->approved_at !== null ||
                        in_array($session->status, ['APPROVED', 'COMPLETED'], true)
                    )
                );
                $isAbsent = $activeParticipant?->attendance_status === 'ABSENT';
                $isTestUnlocked = $isTestOnly || ($isSessionApproved && !$isAbsent);
                $isFailedFinal = $assignment->status === 'FAILED';

                $displayStatusKey = $isPendingGrading ? 'PENDING_GRADING' : $assignment->status;
                $displayStatusLabel = $isPendingGrading
                    ? 'PENDING GRADING'
                    : str_replace('_', ' ', (string) ($assignment->status ?: 'PENDING'));

                $sessionDate = $session?->start_date
                    ? $session->start_date->format('Y-m-d')
                    : ($session?->scheduled_at ? $session->scheduled_at->format('Y-m-d') : null);

                $sessionSummary = $session ? [
                    'id' => $session->id,
                    'session_code' => $session->session_code,
                    'title' => $session->title,
                    'status' => $session->status,
                    'schedule_state' => $session->schedule_state,
                    'channel' => $session->channel,
                    'start_date' => $session->start_date
                        ? $session->start_date->format('Y-m-d')
                        : ($session->scheduled_at ? $session->scheduled_at->format('Y-m-d') : null),
                    'end_date' => $session->end_date ? $session->end_date->format('Y-m-d') : null,
                    'duration_days' => max(1, (int) ($session->duration_days ?: 1)),
                    'meeting_link' => $session->channel === 'online' ? $session->meeting_link : null,
                    'venue' => $session->channel === 'ground' ? $session->venue : null,
                    'place_label' => ($session->channel === 'ground' && $session->place) ? $session->place->full_label : null,
                    'trainer_name' => $session->trainer?->name,
                    'invite_token' => $session->invite_token,
                    'invitation_path' => $session->invite_token ? '/training/invitations/' . $session->invite_token : null,
                    'is_approved' => $isSessionApproved,
                    'schedule_slots' => collect(is_array($session->schedule_slots) ? $session->schedule_slots : [])
                        ->filter(fn ($s) => is_array($s))
                        ->values()
                        ->map(fn ($s, $idx) => [
                            'id' => $s['id'] ?? 'slot_' . ($idx + 1),
                            'date' => $s['date'] ?? null,
                            'time' => $s['time'] ?? null,
                            'trainer_name' => $s['trainer_name'] ?? null,
                            'status' => $s['status'] ?? 'PENDING',
                            'notes' => $s['notes'] ?? null,
                        ])
                        ->all(),
                    'training' => $training ? [
                        'id' => $training->id,
                        'code' => $training->code,
                        'title' => $training->title,
                        'category_name' => $training->category?->name ?? 'General',
                        'passing_score' => $training->passing_score,
                    ] : null,
                    'my_attendance_status' => $activeParticipant?->attendance_status ?? 'REGISTERED',
                    'training_assignment_id' => $assignment->id,
                ] : null;

                return [
                    'id' => $assignment->id,
                    'session_id' => $session?->id,
                    'training_code' => $training?->code ?? '',
                    'training_title' => $training?->title ?? '',
                    'category_name' => $training?->category?->name ?? null,
                    'assignment_type' => $assignment->assignment_type,
                    'is_test_only' => $isTestOnly,
                    'status' => $assignment->status,
                    'display_status_key' => $displayStatusKey,
                    'display_status_label' => $displayStatusLabel,
                    'due_date' => $assignment->due_date ? $assignment->due_date->format('Y-m-d') : null,
                    'passing_score' => $training?->passing_score ?? 80,
                    'session_date' => $sessionDate,
                    'session_invite_token' => $session?->invite_token,
                    'session_invitation_path' => $session?->invite_token ? '/training/invitations/' . $session->invite_token : null,
                    'session_summary' => $sessionSummary,
                    'has_test' => $test !== null,
                    'test_id' => $test?->id,
                    'is_pending_grading' => $isPendingGrading,
                    'is_failed_final' => $isFailedFinal,
                    'is_absent' => $isAbsent,
                    'is_test_unlocked' => $isTestUnlocked,
                    'has_previous_attempt' => $latestAttempt !== null,
                    'take_test_path' => $test ? "/training/assignments/{$assignment->id}/tests/{$test->id}/take" : null,
                ];
            })
            ->values()
            ->all();
    }

    /**
     * Bundle approved ongoing/upcoming training sessions and incomplete "Need to Take" assessments
     * into one deduplicated, priority-sorted queue.
     */
    public function buildActionQueue(array $upcomingSessions, array $needToTakeTasks): array
    {
        $sessionsById = [];
        $sessionsByAssignmentId = [];
        foreach ($upcomingSessions as $session) {
            $sessionsById[(int) $session['id']] = $session;
            if (!empty($session['training_assignment_id'])) {
                $sessionsByAssignmentId[(int) $session['training_assignment_id']] = $session;
            }
        }

        $consumedSessionIds = [];
        $items = [];

        foreach ($needToTakeTasks as $task) {
            $matchedSession = null;

            if (!empty($task['session_id']) && isset($sessionsById[(int) $task['session_id']])) {
                $matchedSession = $sessionsById[(int) $task['session_id']];
            } elseif (isset($sessionsByAssignmentId[(int) $task['id']])) {
                $matchedSession = $sessionsByAssignmentId[(int) $task['id']];
            }

            if ($matchedSession !== null) {
                $consumedSessionIds[(int) $matchedSession['id']] = true;
                $items[] = [
                    'key' => "session:{$matchedSession['id']}:task:{$task['id']}",
                    'item_kind' => 'session_and_test',
                    'has_upcoming_session' => true,
                    'has_test_task' => true,
                    'session' => array_merge($matchedSession, ['is_approved' => true]),
                    'task' => $task,
                ];
            } else {
                $items[] = [
                    'key' => "task:{$task['id']}",
                    'item_kind' => 'test_only',
                    'has_upcoming_session' => false,
                    'has_test_task' => true,
                    'session' => $task['session_summary'] ?? null,
                    'task' => $task,
                ];
            }
        }

        foreach ($upcomingSessions as $session) {
            if (isset($consumedSessionIds[(int) $session['id']])) {
                continue;
            }
            $items[] = [
                'key' => "session:{$session['id']}",
                'item_kind' => 'session_only',
                'has_upcoming_session' => true,
                'has_test_task' => false,
                'session' => array_merge($session, ['is_approved' => true]),
                'task' => null,
            ];
        }

        usort($items, function (array $a, array $b) {
            $rankA = $this->actionQueuePriority($a);
            $rankB = $this->actionQueuePriority($b);
            if ($rankA !== $rankB) {
                return $rankA <=> $rankB;
            }

            $dateA = $a['session']['start_date'] ?? $a['task']['due_date'] ?? '9999-12-31';
            $dateB = $b['session']['start_date'] ?? $b['task']['due_date'] ?? '9999-12-31';
            if ($dateA !== $dateB) {
                return strcmp((string) $dateA, (string) $dateB);
            }

            return strcmp((string) $a['key'], (string) $b['key']);
        });

        return $items;
    }

    protected function actionQueuePriority(array $item): int
    {
        if (!empty($item['has_upcoming_session'])) {
            return ($item['session']['schedule_state'] ?? null) === 'ongoing' ? 0 : 1;
        }

        $task = $item['task'] ?? null;
        if (
            $task &&
            !empty($task['is_test_unlocked']) &&
            !empty($task['has_test']) &&
            empty($task['is_pending_grading']) &&
            empty($task['is_failed_final'])
        ) {
            return 2;
        }

        return 3;
    }
}
