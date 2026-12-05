<?php

namespace Tests\Feature\Todo;

use App\Models\Branch;
use App\Models\Department;
use App\Models\TodoCategory;
use App\Models\TodoDueTime;
use App\Models\TodoList;
use App\Models\TodoPriority;
use App\Models\TodoStatus;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MobileTodoDashboardTest extends TestCase
{
    use DatabaseTransactions;

    protected User $user;
    protected User $otherUser;
    protected TodoDueTime $dueTime;
    protected TodoStatus $openStatus;
    protected TodoStatus $completedStatus;
    protected TodoStatus $cancelledStatus;
    protected TodoPriority $criticalPriority;
    protected TodoPriority $lowPriority;
    protected Branch $branch;
    protected Department $department;

    protected function setUp(): void
    {
        parent::setUp();

        $templateUser = User::first();
        $this->branch = Branch::firstOrFail();
        $this->department = Department::firstOrFail();

        $regularPositionId = \App\Models\Position::where('name', 'not like', '%super%')
            ->where('name', 'not like', '%admin%')
            ->value('id') ?? ($templateUser?->position_id ?? 1);

        $this->user = User::create([
            'name' => 'Dashboard Test User',
            'email' => 'todo_dash_' . uniqid() . '@test.local',
            'password' => Hash::make('password'),
            'role' => 'user',
            'suspended' => false,
            'position_id' => $regularPositionId,
            'branch_id' => $this->branch->id,
            'department_id' => $this->department->id,
        ]);

        $this->otherUser = User::create([
            'name' => 'Other Test User',
            'email' => 'todo_other_' . uniqid() . '@test.local',
            'password' => Hash::make('password'),
            'role' => 'user',
            'suspended' => false,
            'position_id' => $regularPositionId,
            'branch_id' => $this->branch->id,
            'department_id' => $this->department->id,
        ]);

        $category = TodoCategory::first() ?? TodoCategory::create([
            'name' => 'Test Category',
            'department_id' => $this->department->id,
        ]);

        $maxRank = (int) TodoPriority::max('rank');

        $this->criticalPriority = TodoPriority::where('level', 'like', '%crit%')->first()
            ?? TodoPriority::create([
                'level' => 'Critical',
                'rank' => $maxRank + 1,
                'color_code' => 'red',
            ]);

        $this->lowPriority = TodoPriority::where('level', 'like', '%low%')->first()
            ?? TodoPriority::create([
                'level' => 'Low',
                'rank' => $maxRank + 2,
                'color_code' => 'gray',
            ]);

        $this->dueTime = TodoDueTime::first() ?? TodoDueTime::create([
            'todo_category_id' => $category->id,
            'todo_priority_id' => $this->criticalPriority->id,
            'duration' => 2,
            'description' => 'Default SLA',
        ]);

        $this->openStatus = TodoStatus::firstOrCreate(
            ['status' => 'new'],
            ['description' => 'Open', 'color_code' => 'blue']
        );

        $this->completedStatus = TodoStatus::firstOrCreate(
            ['status' => 'completed'],
            ['description' => 'Completed', 'color_code' => 'green']
        );

        $this->cancelledStatus = TodoStatus::firstOrCreate(
            ['status' => 'cancelled'],
            ['description' => 'Cancelled', 'color_code' => 'gray']
        );
    }

    protected function createTodo(array $overrides = []): TodoList
    {
        return TodoList::create(array_merge([
            'todo_due_time_id' => $this->dueTime->id,
            'todo_status_id' => $this->openStatus->id,
            'todo_priority_id' => $this->lowPriority->id,
            'task' => 'Sample Task',
            'due_date' => now()->addHours(2),
            'estimated_minutes' => 60,
            'assigned_user_id' => $this->user->id,
            'created_by_user_id' => $this->user->id,
            'requested_by_branch_id' => $this->branch->id,
            'requested_by_department_id' => $this->department->id,
        ], $overrides));
    }

    public function test_empty_dashboard_returns_safe_zero_metrics(): void
    {
        Sanctum::actingAs($this->user);

        $response = $this->getJson('/api/v1/mobile/todo/dashboard');

        $response->assertOk()
            ->assertJsonPath('overview.remaining', 0)
            ->assertJsonPath('overview.completed_today', 0)
            ->assertJsonPath('overview.overdue', 0)
            ->assertJsonPath('overview.completion_percentage', 0)
            ->assertJsonPath('overview.status_label', 'On track')
            ->assertJsonCount(0, 'attention_required')
            ->assertJsonCount(0, 'today_tasks')
            ->assertJsonPath('upcoming.counts.total', 0);
    }

    public function test_overdue_due_today_upcoming_and_exclusions_are_accurate(): void
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        Carbon::setTestNow(Carbon::create(2026, 12, 3, 14, 0, 0, $tz));

        // 1. Overdue task
        $this->createTodo([
            'task' => 'Overdue Reconciliation',
            'todo_priority_id' => $this->criticalPriority->id,
            'due_date' => Carbon::create(2026, 12, 1, 16, 0, 0, $tz),
            'estimated_minutes' => 180,
        ]);

        // 2. Due today (not overdue)
        $this->createTodo([
            'task' => 'Due Today Review',
            'due_date' => Carbon::create(2026, 12, 3, 16, 0, 0, $tz),
            'estimated_minutes' => 90,
        ]);

        // 3. Tomorrow
        $this->createTodo([
            'task' => 'Tomorrow Task',
            'due_date' => Carbon::create(2026, 12, 4, 15, 0, 0, $tz),
        ]);

        // 4. Next 3 days
        $this->createTodo([
            'task' => 'In 3 Days Task',
            'due_date' => Carbon::create(2026, 12, 6, 15, 0, 0, $tz),
        ]);

        // 5. Next 7 days
        $this->createTodo([
            'task' => 'In 6 Days Task',
            'due_date' => Carbon::create(2026, 12, 9, 15, 0, 0, $tz),
        ]);

        // 6. Later
        $this->createTodo([
            'task' => 'Later Task',
            'due_date' => Carbon::create(2026, 12, 20, 15, 0, 0, $tz),
        ]);

        // 7. Completed today (even with past due_date -> must NOT count as overdue!)
        $this->createTodo([
            'task' => 'Already Done',
            'todo_status_id' => $this->completedStatus->id,
            'due_date' => Carbon::create(2026, 12, 1, 10, 0, 0, $tz),
            'closed_at' => Carbon::create(2026, 12, 3, 11, 0, 0, $tz),
            'closed_by_user_id' => $this->user->id,
        ]);

        // 8. Cancelled task (must NOT count as overdue or remaining!)
        $this->createTodo([
            'task' => 'Cancelled Task',
            'todo_status_id' => $this->cancelledStatus->id,
            'due_date' => Carbon::create(2026, 12, 1, 10, 0, 0, $tz),
        ]);

        // 9. Another user's overdue task (must NOT leak!)
        $this->createTodo([
            'task' => 'Other User Secret Task',
            'assigned_user_id' => $this->otherUser->id,
            'created_by_user_id' => $this->otherUser->id,
            'due_date' => Carbon::create(2026, 12, 1, 10, 0, 0, $tz),
        ]);

        Sanctum::actingAs($this->user);

        $response = $this->getJson('/api/v1/mobile/todo/dashboard');

        $response->assertOk()
            ->assertJsonPath('overview.remaining', 6)
            ->assertJsonPath('overview.completed_today', 1)
            ->assertJsonPath('overview.overdue', 1)
            ->assertJsonPath('overview.due_today', 1)
            ->assertJsonPath('overview.status_label', 'Attention needed')
            ->assertJsonCount(2, 'attention_required')
            ->assertJsonPath('attention_required.0.title', 'Overdue Reconciliation')
            ->assertJsonPath('attention_required.0.is_overdue', true)
            ->assertJsonPath('attention_required.1.title', 'Due Today Review')
            ->assertJsonPath('attention_required.1.is_due_today', true)
            ->assertJsonPath('upcoming.counts.tomorrow', 1)
            ->assertJsonPath('upcoming.counts.next_3_days', 1)
            ->assertJsonPath('upcoming.counts.next_7_days', 1)
            ->assertJsonPath('upcoming.counts.later', 1)
            ->assertJsonPath('upcoming.counts.total', 4);

        Carbon::setTestNow();
    }

    public function test_quick_add_and_toggle_complete_with_authorization(): void
    {
        Sanctum::actingAs($this->user);

        // Quick add without deadline (null due_date must be supported)
        $createRes = $this->postJson('/api/v1/mobile/todo/tasks', [
            'task' => 'Prepare Gold Audit Summary',
            'todo_priority_id' => $this->criticalPriority->id,
            'estimated_minutes' => 45,
            'due_date' => null,
        ]);

        $createRes->assertCreated()
            ->assertJsonPath('task.title', 'Prepare Gold Audit Summary')
            ->assertJsonPath('task.estimated_minutes', 45)
            ->assertJsonPath('task.due_date', null);

        $taskId = $createRes->json('task.id');

        // One-click complete
        $completeRes = $this->patchJson("/api/v1/mobile/todo/tasks/{$taskId}/toggle-complete");
        $completeRes->assertOk()
            ->assertJsonPath('task.is_completed', true);

        // Undo / reopen
        $reopenRes = $this->patchJson("/api/v1/mobile/todo/tasks/{$taskId}/toggle-complete");
        $reopenRes->assertOk()
            ->assertJsonPath('task.is_completed', false);

        // Another user must NOT be able to complete this user's task
        Sanctum::actingAs($this->otherUser);
        $forbiddenRes = $this->patchJson("/api/v1/mobile/todo/tasks/{$taskId}/toggle-complete");
        $forbiddenRes->assertForbidden();
    }

    public function test_manual_due_date_overrides_auto_sla_calculation(): void
    {
        Sanctum::actingAs($this->user);

        // Sunday night (off-hours & weekend) — must be saved verbatim without office-hours adjustment
        $manualDueDate = '2026-12-06 22:15:00';

        $res = $this->postJson('/api/v1/mobile/todo/tasks', [
            'task' => 'Manual Deadline Audit',
            'todo_due_time_id' => $this->dueTime->id,
            'due_date' => $manualDueDate,
        ]);

        $res->assertCreated()
            ->assertJsonPath('task.title', 'Manual Deadline Audit');

        $saved = TodoList::findOrFail($res->json('task.id'));
        $this->assertEquals(
            '2026-12-06 22:15',
            $saved->due_date->timezone(config('app.timezone', 'Asia/Yangon'))->format('Y-m-d H:i')
        );
    }

    public function test_close_task_enforces_kpi_photo_and_auto_submits_with_close_request(): void
    {
        \Illuminate\Support\Facades\Storage::fake('public');

        $group = \App\Models\Kpi\KpiGroup::create([
            'name' => 'Audit Evidence Group',
            'is_active' => true,
        ]);

        $template = \App\Models\Kpi\KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Photo Verification KPI',
            'slug' => 'photo-verification-kpi-' . uniqid(),
            'frequency' => 'daily',
            'requires_images' => true,
            'min_images' => 1,
            'image_remark_required' => true,
            'is_active' => true,
            'created_by_user_id' => $this->otherUser->id,
        ]);

        // Task requested by otherUser, assigned to $this->user (resolver)
        $todo = $this->createTodo([
            'task' => 'Verify Branch Display',
            'created_by_user_id' => $this->otherUser->id,
            'assigned_user_id' => $this->user->id,
        ]);

        $kpiInstance = \App\Models\Kpi\KpiTaskInstance::create([
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $this->user->id,
            'task_date' => now()->toDateString(),
            'due_at' => now()->addHours(4),
            'status' => 'pending',
            'is_on_time' => true,
            'period_type' => 'todo_on_demand',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
            'todo_list_id' => $todo->id,
        ]);
        $todo->update(['kpi_task_instance_id' => $kpiInstance->id]);

        Sanctum::actingAs($this->user);

        // 1. Missing photo must be rejected with 422
        $missingPhoto = $this->postJson("/api/v1/mobile/todo/tasks/{$todo->id}/close", [
            'note' => 'Completed display check',
        ]);
        $missingPhoto->assertStatus(422)
            ->assertJsonValidationErrors(['images']);

        // 2. Uploading photo + note auto-submits KPI task and sends close request to requester
        $photo = \Illuminate\Http\UploadedFile::fake()->image('evidence.jpg', 400, 300);

        $closeRes = $this->post("/api/v1/mobile/todo/tasks/{$todo->id}/close", [
            'status' => 'success',
            'note' => 'Display verified with photo evidence.',
            'images' => [$photo],
        ], ['Accept' => 'application/json']);

        $closeRes->assertOk()
            ->assertJsonPath('close_request_submitted', true)
            ->assertJsonPath('kpi_submitted', true)
            ->assertJsonPath('closed', false)
            ->assertJsonPath('task.has_pending_close_request', true);

        // Verify KPI instance was auto-submitted with image
        $kpiInstance->refresh();
        $this->assertEquals('pending_approval', $kpiInstance->status);
        $this->assertNotNull($kpiInstance->submitted_at);
        $this->assertDatabaseHas('kpi_task_submissions', [
            'task_instance_id' => $kpiInstance->id,
            'submitted_by_user_id' => $this->user->id,
            'employee_remark' => 'Display verified with photo evidence.',
        ]);
        $this->assertEquals(1, \App\Models\Kpi\KpiTaskSubmissionImage::count());

        // Verify close request action_step comment was created for requester approval
        $this->assertDatabaseHas('task_comments', [
            'todo_list_id' => $todo->id,
            'user_id' => $this->user->id,
            'comment_type' => 'action_step',
            'action_status' => 'pending',
        ]);
    }

    public function test_comments_and_due_date_change_request_follow_web_rules(): void
    {
        $futureTodo = $this->createTodo([
            'task' => 'Future Inventory Check',
            'created_by_user_id' => $this->otherUser->id,
            'assigned_user_id' => $this->user->id,
            'due_date' => now()->addDays(2),
        ]);

        $overdueTodo = $this->createTodo([
            'task' => 'Overdue Audit',
            'created_by_user_id' => $this->otherUser->id,
            'assigned_user_id' => $this->user->id,
            'due_date' => now()->subDay(),
        ]);

        Sanctum::actingAs($this->user);

        // 1. Add normal comment & list comments
        $commentRes = $this->postJson("/api/v1/mobile/todo/tasks/{$futureTodo->id}/comments", [
            'comment' => 'Working on this now.',
            'comment_type' => 'normal',
        ]);
        $commentRes->assertCreated()
            ->assertJsonPath('comment.comment', 'Working on this now.');

        $listRes = $this->getJson("/api/v1/mobile/todo/tasks/{$futureTodo->id}/comments");
        $listRes->assertOk()
            ->assertJsonCount(1, 'comments');

        // 2. Overdue task cannot request due date change (422)
        $overdueReq = $this->postJson("/api/v1/mobile/todo/tasks/{$overdueTodo->id}/comments", [
            'comment' => 'Need more time',
            'comment_type' => 'action_step',
            'action_data' => [
                'type' => 'due_date_change',
                'new_due_date' => now()->addDays(3)->format('Y-m-d H:i:s'),
                'reason' => 'Waiting for vendor',
            ],
        ]);
        $overdueReq->assertStatus(422);

        // 3. Future task due date change request succeeds (201)
        $dueReq = $this->postJson("/api/v1/mobile/todo/tasks/{$futureTodo->id}/comments", [
            'comment' => 'Requested due date change: Waiting for vendor',
            'comment_type' => 'action_step',
            'action_data' => [
                'type' => 'due_date_change',
                'new_due_date' => now()->addDays(4)->format('Y-m-d H:i:s'),
                'reason' => 'Waiting for vendor',
            ],
        ]);
        $dueReq->assertCreated()
            ->assertJsonPath('comment.comment_type', 'action_step')
            ->assertJsonPath('comment.action_status', 'pending');

        // 4. Duplicate pending due date change request is blocked (422)
        $dupReq = $this->postJson("/api/v1/mobile/todo/tasks/{$futureTodo->id}/comments", [
            'comment' => 'Another request',
            'comment_type' => 'action_step',
            'action_data' => [
                'type' => 'due_date_change',
                'new_due_date' => now()->addDays(5)->format('Y-m-d H:i:s'),
                'reason' => 'Still waiting',
            ],
        ]);
        $dupReq->assertStatus(422);
    }

    public function test_push_token_registration_and_new_task_push_dispatch(): void
    {
        \Illuminate\Support\Facades\Http::fake([
            \App\Services\Mobile\ExpoPushService::EXPO_PUSH_URL => \Illuminate\Support\Facades\Http::response(['data' => ['status' => 'ok']], 200),
        ]);

        Sanctum::actingAs($this->user);

        // Register Expo push token
        $token = 'ExponentPushToken[test-token-12345]';
        $regRes = $this->postJson('/api/v1/mobile/push-token', [
            'expo_push_token' => $token,
        ]);
        $regRes->assertOk();
        $this->assertEquals($token, $this->user->fresh()->expo_push_token);

        // Another user assigns a new task to $this->user -> must dispatch Expo push
        Sanctum::actingAs($this->otherUser);
        $createRes = $this->postJson('/api/v1/mobile/todo/tasks', [
            'task' => 'Urgent Counter Check',
            'assigned_user_id' => $this->user->id,
            'todo_due_time_id' => $this->dueTime->id,
        ]);
        $createRes->assertCreated();

        \Illuminate\Support\Facades\Http::assertSent(function ($request) use ($token) {
            return $request->url() === \App\Services\Mobile\ExpoPushService::EXPO_PUSH_URL
                && $request['to'] === $token
                && str_contains($request['body'], 'Urgent Counter Check');
        });
    }
}
