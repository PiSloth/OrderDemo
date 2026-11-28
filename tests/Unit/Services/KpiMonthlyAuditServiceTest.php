<?php

namespace Tests\Unit\Services;

use App\Models\Kpi\KpiGroup;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskRule;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\Kpi\KpiTaskTemplate;
use App\Models\User;
use App\Services\Kpi\KpiMonthlyAuditService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class KpiMonthlyAuditServiceTest extends TestCase
{
    use RefreshDatabase;

    protected KpiMonthlyAuditService $service;

    protected function setUp(): void
    {
        parent::setUp();
        $this->service = app(KpiMonthlyAuditService::class);
    }

    public function test_overdue_october_task_submitted_in_november_and_passed_only_counts_in_october(): void
    {
        $user = User::factory()->create();
        [$group, $template, $assignment] = $this->createKpiSetup($user, 'monthly', 'Monthly Report');

        $instance = KpiTaskInstance::create([
            'task_assignment_id' => $assignment->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'period_type' => 'monthly',
            'period_start' => '2026-10-01',
            'period_end' => '2026-10-31',
            'period_index' => 1,
            'task_date' => '2026-10-26',
            'due_at' => '2026-10-26 23:59:59',
            'submitted_at' => '2026-11-02 10:00:00',
            'status' => 'passed',
            'final_outcome' => 'passed',
            'finalized_at' => '2026-11-02 12:00:00',
        ]);

        KpiTaskSubmission::create([
            'task_instance_id' => $instance->id,
            'submitted_by_user_id' => $user->id,
            'sequence' => 1,
            'status' => 'approved',
            'submitted_at' => '2026-11-02 10:00:00',
            'is_late' => true,
        ]);

        // October 2026 matrix
        $octMatrix = $this->service->buildAuditMatrix(
            $user->id,
            Carbon::parse('2026-10-01')->startOfMonth(),
            Carbon::parse('2026-10-01')->endOfMonth()
        );

        $this->assertEquals(1, $octMatrix['overall']['must_do_count']);
        $this->assertEquals(1, $octMatrix['overall']['passed_count']);
        $this->assertEquals(100, $octMatrix['overall']['percentage']);

        $octRow = $octMatrix['rows']->first();
        $oct26Cell = collect($octRow['cells'])->firstWhere('date', '2026-10-26');
        $this->assertNotEmpty($oct26Cell['markers']);
        $this->assertEquals('approved', $oct26Cell['markers'][0]['type']);

        // November 2026 matrix: October task must NOT leak into November
        $novMatrix = $this->service->buildAuditMatrix(
            $user->id,
            Carbon::parse('2026-11-01')->startOfMonth(),
            Carbon::parse('2026-11-01')->endOfMonth()
        );

        $this->assertEquals(0, $novMatrix['overall']['must_do_count']);
        $this->assertEquals(0, $novMatrix['overall']['passed_count']);
        $this->assertCount(0, $novMatrix['instances']);
    }

    public function test_overdue_october_task_submitted_in_november_waiting_approval_shows_in_october_audit_table(): void
    {
        $user = User::factory()->create();
        [$group, $template, $assignment] = $this->createKpiSetup($user, 'monthly', 'Pending Overdue Task');

        $instance = KpiTaskInstance::create([
            'task_assignment_id' => $assignment->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'period_type' => 'monthly',
            'period_start' => '2026-10-01',
            'period_end' => '2026-10-31',
            'period_index' => 1,
            'task_date' => '2026-10-26',
            'due_at' => '2026-10-26 23:59:59',
            'submitted_at' => '2026-11-02 09:30:00',
            'status' => 'waiting_first_approval',
        ]);

        KpiTaskSubmission::create([
            'task_instance_id' => $instance->id,
            'submitted_by_user_id' => $user->id,
            'sequence' => 1,
            'status' => 'pending',
            'submitted_at' => '2026-11-02 09:30:00',
            'is_late' => true,
        ]);

        $octMatrix = $this->service->buildAuditMatrix(
            $user->id,
            Carbon::parse('2026-10-01')->startOfMonth(),
            Carbon::parse('2026-10-01')->endOfMonth()
        );

        $octRow = $octMatrix['rows']->first();
        $oct26Cell = collect($octRow['cells'])->firstWhere('date', '2026-10-26');
        $this->assertNotEmpty($oct26Cell['markers']);
        $this->assertEquals('pending', $oct26Cell['markers'][0]['type']);
        $this->assertEquals('Pending Approval', $oct26Cell['markers'][0]['label']);

        $novMatrix = $this->service->buildAuditMatrix(
            $user->id,
            Carbon::parse('2026-11-01')->startOfMonth(),
            Carbon::parse('2026-11-01')->endOfMonth()
        );

        $this->assertCount(0, $novMatrix['instances']);
    }

    public function test_option_a_keeps_in_month_submission_date_for_non_daily_and_pins_cross_month_to_due_date(): void
    {
        $user = User::factory()->create();
        [$group, $template, $assignment] = $this->createKpiSetup($user, 'monthly', 'Monthly Option A Task');

        // Submitted within same month (Oct 15) -> should show on Oct 15
        $inMonthInstance = KpiTaskInstance::create([
            'task_assignment_id' => $assignment->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'period_type' => 'monthly',
            'period_start' => '2026-10-01',
            'period_end' => '2026-10-31',
            'period_index' => 1,
            'task_date' => '2026-10-01',
            'due_at' => '2026-10-31 23:59:59',
            'submitted_at' => '2026-10-15 10:00:00',
            'status' => 'passed',
        ]);

        // Submitted in next month (Nov 2) -> should pin to due date (Oct 31)
        $crossMonthInstance = KpiTaskInstance::create([
            'task_assignment_id' => $assignment->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'period_type' => 'monthly',
            'period_start' => '2026-10-01',
            'period_end' => '2026-10-31',
            'period_index' => 2,
            'task_date' => '2026-10-01',
            'due_at' => '2026-10-31 23:59:59',
            'submitted_at' => '2026-11-02 10:00:00',
            'status' => 'passed',
        ]);

        $inMonthMarker = $this->service->markerForInstanceOnDate($inMonthInstance, '2026-10-15');
        $this->assertNotNull($inMonthMarker);
        $this->assertEquals('approved', $inMonthMarker['type']);

        $crossMonthMarkerOnDue = $this->service->markerForInstanceOnDate($crossMonthInstance, '2026-10-31');
        $this->assertNotNull($crossMonthMarkerOnDue);
        $this->assertEquals('approved', $crossMonthMarkerOnDue['type']);

        $crossMonthMarkerOnSub = $this->service->markerForInstanceOnDate($crossMonthInstance, '2026-11-02');
        $this->assertNull($crossMonthMarkerOnSub);
    }

    public function test_daily_task_submitted_in_next_month_stays_on_belonged_task_date(): void
    {
        $user = User::factory()->create();
        [$group, $template, $assignment] = $this->createKpiSetup($user, 'daily', 'Daily Checklist');

        $instance = KpiTaskInstance::create([
            'task_assignment_id' => $assignment->id,
            'task_template_id' => $template->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'period_type' => 'daily',
            'period_start' => '2026-10-26',
            'period_end' => '2026-10-26',
            'period_index' => 1,
            'task_date' => '2026-10-26',
            'due_at' => '2026-10-26 18:00:00',
            'submitted_at' => '2026-11-02 09:00:00',
            'status' => 'passed',
        ]);

        $octMarker = $this->service->markerForInstanceOnDate($instance, '2026-10-26');
        $this->assertNotNull($octMarker);
        $this->assertEquals('approved', $octMarker['type']);

        $novMarker = $this->service->markerForInstanceOnDate($instance, '2026-11-02');
        $this->assertNull($novMarker);

        $novMatrix = $this->service->buildAuditMatrix(
            $user->id,
            Carbon::parse('2026-11-01')->startOfMonth(),
            Carbon::parse('2026-11-01')->endOfMonth()
        );
        $this->assertCount(0, $novMatrix['instances']);
    }

    protected function createKpiSetup(User $user, string $frequency, string $title): array
    {
        $group = KpiGroup::create([
            'name' => 'Test KPI Group',
            'rule_type' => KpiTaskRule::TYPE_PASS_PERCENTAGE,
            'target_percentage' => 80.00,
            'is_active' => true,
        ]);

        $template = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => $title,
            'slug' => str($title)->slug() . '-' . uniqid(),
            'frequency' => $frequency,
            'monthly_required_count' => 1,
            'is_active' => true,
        ]);

        $assignment = KpiTaskAssignment::create([
            'task_template_id' => $template->id,
            'user_id' => $user->id,
            'is_active' => true,
            'starts_on' => '2026-10-01',
        ]);

        return [$group, $template, $assignment];
    }
}
