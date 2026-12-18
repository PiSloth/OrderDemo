<?php

namespace Tests\Feature\AI;

use App\AI\Analysis\Registry\AnalysisRegistry;
use App\AI\Analysis\Registry\DatasetRegistry;
use App\AI\Analysis\Services\AIAnalysisOrchestrator;
use App\AI\Analysis\Services\AnalysisRunnerService;
use App\AI\Services\AISettingsService;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Hash;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AIRegistryModulesTest extends TestCase
{
    use DatabaseTransactions;

    protected function makeSuperAdmin(): User
    {
        Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $branchId = (int) (Branch::value('id') ?? Branch::create(['name' => 'AI Test Branch'])->id);
        $positionId = (int) (Position::value('id') ?? Position::create(['name' => 'Staff'])->id);

        $user = User::create([
            'name' => 'AI Registry Admin ' . uniqid(),
            'email' => 'aireg_' . uniqid() . '@example.test',
            'password' => Hash::make('password'),
            'branch_id' => $branchId,
            'position_id' => $positionId,
        ]);

        $user->assignRole('super_admin');

        return $user;
    }

    public function test_kpi_todo_and_erp_issue_modules_are_registered_and_in_default_settings(): void
    {
        $datasets = app(DatasetRegistry::class)->all();
        $analyses = app(AnalysisRegistry::class)->all();
        $defaults = app(AISettingsService::class)->defaults();

        foreach (['kpi_analysis', 'sale_kpi_analysis', 'todo_task_analysis', 'erp_issue_analysis'] as $dsId) {
            $this->assertArrayHasKey($dsId, $datasets);
            $this->assertContains($dsId, $defaults['enabled_datasets']);
        }

        foreach ([
            'kpi_employee_summary',
            'kpi_task_status_summary',
            'sale_kpi_target_vs_actual',
            'sale_kpi_daily_trend',
            'sale_kpi_by_weekday',
            'sales_by_weekday',
            'todo_task_status_summary',
            'todo_task_workload_by_user',
            'erp_issue_status_summary',
            'erp_issue_sla_by_department',
            'erp_issue_by_category',
            'erp_issue_by_assignee',
            'erp_issue_recent_list',
        ] as $anId) {
            $this->assertArrayHasKey($anId, $analyses);
            $this->assertContains($anId, $defaults['enabled_analyses']);
        }
    }

    public function test_orchestrator_detects_kpi_todo_and_erp_issue_prompts(): void
    {
        $orchestrator = app(AIAnalysisOrchestrator::class);

        $this->assertTrue($orchestrator->looksLikeBusinessDataQuestion('Show me KPI task status breakdown this month'));
        $this->assertTrue($orchestrator->looksLikeBusinessDataQuestion('What is our Sale KPI target achievement this week?'));
        $this->assertTrue($orchestrator->looksLikeBusinessDataQuestion('ဆိုင်ခွဲတွေမှာ Mon to Sun ဘယ်ရက်တွေက ရောင်းအားအကောင်းဆုံးလဲ?'));
        $this->assertTrue($orchestrator->looksLikeBusinessDataQuestion('How many overdue todo tasks do we have?'));
        $this->assertTrue($orchestrator->looksLikeBusinessDataQuestion('Summarize ERP issue SLA failures by department'));
        $this->assertTrue($orchestrator->looksLikeBusinessDataQuestion('IT မှာ ဖြေရှင်းပြီးတဲ့ အမှားတွေထဲ ဘယ် module အများဆုံးလဲ'));
    }

    public function test_kpi_todo_and_erp_issue_executors_run_cleanly(): void
    {
        $admin = $this->makeSuperAdmin();

        // Ensure all three datasets and their analyses are enabled for this test run
        app(AISettingsService::class)->update([
            'enabled_datasets' => array_keys(app(DatasetRegistry::class)->all()),
            'enabled_analyses' => array_keys(app(AnalysisRegistry::class)->all()),
        ], $admin);

        $runner = app(AnalysisRunnerService::class);

        foreach ([
            'kpi_employee_summary',
            'kpi_task_status_summary',
            'sale_kpi_target_vs_actual',
            'sale_kpi_daily_trend',
            'sale_kpi_by_weekday',
            'sales_by_weekday',
            'todo_task_status_summary',
            'todo_task_workload_by_user',
            'erp_issue_status_summary',
            'erp_issue_sla_by_department',
            'erp_issue_by_category',
            'erp_issue_by_assignee',
            'erp_issue_recent_list',
        ] as $analysisId) {
            $result = $runner->run($admin, $analysisId);
            $this->assertSame($analysisId, $result->analysisId);
            $this->assertIsArray($result->summaryMetrics);
            $this->assertIsArray($result->rows);
        }
    }
}
