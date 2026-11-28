<?php

namespace Tests\Feature\Kpi;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Kpi\KpiGroup;
use App\Models\Kpi\KpiTaskApprovalStep;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskRule;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\Kpi\KpiTaskTemplate;
use App\Models\TodoCategory;
use App\Models\TodoDueTime;
use App\Models\TodoList;
use App\Models\TodoPriority;
use App\Models\TodoStatus;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class LinkedTodoKpiSubmissionFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_one_submitter_shares_photo_restricts_other_staff_and_single_approval_completes_all_linked_instances(): void
    {
        Storage::fake('public');
        $this->withoutMiddleware(\App\Http\Middleware\VerifyCsrfToken::class);

        $staffA = User::factory()->create(['name' => 'Staff A']);
        $staffB = User::factory()->create(['name' => 'Staff B']);
        $approver = User::factory()->create(['name' => 'Manager Approver']);

        Gate::define('kpiApproveTasks', fn (User $u) => (int) $u->id === (int) $approver->id);

        $closedStatus = TodoStatus::create([
            'status' => 'Successed',
            'description' => 'Closed',
            'color_code' => '#10b981',
        ]);

        $category = TodoCategory::create(['name' => 'Maintenance']);
        $priority = TodoPriority::create(['level' => 'Normal', 'rank' => 1]);
        $dueTime = TodoDueTime::create([
            'todo_category_id' => $category->id,
            'todo_priority_id' => $priority->id,
            'duration' => 24,
        ]);

        $branch = Branch::create(['name' => 'HQ Branch']);
        $department = Department::create(['name' => 'Operations']);

        $todo = TodoList::create([
            'todo_due_time_id' => $dueTime->id,
            'requested_by_branch_id' => $branch->id,
            'requested_by_department_id' => $department->id,
            'task' => 'Shared Branch Maintenance',
            'todo_status_id' => $closedStatus->id,
            'assigned_user_id' => $staffA->id,
            'created_by_user_id' => $approver->id,
            'due_date' => now()->addHours(4),
            'closed_by_user_id' => $approver->id,
            'closed_at' => now(),
        ]);

        $group = KpiGroup::create([
            'name' => 'Operations KPI',
            'rule_type' => KpiTaskRule::TYPE_PASS_PERCENTAGE,
            'target_percentage' => 80.00,
            'is_active' => true,
        ]);

        $template = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Maintenance Evidence',
            'slug' => 'maintenance-evidence-' . uniqid(),
            'frequency' => 'on_demand',
            'monthly_required_count' => 1,
            'requires_images' => true,
            'min_images' => 1,
            'max_images' => 5,
            'image_remark_required' => false,
            'is_active' => true,
        ]);

        $assignmentA = KpiTaskAssignment::create([
            'task_template_id' => $template->id,
            'user_id' => $staffA->id,
            'first_approver_user_id' => $approver->id,
            'final_approver_user_id' => null,
            'assignment_source' => 'todo_on_demand',
            'is_active' => true,
        ]);

        $assignmentB = KpiTaskAssignment::create([
            'task_template_id' => $template->id,
            'user_id' => $staffB->id,
            'first_approver_user_id' => $approver->id,
            'final_approver_user_id' => null,
            'assignment_source' => 'todo_on_demand',
            'is_active' => true,
        ]);

        $instanceA = KpiTaskInstance::create([
            'task_assignment_id' => $assignmentA->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $staffA->id,
            'todo_list_id' => $todo->id,
            'period_type' => 'todo_on_demand',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
            'task_date' => now()->toDateString(),
            'due_at' => now()->addHours(4),
            'status' => 'pending',
        ]);

        $instanceB = KpiTaskInstance::create([
            'task_assignment_id' => $assignmentB->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $staffB->id,
            'todo_list_id' => $todo->id,
            'period_type' => 'todo_on_demand',
            'period_start' => now()->toDateString(),
            'period_end' => now()->toDateString(),
            'period_index' => 1,
            'task_date' => now()->toDateString(),
            'due_at' => now()->addHours(4),
            'status' => 'pending',
        ]);

        // 1. Staff A submits with photo evidence
        $photo = UploadedFile::fake()->image('proof.jpg', 400, 300);

        $this->actingAs($staffA)
            ->post("/kpi/tasks/{$instanceA->id}/submit", [
                'employee_remark' => 'Completed together',
                'photos' => [$photo],
                'photo_titles' => ['Fixed AC unit'],
                'photo_remarks' => ['Tested OK'],
            ])
            ->assertSessionHasNoErrors();

        $instanceA->refresh();
        $instanceB->refresh();

        $this->assertEquals('waiting_first_approval', $instanceA->status);
        $this->assertEquals('waiting_first_approval', $instanceB->status);

        $subA = KpiTaskSubmission::with(['images', 'approvalSteps'])->where('task_instance_id', $instanceA->id)->first();
        $subB = KpiTaskSubmission::with(['images', 'approvalSteps'])->where('task_instance_id', $instanceB->id)->first();

        $this->assertNotNull($subA);
        $this->assertNotNull($subB);
        $this->assertCount(1, $subA->images);
        $this->assertCount(1, $subB->images);
        // Photo path is shared between Staff A and Staff B
        $this->assertEquals($subA->images->first()->image_path, $subB->images->first()->image_path);
        $this->assertEquals('Fixed AC unit', $subB->images->first()->title);

        // Single-step approval only (no duplicate step 2)
        $this->assertCount(1, $subA->approvalSteps);
        $this->assertCount(1, $subB->approvalSteps);

        // 2. Staff B is restricted from submitting again for the same Todo task
        $photo2 = UploadedFile::fake()->image('duplicate.jpg', 400, 300);
        $this->actingAs($staffB)
            ->post("/kpi/tasks/{$instanceB->id}/submit", [
                'employee_remark' => 'Trying duplicate submit',
                'photos' => [$photo2],
                'photo_titles' => ['Duplicate'],
                'photo_remarks' => [''],
            ])
            ->assertSessionHasErrors(['task']);

        $this->assertEquals(1, KpiTaskSubmission::where('task_instance_id', $instanceB->id)->count());

        // 3. Approver approves Staff A's step -> BOTH Staff A & Staff B auto-complete (status + submission + approval step)
        $stepA = $subA->approvalSteps->first();

        $this->actingAs($approver)
            ->post("/kpi/audit/step/{$stepA->id}/approve", ['remark' => 'Looks great'])
            ->assertSessionHasNoErrors();

        $instanceA->refresh();
        $instanceB->refresh();
        $subA->refresh();
        $subB->refresh();
        $stepB = KpiTaskApprovalStep::where('task_submission_id', $subB->id)->first();

        $this->assertEquals('passed', $instanceA->status);
        $this->assertEquals('passed', $instanceB->status);
        $this->assertEquals('approved', $subA->status);
        $this->assertEquals('approved', $subB->status);
        $this->assertEquals('approved', $stepB->status);
    }
}
