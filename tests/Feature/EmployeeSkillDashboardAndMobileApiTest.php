<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\OfficePosition;
use App\Models\Position;
use App\Models\Training\Test;
use App\Models\Training\TestAttempt;
use App\Models\Training\Training;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingCategory;
use App\Models\Training\TrainingPlace;
use App\Models\Training\TrainingSession;
use App\Models\Training\TrainingSessionParticipant;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class EmployeeSkillDashboardAndMobileApiTest extends TestCase
{
    use DatabaseTransactions;

    protected User $employee;
    protected User $otherUser;
    protected User $trainer;
    protected User $approver;
    protected Training $training;
    protected Training $expiredTraining;
    protected TrainingPlace $place;
    protected Test $test;
    protected Test $expiredTest;

    protected function setUp(): void
    {
        parent::setUp();

        $position = Position::firstOrCreate(['name' => 'General Staff']);
        $branch = Branch::create(['name' => 'Test Branch ' . uniqid()]);
        $location = Location::create(['name' => 'Test Location ' . uniqid()]);
        $dept = Department::create(['name' => 'Skill Dept ' . uniqid()]);
        $officePos = OfficePosition::create(['name' => 'Skill Pos ' . uniqid()]);
        $category = TrainingCategory::create(['name' => 'Skill Cat ' . uniqid()]);

        $this->employee = User::factory()->create([
            'name' => 'Skill Employee',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
            'office_position_id' => $officePos->id,
        ]);

        $this->otherUser = User::factory()->create([
            'name' => 'Other Employee',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
            'office_position_id' => $officePos->id,
        ]);

        $this->trainer = User::factory()->create([
            'name' => 'Lead Trainer',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
        ]);

        $this->approver = User::factory()->create([
            'name' => 'HR Approver',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
        ]);

        $this->place = TrainingPlace::create([
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'name' => 'Main Training Hall',
            'is_active' => true,
            'created_by' => $this->approver->id,
        ]);

        $this->training = Training::create([
            'code' => 'TRN-' . uniqid(),
            'title' => 'Customer Service Excellence',
            'training_category_id' => $category->id,
            'duration_days' => 2,
            'passing_score' => 80.0,
            'status' => 'active',
        ]);

        $this->expiredTraining = Training::create([
            'code' => 'EXP-' . uniqid(),
            'title' => 'Safety Basics',
            'training_category_id' => $category->id,
            'duration_days' => 1,
            'passing_score' => 80.0,
            'status' => 'active',
        ]);

        $this->test = Test::create([
            'training_id' => $this->training->id,
            'title' => 'Customer Service Test',
            'passing_score' => 80.0,
            'attempt_limit' => 3,
            'status' => 'active',
        ]);

        $this->expiredTest = Test::create([
            'training_id' => $this->expiredTraining->id,
            'title' => 'Safety Basics Test',
            'passing_score' => 80.0,
            'attempt_limit' => 3,
            'status' => 'active',
        ]);
    }

    protected function createSessionWithParticipant(
        User $participant,
        array $sessionOverrides = [],
        string $attendanceStatus = 'REGISTERED',
        ?int $assignmentId = null
    ): TrainingSession {
        $session = TrainingSession::create(array_merge([
            'training_id' => $this->training->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-' . uniqid(),
            'title' => 'Training Session ' . uniqid(),
            'start_date' => now()->addDays(2)->toDateString(),
            'end_date' => now()->addDays(3)->toDateString(),
            'duration_days' => 2,
            'channel' => 'ground',
            'training_place_id' => $this->place->id,
            'venue' => 'Room A',
            'status' => 'OPEN',
            'created_by' => $this->approver->id,
            'approved_by' => $this->approver->id,
            'approved_at' => now(),
        ], $sessionOverrides));

        if ($assignmentId === null) {
            $assignmentId = TrainingAssignment::create([
                'training_id' => $session->training_id,
                'user_id' => $participant->id,
                'assignment_type' => 'FULL_TRAINING',
                'due_date' => now()->addDays(14)->toDateString(),
                'status' => 'PENDING',
            ])->id;
        }

        TrainingSessionParticipant::create([
            'training_session_id' => $session->id,
            'training_assignment_id' => $assignmentId,
            'user_id' => $participant->id,
            'attendance_status' => $attendanceStatus,
        ]);

        return $session;
    }

    public function test_web_my_trainings_shows_only_approved_ongoing_and_upcoming_sessions_for_current_user(): void
    {
        $ongoing = $this->createSessionWithParticipant($this->employee, [
            'title' => 'Approved Ongoing Online Session',
            'start_date' => now()->toDateString(),
            'end_date' => now()->addDays(1)->toDateString(),
            'channel' => 'online',
            'training_place_id' => null,
            'venue' => null,
            'meeting_link' => 'https://meet.google.com/abc-defg-hij',
            'schedule_slots' => [
                [
                    'id' => 'slot_1',
                    'date' => now()->toDateString(),
                    'time' => '09:30',
                    'trainer_name' => 'Lead Trainer',
                    'status' => 'PENDING',
                    'notes' => 'Day 1',
                ],
            ],
        ]);

        $upcoming = $this->createSessionWithParticipant($this->employee, [
            'title' => 'Approved Upcoming Ground Session',
            'start_date' => now()->addDays(4)->toDateString(),
            'end_date' => now()->addDays(5)->toDateString(),
            'channel' => 'ground',
            'training_place_id' => $this->place->id,
            'venue' => 'Room B',
        ]);

        // Must be excluded: unapproved (OPEN)
        $this->createSessionWithParticipant($this->employee, [
            'title' => 'Unapproved Open Session',
            'approved_by' => null,
            'approved_at' => null,
            'status' => 'OPEN',
            'start_date' => now()->addDays(2)->toDateString(),
            'end_date' => now()->addDays(2)->toDateString(),
        ]);

        // Must be excluded: unapproved (PENDING)
        $this->createSessionWithParticipant($this->employee, [
            'title' => 'Unapproved Pending Session',
            'approved_by' => null,
            'approved_at' => null,
            'status' => 'PENDING',
            'start_date' => now()->addDays(3)->toDateString(),
            'end_date' => now()->addDays(3)->toDateString(),
        ]);

        // Must be excluded: COMPLETED
        $this->createSessionWithParticipant($this->employee, [
            'title' => 'Completed Session',
            'status' => 'COMPLETED',
            'start_date' => now()->toDateString(),
            'end_date' => now()->toDateString(),
        ]);

        // Must be excluded: CANCELLED
        $this->createSessionWithParticipant($this->employee, [
            'title' => 'Cancelled Session',
            'status' => 'CANCELLED',
            'start_date' => now()->addDays(2)->toDateString(),
            'end_date' => now()->addDays(2)->toDateString(),
        ]);

        // Must be excluded: expired (in the past)
        $this->createSessionWithParticipant($this->employee, [
            'title' => 'Expired Past Session',
            'status' => 'OPEN',
            'start_date' => now()->subDays(5)->toDateString(),
            'end_date' => now()->subDays(3)->toDateString(),
        ]);

        // Must be excluded: other user's session
        $this->createSessionWithParticipant($this->otherUser, [
            'title' => 'Other User Upcoming Session',
            'start_date' => now()->addDays(1)->toDateString(),
            'end_date' => now()->addDays(1)->toDateString(),
        ]);

        $response = $this->actingAs($this->employee)->get(route('training.employee.my-trainings'));
        $response->assertStatus(200);

        $props = $response->original->getData()['page']['props'];
        $sessions = $props['upcomingSessions'];

        $this->assertCount(2, $sessions);
        $this->assertSame($ongoing->id, $sessions[0]['id']);
        $this->assertSame('ongoing', $sessions[0]['schedule_state']);
        $this->assertSame('online', $sessions[0]['channel']);
        $this->assertSame('https://meet.google.com/abc-defg-hij', $sessions[0]['meeting_link']);
        $this->assertNull($sessions[0]['place_label']);
        $this->assertCount(1, $sessions[0]['schedule_slots']);

        $this->assertSame($upcoming->id, $sessions[1]['id']);
        $this->assertSame('upcoming', $sessions[1]['schedule_state']);
        $this->assertSame('ground', $sessions[1]['channel']);
        $this->assertNull($sessions[1]['meeting_link']);
        $this->assertStringContainsString('Main Training Hall', $sessions[1]['place_label']);
    }

    public function test_mobile_my_trainings_requires_authentication(): void
    {
        $this->getJson('/api/v1/mobile/training/my-trainings')
            ->assertStatus(401);
    }

    public function test_mobile_my_trainings_returns_dashboard_sessions_and_respects_two_day_result_expiry(): void
    {
        // Active pending assignment linked to an approved ongoing session
        $pendingAssign = TrainingAssignment::create([
            'training_id' => $this->training->id,
            'user_id' => $this->employee->id,
            'assignment_type' => 'FULL_TRAINING',
            'due_date' => now()->addDays(7)->toDateString(),
            'status' => 'PENDING',
        ]);

        $ongoingSession = $this->createSessionWithParticipant(
            $this->employee,
            [
                'title' => 'Ongoing Approved Session',
                'start_date' => now()->toDateString(),
                'end_date' => now()->addDays(1)->toDateString(),
                'channel' => 'online',
                'training_place_id' => null,
                'venue' => null,
                'meeting_link' => 'https://zoom.us/j/123456789',
            ],
            'REGISTERED',
            $pendingAssign->id
        );

        // Completed assignment with expired (>2 days) self-result window
        $expiredAssign = TrainingAssignment::create([
            'training_id' => $this->expiredTraining->id,
            'user_id' => $this->employee->id,
            'assignment_type' => 'TEST_ONLY',
            'due_date' => now()->subDays(10)->toDateString(),
            'status' => 'COMPLETED',
            'completed_at' => now()->subDays(5),
        ]);

        TestAttempt::create([
            'test_id' => $this->expiredTest->id,
            'user_id' => $this->employee->id,
            'training_assignment_id' => $expiredAssign->id,
            'attempt_number' => 1,
            'started_at' => now()->subDays(5)->subMinutes(10),
            'submitted_at' => now()->subDays(5),
            'graded_at' => now()->subDays(5),
            'score' => 92,
            'max_score' => 100,
            'percentage' => 92,
            'result' => 'PASSED',
        ]);

        Sanctum::actingAs($this->employee);

        $response = $this->getJson('/api/v1/mobile/training/my-trainings');
        $response->assertStatus(200)
            ->assertJsonStructure([
                'employee_profile' => ['name', 'department', 'office_position'],
                'skill_dashboard' => [
                    'summary' => [
                        'total_skills',
                        'certified_skills',
                        'mastery_skills',
                        'pending_tasks',
                        'completion_rate',
                        'overall_level',
                        'overall_description',
                        'overall_tone',
                    ],
                    'level_distribution',
                    'category_breakdown',
                    'competencies',
                ],
                'upcoming_sessions',
                'need_to_take',
            ]);

        $payload = $response->json();

        $this->assertSame('Skill Employee', $payload['employee_profile']['name']);
        $this->assertSame(2, $payload['skill_dashboard']['summary']['total_skills']);
        $this->assertSame(1, $payload['skill_dashboard']['summary']['certified_skills']);
        $this->assertSame(1, $payload['skill_dashboard']['summary']['mastery_skills']);
        $this->assertSame(1, $payload['skill_dashboard']['summary']['pending_tasks']);

        $comps = collect($payload['skill_dashboard']['competencies'])->keyBy('training_id');
        $this->assertTrue($comps[$this->expiredTraining->id]['self_result_expired']);
        $this->assertNull($comps[$this->expiredTraining->id]['score']);
        $this->assertSame('mastery', $comps[$this->expiredTraining->id]['level_key']);

        $this->assertCount(1, $payload['upcoming_sessions']);
        $this->assertSame($ongoingSession->id, $payload['upcoming_sessions'][0]['id']);
        $this->assertSame('ongoing', $payload['upcoming_sessions'][0]['schedule_state']);
        $this->assertSame('https://zoom.us/j/123456789', $payload['upcoming_sessions'][0]['meeting_link']);

        $this->assertCount(1, $payload['need_to_take']);
        $this->assertSame($pendingAssign->id, $payload['need_to_take'][0]['id']);
        $this->assertTrue($payload['need_to_take'][0]['is_test_unlocked']);
        $this->assertSame(
            "/training/assignments/{$pendingAssign->id}/tests/{$this->test->id}/take",
            $payload['need_to_take'][0]['take_test_path']
        );
    }
}
