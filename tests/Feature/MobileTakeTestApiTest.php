<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\OfficePosition;
use App\Models\Position;
use App\Models\Training\Test;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Models\Training\Training;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingCategory;
use App\Models\Training\TrainingSession;
use App\Models\Training\TrainingSessionParticipant;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MobileTakeTestApiTest extends TestCase
{
    use DatabaseTransactions;

    protected User $employee;
    protected User $otherUser;
    protected Training $training;
    protected Test $test;
    protected TestQuestion $mcq;
    protected TestOption $correctOpt;
    protected TestOption $wrongOpt;
    protected TestQuestion $shortQ;

    protected function setUp(): void
    {
        parent::setUp();

        $position = Position::firstOrCreate(['name' => 'General Staff']);
        $branch = Branch::create(['name' => 'TakeTest Branch ' . uniqid()]);
        $location = Location::create(['name' => 'TakeTest Loc ' . uniqid()]);
        $dept = Department::create(['name' => 'TakeTest Dept ' . uniqid()]);
        $officePos = OfficePosition::create(['name' => 'TakeTest Pos ' . uniqid()]);
        $category = TrainingCategory::create(['name' => 'TakeTest Cat ' . uniqid()]);

        $this->employee = User::factory()->create([
            'name' => 'Mobile Test Taker',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
            'office_position_id' => $officePos->id,
        ]);

        $this->otherUser = User::factory()->create([
            'name' => 'Other User',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
            'office_position_id' => $officePos->id,
        ]);

        $this->training = Training::create([
            'code' => 'MTT-' . uniqid(),
            'title' => 'Mobile Assessment Training',
            'training_category_id' => $category->id,
            'duration_days' => 1,
            'passing_score' => 50.0,
            'status' => 'active',
        ]);

        $this->test = Test::create([
            'training_id' => $this->training->id,
            'title' => 'Mobile Assessment Test',
            'passing_score' => 50.0,
            'attempt_limit' => 3,
            'time_limit_minutes' => 15,
            'status' => 'active',
        ]);

        $this->mcq = TestQuestion::create([
            'test_id' => $this->test->id,
            'question' => 'What is 2 + 2?',
            'question_type' => 'MULTIPLE_CHOICE',
            'marks' => 10.0,
            'sort_order' => 1,
        ]);

        $this->correctOpt = TestOption::create([
            'test_question_id' => $this->mcq->id,
            'answer' => '4',
            'is_correct' => true,
            'sort_order' => 1,
        ]);
        $this->wrongOpt = TestOption::create([
            'test_question_id' => $this->mcq->id,
            'answer' => '5',
            'is_correct' => false,
            'sort_order' => 2,
        ]);

        $this->shortQ = TestQuestion::create([
            'test_id' => $this->test->id,
            'question' => 'Explain why safety matters.',
            'question_type' => 'SHORT_ANSWER',
            'marks' => 5.0,
            'reference_answer' => 'SECRET_RUBRIC',
            'answer_config' => [
                'is_required' => true,
                'min_length' => 5,
                'accepted_answers' => ['secret'],
                'allow_photo_upload' => true,
                'max_photos' => 2,
            ],
            'sort_order' => 2,
        ]);
    }

    public function test_show_test_enforces_auth_ownership_and_session_approval_and_sanitizes_answers(): void
    {
        $assign = TrainingAssignment::create([
            'training_id' => $this->training->id,
            'user_id' => $this->employee->id,
            'assignment_type' => 'FULL_TRAINING',
            'due_date' => now()->addDays(5)->toDateString(),
            'status' => 'PENDING',
        ]);

        // Unapproved session locks test
        $session = TrainingSession::create([
            'training_id' => $this->training->id,
            'session_code' => 'SES-LOCK-' . uniqid(),
            'title' => 'Locked Session',
            'start_date' => now()->addDays(1)->toDateString(),
            'end_date' => now()->addDays(1)->toDateString(),
            'duration_days' => 1,
            'status' => 'PENDING',
            'created_by' => $this->otherUser->id,
        ]);

        $participant = TrainingSessionParticipant::create([
            'training_session_id' => $session->id,
            'training_assignment_id' => $assign->id,
            'user_id' => $this->employee->id,
            'attendance_status' => 'REGISTERED',
        ]);

        // 401 unauthenticated
        $this->getJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}")
            ->assertStatus(401);

        // 403 wrong user
        Sanctum::actingAs($this->otherUser);
        $this->getJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}")
            ->assertStatus(403);

        // 403 unapproved session
        Sanctum::actingAs($this->employee);
        $this->getJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}")
            ->assertStatus(403);

        // Approve session but mark ABSENT -> still 403
        $session->update(['approved_by' => $this->otherUser->id, 'approved_at' => now(), 'status' => 'OPEN']);
        $participant->update(['attendance_status' => 'ABSENT']);
        $this->getJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}")
            ->assertStatus(403);

        // Mark REGISTERED -> 200 sanitized
        $participant->update(['attendance_status' => 'REGISTERED']);
        $resp = $this->getJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}");
        $resp->assertStatus(200)
            ->assertJsonStructure([
                'assignment',
                'test' => ['id', 'title', 'passing_score', 'attempt_limit', 'time_limit_minutes', 'questions'],
                'previous_attempts',
                'can_view_attempts',
                'self_result_expires_at',
            ]);

        $questions = collect($resp->json('test.questions'))->keyBy('id');
        $mcqPayload = $questions[$this->mcq->id];
        foreach ($mcqPayload['options'] as $opt) {
            $this->assertArrayNotHasKey('is_correct', $opt);
        }

        $shortPayload = $questions[$this->shortQ->id];
        $this->assertNull($shortPayload['reference_answer']);
        $this->assertArrayNotHasKey('accepted_answers', $shortPayload['answer_config']);
    }

    public function test_submit_test_validates_rules_and_evaluates_submission(): void
    {
        $assign = TrainingAssignment::create([
            'training_id' => $this->training->id,
            'user_id' => $this->employee->id,
            'assignment_type' => 'TEST_ONLY',
            'due_date' => now()->addDays(5)->toDateString(),
            'status' => 'PENDING',
        ]);

        Sanctum::actingAs($this->employee);

        // Rejects placeholder "-" for required min_length=5 short answer
        $this->postJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}/submit", [
            'answers' => [
                $this->mcq->id => $this->correctOpt->id,
                $this->shortQ->id => '---',
            ],
        ])->assertStatus(422)
            ->assertJsonStructure(['message', 'errors' => ['answers']]);

        // Accepts valid answers
        $resp = $this->postJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}/submit", [
            'answers' => [
                $this->mcq->id => $this->correctOpt->id,
                $this->shortQ->id => 'Safety prevents workplace injuries.',
            ],
        ]);
        $resp->assertStatus(200)
            ->assertJsonStructure(['message', 'result', 'assignment', 'previous_attempts', 'self_result_expires_at']);

        $this->assertCount(1, $resp->json('previous_attempts'));

        // Auto-submit with empty answers array succeeds (timer expired)
        $this->postJson("/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}/submit", [
            'answers' => [],
            'auto_submitted' => true,
        ])->assertStatus(200);

        $this->assertCount(2, \App\Models\Training\TestAttempt::where('training_assignment_id', $assign->id)->get());
    }

    public function test_mobile_upload_and_delete_evidence_photo(): void
    {
        Storage::fake('public');

        $assign = TrainingAssignment::create([
            'training_id' => $this->training->id,
            'user_id' => $this->employee->id,
            'assignment_type' => 'TEST_ONLY',
            'due_date' => now()->addDays(5)->toDateString(),
            'status' => 'PENDING',
        ]);

        Sanctum::actingAs($this->employee);

        $file = UploadedFile::fake()->image('evidence.jpg', 400, 300);

        $uploadResp = $this->postJson(
            "/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}/upload-evidence",
            [
                'photo' => $file,
                'question_id' => $this->shortQ->id,
            ]
        );
        $uploadResp->assertStatus(201)->assertJsonStructure(['path', 'url']);

        $path = $uploadResp->json('path');
        Storage::disk('public')->assertExists($path);

        $this->deleteJson(
            "/api/v1/mobile/training/assignments/{$assign->id}/tests/{$this->test->id}/upload-evidence",
            ['path' => $path]
        )->assertStatus(200)->assertJson(['deleted' => true]);

        Storage::disk('public')->assertMissing($path);
    }
}
