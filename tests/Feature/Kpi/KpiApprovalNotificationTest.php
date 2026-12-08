<?php

namespace Tests\Feature\Kpi;

use App\Models\Kpi\KpiGroup;
use App\Models\Kpi\KpiTaskApprovalStep;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\Kpi\KpiTaskTemplate;
use App\Models\TaskNotification;
use App\Models\User;
use App\Services\Mobile\ExpoPushService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class KpiApprovalNotificationTest extends TestCase
{
    use DatabaseTransactions;

    public function test_first_and_final_approvers_receive_notifications_and_push_on_approval_requests(): void
    {
        Http::fake([
            ExpoPushService::EXPO_PUSH_URL => Http::response(['data' => ['status' => 'ok']], 200),
        ]);

        $submitter = User::factory()->create(['name' => 'Submitter User']);
        $firstApprover = User::factory()->create([
            'name' => 'First Approver',
            'expo_push_token' => 'ExponentPushToken[first-approver-token]',
        ]);
        $finalApprover = User::factory()->create([
            'name' => 'Final Approver',
            'expo_push_token' => 'ExponentPushToken[final-approver-token]',
        ]);

        $group = KpiGroup::create([
            'name' => 'Test Approval Group',
            'is_active' => true,
        ]);

        $template = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Daily Cash Reconciliation',
            'slug' => 'daily-cash-recon-' . uniqid(),
            'frequency' => 'daily',
            'requires_images' => false,
            'is_active' => true,
            'created_by_user_id' => $firstApprover->id,
        ]);

        $assignment = KpiTaskAssignment::create([
            'task_template_id' => $template->id,
            'user_id' => $submitter->id,
            'first_approver_user_id' => $firstApprover->id,
            'final_approver_user_id' => $finalApprover->id,
            'is_active' => true,
        ]);

        $instance = KpiTaskInstance::create([
            'task_assignment_id' => $assignment->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $submitter->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->addHours(4),
            'status' => 'pending',
            'is_on_time' => true,
            'period_type' => 'daily',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
        ]);

        $submission = KpiTaskSubmission::create([
            'task_instance_id' => $instance->id,
            'submitted_by_user_id' => $submitter->id,
            'sequence' => 1,
            'submitted_at' => now(),
            'status' => 'submitted',
            'employee_remark' => 'All reconciled',
            'is_late' => false,
        ]);

        // Creating step 1 + step 2 must notify ONLY firstApprover initially
        $step1 = $submission->approvalSteps()->create([
            'step_order' => 1,
            'approver_user_id' => $firstApprover->id,
            'role_label' => 'First Approver',
            'status' => 'pending',
        ]);

        $submission->approvalSteps()->create([
            'step_order' => 2,
            'approver_user_id' => $finalApprover->id,
            'role_label' => 'Final Approver',
            'status' => 'pending',
        ]);

        $this->assertDatabaseHas('task_notifications', [
            'user_id' => $firstApprover->id,
            'type' => 'kpi_approval_request',
            'title' => 'KPI Approval Request',
        ]);

        $this->assertDatabaseMissing('task_notifications', [
            'user_id' => $finalApprover->id,
            'type' => 'kpi_approval_request',
        ]);

        Http::assertSent(fn ($req) => $req['to'] === 'ExponentPushToken[first-approver-token]'
            && str_contains($req['body'], 'Daily Cash Reconciliation'));

        // First approver sees it under pending_request in mobile alerts
        Sanctum::actingAs($firstApprover);
        $alertsBefore = $this->getJson('/api/v1/mobile/notifications')->assertOk();
        $firstNotif = collect($alertsBefore->json('notifications'))
            ->firstWhere('type', 'kpi_approval_request');
        $this->assertNotNull($firstNotif);
        $this->assertEquals('pending_request', $firstNotif['alert_category']);

        // When Step 1 is approved -> Step 2 Final Approver is notified AND Step 1 alert moves out of pending
        $step1->update([
            'status' => 'approved',
            'acted_at' => now(),
        ]);

        $this->assertDatabaseHas('task_notifications', [
            'user_id' => $finalApprover->id,
            'type' => 'kpi_approval_request',
            'title' => 'Final KPI Approval Needed',
        ]);

        Http::assertSent(fn ($req) => $req['to'] === 'ExponentPushToken[final-approver-token]'
            && str_contains($req['body'], 'Daily Cash Reconciliation'));

        $alertsAfter = $this->getJson('/api/v1/mobile/notifications')->assertOk();
        $updatedNotif = collect($alertsAfter->json('notifications'))
            ->firstWhere('type', 'kpi_approval_request');
        $this->assertNotNull($updatedNotif);
        $this->assertEquals('approved_back', $updatedNotif['alert_category']);
    }

    public function test_kpi_approval_is_not_marked_late_when_related_todo_is_on_time(): void
    {
        Http::fake([
            ExpoPushService::EXPO_PUSH_URL => Http::response(['data' => ['status' => 'ok']], 200),
        ]);

        $submitter = User::factory()->create(['name' => 'Todo Resolver']);
        $approver = User::factory()->create(['name' => 'KPI Approver']);

        $branch = \App\Models\Branch::first() ?: \App\Models\Branch::create(['name' => 'Main Branch']);
        $dept = \App\Models\Department::first() ?: \App\Models\Department::create(['name' => 'IT Dept']);
        $openStatus = \App\Models\TodoStatus::where('status', 'new')->first() ?: \App\Models\TodoStatus::first();
        $dueTime = \App\Models\TodoDueTime::first();

        $group = KpiGroup::create(['name' => 'Todo Linked KPI Group', 'is_active' => true]);
        $template = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Todo Linked KPI',
            'slug' => 'todo-linked-kpi-' . uniqid(),
            'frequency' => 'daily',
            'requires_images' => false,
            'is_active' => true,
            'created_by_user_id' => $approver->id,
        ]);

        // Case 1: Related Todo task IS on time (due_date in future), even though KPI submission had is_late = true
        $onTimeTodo = \App\Models\TodoList::create([
            'task' => 'On-time Todo Task',
            'todo_due_time_id' => $dueTime?->id,
            'todo_status_id' => $openStatus?->id,
            'due_date' => now()->addHours(6),
            'assigned_user_id' => $submitter->id,
            'created_by_user_id' => $approver->id,
            'requested_by_branch_id' => $branch->id,
            'requested_by_department_id' => $dept->id,
        ]);

        $onTimeInstance = KpiTaskInstance::create([
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $submitter->id,
            'todo_list_id' => $onTimeTodo->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->subHours(2),
            'status' => 'waiting_first_approval',
            'is_on_time' => false,
            'submitted_at' => now(),
            'period_type' => 'todo_on_demand',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
        ]);

        $onTimeSub = KpiTaskSubmission::create([
            'task_instance_id' => $onTimeInstance->id,
            'submitted_by_user_id' => $submitter->id,
            'sequence' => 1,
            'submitted_at' => now(),
            'status' => 'submitted',
            'is_late' => true,
        ]);

        $onTimeStep = $onTimeSub->approvalSteps()->create([
            'step_order' => 1,
            'approver_user_id' => $approver->id,
            'role_label' => 'First Approver',
            'status' => 'pending',
        ]);

        Sanctum::actingAs($approver);
        $this->postJson("/api/v1/mobile/kpi-approvals/{$onTimeStep->id}/decide", [
            'decision' => 'approved',
            'remark' => 'Looks good',
        ])->assertOk();

        $onTimeInstance->refresh();
        $onTimeSub->refresh();
        $this->assertEquals('passed', $onTimeInstance->status);
        $this->assertTrue((bool) $onTimeInstance->is_on_time);
        $this->assertNull($onTimeInstance->failure_reason);
        $this->assertFalse((bool) $onTimeSub->is_late);

        // Case 2: Related Todo task IS overdue -> KPI approval remains failed_late
        $lateTodo = \App\Models\TodoList::create([
            'task' => 'Overdue Todo Task',
            'todo_due_time_id' => $dueTime?->id,
            'todo_status_id' => $openStatus?->id,
            'due_date' => now()->subHours(3),
            'assigned_user_id' => $submitter->id,
            'created_by_user_id' => $approver->id,
            'requested_by_branch_id' => $branch->id,
            'requested_by_department_id' => $dept->id,
        ]);

        $lateInstance = KpiTaskInstance::create([
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $submitter->id,
            'todo_list_id' => $lateTodo->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->subHours(3),
            'status' => 'waiting_first_approval',
            'is_on_time' => false,
            'submitted_at' => now(),
            'period_type' => 'todo_on_demand',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 2,
        ]);

        $lateSub = KpiTaskSubmission::create([
            'task_instance_id' => $lateInstance->id,
            'submitted_by_user_id' => $submitter->id,
            'sequence' => 1,
            'submitted_at' => now(),
            'status' => 'submitted',
            'is_late' => true,
        ]);

        $lateStep = $lateSub->approvalSteps()->create([
            'step_order' => 1,
            'approver_user_id' => $approver->id,
            'role_label' => 'First Approver',
            'status' => 'pending',
        ]);

        $this->postJson("/api/v1/mobile/kpi-approvals/{$lateStep->id}/decide", [
            'decision' => 'approved',
            'remark' => 'Approved late',
        ])->assertOk();

        $lateInstance->refresh();
        $this->assertEquals('failed_late', $lateInstance->status);
        $this->assertFalse((bool) $lateInstance->is_on_time);
    }

    public function test_mobile_kpi_tasks_returns_monthly_progress_chart_metrics(): void
    {
        $user = User::factory()->create(['name' => 'Chart User']);
        $approver = User::factory()->create(['name' => 'Approver']);

        $group1 = KpiGroup::create([
            'name' => 'Group A',
            'rule_type' => 'pass_percentage',
            'target_percentage' => 10,
            'is_active' => true,
        ]);
        $group2 = KpiGroup::create([
            'name' => 'Group B',
            'rule_type' => 'pass_percentage',
            'target_percentage' => 100,
            'is_active' => true,
        ]);

        $tplDaily = KpiTaskTemplate::create([
            'kpi_group_id' => $group1->id,
            'title' => 'Daily Check',
            'slug' => 'daily-check-' . uniqid(),
            'frequency' => 'daily',
            'requires_images' => false,
            'is_active' => true,
            'created_by_user_id' => $approver->id,
        ]);
        \App\Models\Kpi\KpiTaskRule::create([
            'task_template_id' => $tplDaily->id,
            'rule_type' => 'pass_percentage',
            'target_percentage' => 10,
        ]);

        $tplWeekly = KpiTaskTemplate::create([
            'kpi_group_id' => $group2->id,
            'title' => 'Weekly Audit',
            'slug' => 'weekly-audit-' . uniqid(),
            'frequency' => 'weekly',
            'requires_images' => false,
            'is_active' => true,
            'created_by_user_id' => $approver->id,
        ]);
        \App\Models\Kpi\KpiTaskRule::create([
            'task_template_id' => $tplWeekly->id,
            'rule_type' => 'pass_percentage',
            'target_percentage' => 100,
        ]);

        $tplMonthly = KpiTaskTemplate::create([
            'kpi_group_id' => $group1->id,
            'title' => 'Monthly Report',
            'slug' => 'monthly-report-' . uniqid(),
            'frequency' => 'monthly',
            'requires_images' => false,
            'is_active' => true,
            'created_by_user_id' => $approver->id,
        ]);
        \App\Models\Kpi\KpiTaskRule::create([
            'task_template_id' => $tplMonthly->id,
            'rule_type' => 'pass_percentage',
            'target_percentage' => 100,
        ]);

        $a1 = KpiTaskAssignment::create([
            'task_template_id' => $tplDaily->id,
            'user_id' => $user->id,
            'first_approver_user_id' => $approver->id,
            'is_active' => true,
        ]);
        $a2 = KpiTaskAssignment::create([
            'task_template_id' => $tplWeekly->id,
            'user_id' => $user->id,
            'first_approver_user_id' => $approver->id,
            'is_active' => true,
        ]);
        $a3 = KpiTaskAssignment::create([
            'task_template_id' => $tplMonthly->id,
            'user_id' => $user->id,
            'first_approver_user_id' => $approver->id,
            'is_active' => true,
        ]);

        $monthStart = now()->startOfMonth();
        $monthEnd = now()->endOfMonth();

        // 1 passed daily (today) + 1 future daily (must NOT count in month-start-to-today daily total)
        KpiTaskInstance::create([
            'task_assignment_id' => $a1->id,
            'task_template_id' => $tplDaily->id,
            'kpi_group_id' => $group1->id,
            'user_id' => $user->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->endOfDay(),
            'status' => 'passed',
            'is_on_time' => true,
            'period_type' => 'daily',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
        ]);

        // 1 failed weekly in current week (Group B fails -> 1 of 2 groups passed = 50%)
        KpiTaskInstance::create([
            'task_assignment_id' => $a2->id,
            'task_template_id' => $tplWeekly->id,
            'kpi_group_id' => $group2->id,
            'user_id' => $user->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->endOfWeek(),
            'status' => 'failed_late',
            'is_on_time' => false,
            'period_type' => 'weekly',
            'period_start' => now()->startOfWeek()->toDateString(),
            'period_end' => now()->endOfWeek()->toDateString(),
            'period_index' => 1,
        ]);

        // 1 passed monthly in current month
        KpiTaskInstance::create([
            'task_assignment_id' => $a3->id,
            'task_template_id' => $tplMonthly->id,
            'kpi_group_id' => $group1->id,
            'user_id' => $user->id,
            'task_date' => $monthEnd->toDateString(),
            'due_at' => $monthEnd->copy()->endOfDay(),
            'status' => 'passed',
            'is_on_time' => true,
            'period_type' => 'monthly',
            'period_start' => $monthStart->toDateString(),
            'period_end' => $monthEnd->toDateString(),
            'period_index' => 1,
        ]);

        Sanctum::actingAs($user);
        $res = $this->getJson('/api/v1/mobile/tasks')->assertOk();

        $res->assertJsonPath('monthly_progress.total_groups', 2)
            ->assertJsonPath('monthly_progress.passed_groups', 1)
            ->assertJsonPath('monthly_progress.passed_percentage', 50)
            ->assertJsonPath('monthly_progress.daily.passed', 1)
            ->assertJsonPath('monthly_progress.weekly.passed', 0)
            ->assertJsonPath('monthly_progress.weekly.total', 1)
            ->assertJsonPath('monthly_progress.monthly.passed', 1)
            ->assertJsonPath('monthly_progress.monthly.total', 1);
    }

    public function test_mobile_user_can_upload_profile_photo_and_fetch_bio(): void
    {
        \Illuminate\Support\Facades\Storage::fake('public');

        $user = User::factory()->create(['name' => 'Avatar User']);
        Sanctum::actingAs($user);

        $photo = \Illuminate\Http\UploadedFile::fake()->image('avatar.jpg', 300, 300);

        $uploadRes = $this->post('/api/v1/mobile/auth/photo', [
            'photo' => $photo,
        ], ['Accept' => 'application/json']);

        $uploadRes->assertOk()
            ->assertJsonPath('user.name', 'Avatar User')
            ->assertJsonPath('user.email', $user->email);

        $user->refresh();
        $this->assertNotNull($user->profile_photo_path);
        $this->assertStringContainsString('/storage/profile-photos/', (string) $uploadRes->json('user.profile_photo_url'));

        $profileRes = $this->getJson('/api/v1/mobile/auth/user')->assertOk();
        $this->assertStringContainsString('/storage/profile-photos/', (string) $profileRes->json('user.profile_photo_url'));
    }

    public function test_todo_approval_and_notifications_include_linked_kpi_evidence_images(): void
    {
        $branch = \App\Models\Branch::first() ?? \App\Models\Branch::create(['name' => 'HQ']);
        $dept = \App\Models\Department::first() ?? \App\Models\Department::create(['name' => 'Ops']);
        $dueTime = \App\Models\TodoDueTime::first();
        $openStatus = \App\Models\TodoStatus::first();

        $requester = User::factory()->create([
            'name' => 'Todo Requester',
            'department_id' => $dept->id,
        ]);
        $resolver = User::factory()->create([
            'name' => 'Todo Resolver',
            'department_id' => $dept->id,
        ]);

        $group = KpiGroup::create([
            'name' => 'Evidence Group',
            'rule_type' => 'pass_percentage',
            'target_percentage' => 100,
            'is_active' => true,
        ]);
        $template = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Evidence KPI Task',
            'slug' => 'evidence-kpi-' . uniqid(),
            'frequency' => 'daily',
            'requires_images' => true,
            'is_active' => true,
            'created_by_user_id' => $requester->id,
        ]);

        $todo = \App\Models\TodoList::create([
            'task' => 'Close With Evidence Photos',
            'todo_due_time_id' => $dueTime?->id,
            'todo_status_id' => $openStatus?->id,
            'due_date' => now()->addHours(4),
            'assigned_user_id' => $resolver->id,
            'created_by_user_id' => $requester->id,
            'requested_by_branch_id' => $branch->id,
            'requested_by_department_id' => $dept->id,
        ]);

        $instance = KpiTaskInstance::create([
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $resolver->id,
            'todo_list_id' => $todo->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->addHours(4),
            'status' => 'waiting_first_approval',
            'is_on_time' => true,
            'submitted_at' => now(),
            'period_type' => 'todo_on_demand',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
        ]);

        $submission = KpiTaskSubmission::create([
            'task_instance_id' => $instance->id,
            'submitted_by_user_id' => $resolver->id,
            'sequence' => 1,
            'submitted_at' => now(),
            'status' => 'submitted',
            'is_late' => false,
        ]);

        $submission->images()->create([
            'image_path' => 'kpi-submissions/evidence-one.jpg',
            'title' => 'Photo 1',
        ]);
        $submission->images()->create([
            'image_path' => 'kpi-submissions/evidence-two.jpg',
            'title' => 'Photo 2',
        ]);

        $comment = \App\Models\TaskComment::create([
            'todo_list_id' => $todo->id,
            'user_id' => $resolver->id,
            'comment' => 'Completed with photos, please approve close.',
            'comment_type' => 'action_step',
            'action_status' => 'pending',
            'action_data' => [
                'type' => 'status_change',
                'kpi_submission_id' => $submission->id,
            ],
        ]);

        Sanctum::actingAs($requester);

        $dashRes = $this->getJson('/api/v1/mobile/todo/dashboard')->assertOk();
        $approvalItem = collect($dashRes->json('approval_needed'))
            ->firstWhere('comment_id', $comment->id);

        $this->assertNotNull($approvalItem);
        $this->assertCount(2, $approvalItem['evidence_images'] ?? []);
        $this->assertStringContainsString('kpi-submissions/evidence-one.jpg', $approvalItem['evidence_images'][0]['image_url']);
        $this->assertStringContainsString('kpi-submissions/evidence-two.jpg', $approvalItem['evidence_images'][1]['image_url']);

        $notifRes = $this->getJson('/api/v1/mobile/notifications')->assertOk();
        $pendingAlert = collect($notifRes->json('notifications'))
            ->firstWhere('task_comment_id', $comment->id);

        $this->assertNotNull($pendingAlert);
        $this->assertCount(2, $pendingAlert['evidence_images'] ?? []);
        $this->assertStringContainsString('kpi-submissions/evidence-one.jpg', $pendingAlert['evidence_images'][0]['image_url']);
    }
}
