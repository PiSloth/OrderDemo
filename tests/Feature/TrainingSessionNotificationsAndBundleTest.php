<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\OfficePosition;
use App\Models\Position;
use App\Models\TaskNotification;
use App\Models\Training\Test;
use App\Models\Training\Training;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingCategory;
use App\Models\Training\TrainingPlace;
use App\Models\Training\TrainingSession;
use App\Models\Training\TrainingSessionParticipant;
use App\Models\User;
use App\Services\Training\TrainingSessionNotificationService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class TrainingSessionNotificationsAndBundleTest extends TestCase
{
    use DatabaseTransactions;

    protected User $approver;
    protected User $trainee;
    protected User $trainer;
    protected Training $training1;
    protected Training $training2;
    protected Training $training3;
    protected Test $test1;
    protected Test $test2;
    protected TrainingPlace $place;

    protected function setUp(): void
    {
        parent::setUp();

        $position = Position::firstOrCreate(['name' => 'General Staff']);
        $branch = Branch::create(['name' => 'Notif Branch ' . uniqid()]);
        $location = Location::create(['name' => 'Notif Location ' . uniqid()]);
        $dept = Department::create(['name' => 'Notif Dept ' . uniqid()]);
        $officePos = OfficePosition::create(['name' => 'Notif Pos ' . uniqid()]);
        $category = TrainingCategory::create(['name' => 'Notif Cat ' . uniqid()]);

        $this->approver = User::factory()->create([
            'name' => 'Approver HR',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
            'office_position_id' => $officePos->id,
        ]);
        Permission::findOrCreate('training-session.approve', 'web');
        Permission::findOrCreate('training-session.update', 'web');
        $this->approver->givePermissionTo(['training-session.approve', 'training-session.update']);

        $this->trainer = User::factory()->create([
            'name' => 'Trainer Ko Aung',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
        ]);

        $this->trainee = User::factory()->create([
            'name' => 'Trainee Ma Mya',
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'department_id' => $dept->id,
            'office_position_id' => $officePos->id,
            'expo_push_token' => 'ExponentPushToken[test-token-12345]',
        ]);

        $this->place = TrainingPlace::create([
            'branch_id' => $branch->id,
            'location_id' => $location->id,
            'name' => 'Yangon Training Room',
            'is_active' => true,
            'created_by' => $this->approver->id,
        ]);

        $this->training1 = Training::create([
            'code' => 'TRN-A-' . uniqid(),
            'title' => 'Sales Excellence',
            'description' => 'Full sales curriculum overview.',
            'training_category_id' => $category->id,
            'duration_days' => 2,
            'passing_score' => 80.0,
            'status' => 'active',
        ]);

        $this->training2 = Training::create([
            'code' => 'TRN-B-' . uniqid(),
            'title' => 'Product Knowledge Test Only',
            'training_category_id' => $category->id,
            'duration_days' => 1,
            'passing_score' => 85.0,
            'status' => 'active',
        ]);

        $this->training3 = Training::create([
            'code' => 'TRN-C-' . uniqid(),
            'title' => 'Completed Training New Session',
            'training_category_id' => $category->id,
            'duration_days' => 1,
            'passing_score' => 80.0,
            'status' => 'active',
        ]);

        $this->test1 = Test::create([
            'training_id' => $this->training1->id,
            'title' => 'Sales Test',
            'passing_score' => 80.0,
            'attempt_limit' => 3,
            'status' => 'active',
        ]);

        $this->test2 = Test::create([
            'training_id' => $this->training2->id,
            'title' => 'Product Test',
            'passing_score' => 85.0,
            'attempt_limit' => 3,
            'status' => 'active',
        ]);
    }

    public function test_action_queue_bundles_session_and_assignment_without_duplication(): void
    {
        // 1) Merged: pending assignment + approved ongoing session
        $assign1 = TrainingAssignment::create([
            'training_id' => $this->training1->id,
            'user_id' => $this->trainee->id,
            'assignment_type' => 'FULL_TRAINING',
            'due_date' => now()->addDays(5)->toDateString(),
            'status' => 'PENDING',
        ]);

        $session1 = TrainingSession::create([
            'training_id' => $this->training1->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-BUNDLED-' . uniqid(),
            'title' => 'Sales Bootcamp Batch 1',
            'start_date' => now()->toDateString(),
            'end_date' => now()->addDays(1)->toDateString(),
            'duration_days' => 2,
            'channel' => 'online',
            'meeting_link' => 'https://meet.google.com/xyz-abcd-efg',
            'status' => 'OPEN',
            'created_by' => $this->approver->id,
            'approved_by' => $this->approver->id,
            'approved_at' => now(),
        ]);

        TrainingSessionParticipant::create([
            'training_session_id' => $session1->id,
            'training_assignment_id' => $assign1->id,
            'user_id' => $this->trainee->id,
            'attendance_status' => 'REGISTERED',
        ]);

        // 2) Test-only standalone assignment
        $assign2 = TrainingAssignment::create([
            'training_id' => $this->training2->id,
            'user_id' => $this->trainee->id,
            'assignment_type' => 'TEST_ONLY',
            'due_date' => now()->addDays(3)->toDateString(),
            'status' => 'PENDING',
        ]);

        // 3) Session-only (assignment already COMPLETED)
        $assign3 = TrainingAssignment::create([
            'training_id' => $this->training3->id,
            'user_id' => $this->trainee->id,
            'assignment_type' => 'FULL_TRAINING',
            'due_date' => now()->addDays(7)->toDateString(),
            'status' => 'COMPLETED',
            'completed_at' => now(),
        ]);

        $session3 = TrainingSession::create([
            'training_id' => $this->training3->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-ONLY-' . uniqid(),
            'title' => 'Refresher Ground Session',
            'start_date' => now()->addDays(2)->toDateString(),
            'end_date' => now()->addDays(2)->toDateString(),
            'duration_days' => 1,
            'channel' => 'ground',
            'training_place_id' => $this->place->id,
            'venue' => 'Room 101',
            'status' => 'OPEN',
            'created_by' => $this->approver->id,
            'approved_by' => $this->approver->id,
            'approved_at' => now(),
        ]);

        TrainingSessionParticipant::create([
            'training_session_id' => $session3->id,
            'training_assignment_id' => $assign3->id,
            'user_id' => $this->trainee->id,
            'attendance_status' => 'REGISTERED',
        ]);

        Sanctum::actingAs($this->trainee);

        $resp = $this->getJson('/api/v1/mobile/training/my-trainings');
        $resp->assertStatus(200);

        $queue = $resp->json('action_queue');
        $this->assertCount(3, $queue);

        // Priority 0: ongoing merged session+test
        $this->assertSame('session_and_test', $queue[0]['item_kind']);
        $this->assertSame($session1->id, $queue[0]['session']['id']);
        $this->assertSame($assign1->id, $queue[0]['task']['id']);

        // Priority 1: upcoming session-only
        $this->assertSame('session_only', $queue[1]['item_kind']);
        $this->assertSame($session3->id, $queue[1]['session']['id']);
        $this->assertNull($queue[1]['task']);

        // Priority 2: unlocked test-only
        $this->assertSame('test_only', $queue[2]['item_kind']);
        $this->assertSame($assign2->id, $queue[2]['task']['id']);
        $this->assertNull($queue[2]['session']);
    }

    public function test_mobile_invitation_endpoint_returns_invitation_without_participants(): void
    {
        $session = TrainingSession::create([
            'training_id' => $this->training1->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-INV-' . uniqid(),
            'title' => 'Invitation Detail Session',
            'start_date' => now()->addDays(2)->toDateString(),
            'end_date' => now()->addDays(3)->toDateString(),
            'duration_days' => 2,
            'channel' => 'ground',
            'training_place_id' => $this->place->id,
            'venue' => 'Hall B',
            'schedule_slots' => [
                [
                    'id' => 'slot_1',
                    'date' => now()->addDays(2)->toDateString(),
                    'time' => '10:00',
                    'trainer_name' => 'Trainer Ko Aung',
                    'status' => 'PENDING',
                    'notes' => 'Opening',
                ],
            ],
            'status' => 'OPEN',
            'created_by' => $this->approver->id,
            'approved_by' => $this->approver->id,
            'approved_at' => now(),
        ]);

        // Unauthenticated -> 401
        $this->getJson("/api/v1/mobile/training/invitations/{$session->invite_token}")
            ->assertStatus(401);

        Sanctum::actingAs($this->trainee);

        $resp = $this->getJson("/api/v1/mobile/training/invitations/{$session->invite_token}");
        $resp->assertStatus(200)
            ->assertJsonPath('invitation.session_code', $session->session_code)
            ->assertJsonPath('invitation.title', 'Invitation Detail Session')
            ->assertJsonPath('invitation.is_approved', true)
            ->assertJsonPath('invitation.channel', 'ground')
            ->assertJsonPath('invitation.venue', 'Hall B')
            ->assertJsonPath('invitation.training.description', 'Full sales curriculum overview.')
            ->assertJsonMissingPath('invitation.participants');
    }

    public function test_session_approval_sends_burmese_notification_and_expo_push(): void
    {
        Http::fake([
            'https://exp.host/--/api/v2/push/send' => Http::response(['data' => ['status' => 'ok']], 200),
        ]);

        $assign = TrainingAssignment::create([
            'training_id' => $this->training1->id,
            'user_id' => $this->trainee->id,
            'assignment_type' => 'FULL_TRAINING',
            'due_date' => now()->addDays(7)->toDateString(),
            'status' => 'PENDING',
        ]);

        $session = TrainingSession::create([
            'training_id' => $this->training1->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-APP-' . uniqid(),
            'title' => 'Approved Burmese Notif Session',
            'start_date' => now()->addDays(2)->toDateString(),
            'end_date' => now()->addDays(2)->toDateString(),
            'duration_days' => 1,
            'channel' => 'ground',
            'training_place_id' => $this->place->id,
            'venue' => 'Room C',
            'schedule_slots' => [
                [
                    'id' => 'slot_1',
                    'date' => now()->addDays(2)->toDateString(),
                    'time' => '14:00',
                    'trainer_name' => 'Trainer Ko Aung',
                    'status' => 'PENDING',
                ],
            ],
            'status' => 'PENDING',
            'created_by' => $this->approver->id,
        ]);

        TrainingSessionParticipant::create([
            'training_session_id' => $session->id,
            'training_assignment_id' => $assign->id,
            'user_id' => $this->trainee->id,
            'attendance_status' => 'REGISTERED',
        ]);

        $this->actingAs($this->approver)
            ->post(route('training.sessions.approve', $session), ['notes' => 'Ready'])
            ->assertRedirect();

        $notifs = TaskNotification::query()
            ->where('user_id', $this->trainee->id)
            ->where('type', TrainingSessionNotificationService::TYPE_APPROVED)
            ->get();

        $this->assertCount(1, $notifs);
        $this->assertStringContainsString('အတည်ပြုပြီးပါပြီ', $notifs[0]->title);
        $this->assertStringContainsString('Approved Burmese Notif Session', $notifs[0]->message);
        $this->assertStringContainsString('Yangon Training Room', $notifs[0]->message);
        $this->assertSame($session->invite_token, $notifs[0]->data['invite_token']);

        // Calling again must deduplicate
        $sentAgain = app(TrainingSessionNotificationService::class)
            ->notifySessionApproved($session->fresh());
        $this->assertSame(0, $sentAgain);

        Http::assertSentCount(1);
    }

    public function test_scheduled_burmese_reminders_fire_1d_before_and_30m_before_with_dedupe(): void
    {
        Http::fake([
            'https://exp.host/--/api/v2/push/send' => Http::response(['data' => ['status' => 'ok']], 200),
        ]);

        $tz = config('app.timezone', 'Asia/Yangon');
        $today = Carbon::create(2027, 1, 10, 9, 30, 0, $tz);
        $tomorrow = $today->copy()->addDay();

        $assign = TrainingAssignment::create([
            'training_id' => $this->training1->id,
            'user_id' => $this->trainee->id,
            'assignment_type' => 'FULL_TRAINING',
            'due_date' => $today->copy()->addDays(7)->toDateString(),
            'status' => 'PENDING',
        ]);

        // Approved session with 1 slot TODAY at 10:00 (30 min from 09:30) and 1 slot TOMORROW at 09:00
        $session = TrainingSession::create([
            'training_id' => $this->training1->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-REM-' . uniqid(),
            'title' => 'Reminder Check Session',
            'start_date' => $today->toDateString(),
            'end_date' => $tomorrow->toDateString(),
            'duration_days' => 2,
            'channel' => 'online',
            'meeting_link' => 'https://zoom.us/j/555666777',
            'schedule_slots' => [
                [
                    'id' => 'slot_today',
                    'date' => $today->toDateString(),
                    'time' => '10:00',
                    'trainer_name' => 'Trainer Ko Aung',
                    'status' => 'PENDING',
                ],
                [
                    'id' => 'slot_tomorrow',
                    'date' => $tomorrow->toDateString(),
                    'time' => '09:00',
                    'trainer_name' => 'Trainer Ko Aung',
                    'status' => 'PENDING',
                ],
            ],
            'status' => 'OPEN',
            'created_by' => $this->approver->id,
            'approved_by' => $this->approver->id,
            'approved_at' => $today->copy()->subDays(2),
        ]);

        TrainingSessionParticipant::create([
            'training_session_id' => $session->id,
            'training_assignment_id' => $assign->id,
            'user_id' => $this->trainee->id,
            'attendance_status' => 'REGISTERED',
        ]);

        // Unapproved session at same time must NOT notify
        $unapproved = TrainingSession::create([
            'training_id' => $this->training1->id,
            'trainer_id' => $this->trainer->id,
            'session_code' => 'SES-UNAPP-' . uniqid(),
            'title' => 'Unapproved Quiet Session',
            'start_date' => $today->toDateString(),
            'end_date' => $tomorrow->toDateString(),
            'duration_days' => 2,
            'channel' => 'online',
            'meeting_link' => 'https://zoom.us/j/999',
            'schedule_slots' => [
                [
                    'id' => 'u_slot',
                    'date' => $today->toDateString(),
                    'time' => '10:00',
                    'status' => 'PENDING',
                ],
            ],
            'status' => 'OPEN',
            'created_by' => $this->approver->id,
        ]);

        TrainingSessionParticipant::create([
            'training_session_id' => $unapproved->id,
            'training_assignment_id' => $assign->id,
            'user_id' => $this->trainee->id,
            'attendance_status' => 'REGISTERED',
        ]);

        $service = app(TrainingSessionNotificationService::class);
        $stats1 = $service->sendScheduledReminders(now: $today);

        $this->assertSame(1, $stats1['reminder_1d']);
        $this->assertSame(1, $stats1['reminder_30m']);

        $n1d = TaskNotification::where('user_id', $this->trainee->id)
            ->where('type', TrainingSessionNotificationService::TYPE_REMINDER_1D)
            ->first();
        $n30m = TaskNotification::where('user_id', $this->trainee->id)
            ->where('type', TrainingSessionNotificationService::TYPE_REMINDER_30M)
            ->first();

        $this->assertNotNull($n1d);
        $this->assertStringContainsString('မနက်ဖြန်', $n1d->title);
        $this->assertStringContainsString('အွန်လိုင်း', $n1d->message);

        $this->assertNotNull($n30m);
        $this->assertStringContainsString('မိနစ် ၃၀', $n30m->title);
        $this->assertStringContainsString('10:00 AM', $n30m->message);

        // Second run must deduplicate cleanly
        $stats2 = $service->sendScheduledReminders(now: $today);
        $this->assertSame(0, $stats2['reminder_1d']);
        $this->assertSame(0, $stats2['reminder_30m']);
    }
}
