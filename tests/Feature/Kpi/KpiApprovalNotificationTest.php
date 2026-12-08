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
}
