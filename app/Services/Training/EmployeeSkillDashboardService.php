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
            'needToTakeTasks' => $this->buildNeedToTakeTasks($assignments),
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

                return [
                    'id' => $assignment->id,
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
}
