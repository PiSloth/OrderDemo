<?php

namespace Tests\Feature\AI;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\Analysis\Services\AnalysisRunnerService;
use App\AI\Services\AISettingsService;
use App\Models\AI\AIAnalysisLog;
use App\Models\AI\AIConversation;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Kpi\EmployeeKpiPeriodScore;
use App\Models\Kpi\KpiGroup;
use App\Models\Position;
use App\Models\Sale;
use App\Models\SourceSystem;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AIDatabaseAnalysisRegistryTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-registry-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);

        app(AISettingsService::class)->flushCache();
    }

    private function createUserWithRole(string $positionName, Branch $branch, bool $superAdmin = false): User
    {
        $position = Position::firstOrCreate(['name' => $positionName]);
        $department = Department::firstOrCreate(['name' => 'Sales']);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'department_id' => $department->id,
            'suspended' => false,
        ]);

        if ($superAdmin) {
            $role = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
            $user->assignRole($role);
        }

        return $user;
    }

    private function createSaleRecord(Branch $branch, float $total, string $saleAt, string $suffix): Sale
    {
        $source = SourceSystem::firstOrCreate(
            ['code' => 'TEST_POS'],
            ['name' => 'Test POS']
        );

        return Sale::create([
            'source_system_id' => $source->id,
            'source_sale_id' => 'SRC-' . uniqid($suffix . '_'),
            'sale_number' => 'INV-' . uniqid($suffix . '_'),
            'sale_at' => $saleAt,
            'branch_id' => $branch->id,
            'branch_name_raw' => $branch->name,
            'invoice_total' => $total,
            'invoice_total_weight_g' => 5.25,
        ]);
    }

    public function test_branch_isolation_and_calculation_accuracy_for_sales_by_branch(): void
    {
        $branchA = Branch::firstOrCreate(['name' => 'AI Test Branch A']);
        $branchB = Branch::firstOrCreate(['name' => 'AI Test Branch B']);

        $supervisorA = $this->createUserWithRole('Branch Supervisor', $branchA);
        $admin = $this->createUserWithRole('Super Admin', $branchA, true);

        $today = now()->toDateString();
        $this->createSaleRecord($branchA, 150000, $today . ' 10:00:00', 'A1');
        $this->createSaleRecord($branchA, 250000, $today . ' 11:00:00', 'A2');
        $this->createSaleRecord($branchB, 900000, $today . ' 12:00:00', 'B1');

        $runner = app(AnalysisRunnerService::class);

        // Even if Branch B's ID is passed, Branch A supervisor MUST only see Branch A
        $branchResult = $runner->run($supervisorA, 'sales_by_branch', [
            'date_from' => $today,
            'date_to' => $today,
            'branch_id' => $branchB->id,
        ]);

        $this->assertSame('branch', $branchResult->scopeApplied['level']);
        $this->assertSame($branchA->id, $branchResult->scopeApplied['branch_id']);
        $this->assertSame(400000.0, $branchResult->summaryMetrics['total_revenue']);
        $this->assertSame(2, $branchResult->summaryMetrics['total_invoices']);
        $this->assertCount(1, $branchResult->rows);
        $this->assertSame('AI Test Branch A', $branchResult->rows[0]['branch_name']);

        // Super Admin sees all branches (including both A and B)
        $globalResult = $runner->run($admin, 'sales_by_branch', [
            'date_from' => $today,
            'date_to' => $today,
        ]);

        $this->assertSame('global', $globalResult->scopeApplied['level']);
        $this->assertGreaterThanOrEqual(1300000.0, $globalResult->summaryMetrics['total_revenue']);

        $this->assertDatabaseHas('ai_analysis_logs', [
            'user_id' => $supervisorA->id,
            'dataset_id' => 'sales_analysis',
            'analysis_id' => 'sales_by_branch',
            'status' => AIAnalysisLog::STATUS_SUCCEEDED,
        ]);
    }

    public function test_kpi_analysis_is_scoped_to_self_for_regular_employee(): void
    {
        $branch = Branch::firstOrCreate(['name' => 'KPI Test Branch']);
        $empA = $this->createUserWithRole('Staff', $branch);
        $empB = $this->createUserWithRole('Staff', $branch);
        $group = KpiGroup::firstOrCreate(['name' => 'AI Test KPI Group']);

        $start = now()->startOfMonth()->toDateString();
        $end = now()->endOfMonth()->toDateString();

        EmployeeKpiPeriodScore::create([
            'user_id' => $empA->id,
            'kpi_group_id' => $group->id,
            'period_type' => 'monthly',
            'period_start' => $start,
            'period_end' => $end,
            'must_do_count' => 10,
            'passed_count' => 9,
            'completion_rate' => 90.00,
            'on_time_rate' => 90.00,
            'score_rate' => 90.00,
        ]);

        EmployeeKpiPeriodScore::create([
            'user_id' => $empB->id,
            'kpi_group_id' => $group->id,
            'period_type' => 'monthly',
            'period_start' => $start,
            'period_end' => $end,
            'must_do_count' => 10,
            'passed_count' => 5,
            'completion_rate' => 50.00,
            'on_time_rate' => 50.00,
            'score_rate' => 50.00,
        ]);

        $result = app(AnalysisRunnerService::class)->run($empA, 'kpi_employee_summary', [
            'date_from' => $start,
            'date_to' => $end,
        ]);

        $this->assertSame('self', $result->scopeApplied['level']);
        $this->assertCount(1, $result->rows);
        $this->assertSame($empA->name, $result->rows[0]['employee_name']);
        $this->assertSame(90.0, $result->rows[0]['score_rate']);
    }

    public function test_permission_enforcement_disabled_dataset_and_invalid_parameters(): void
    {
        $branch = Branch::firstOrCreate(['name' => 'Perm Test Branch']);
        $staff = $this->createUserWithRole('Staff', $branch);
        $admin = $this->createUserWithRole('Super Admin', $branch, true);

        $runner = app(AnalysisRunnerService::class);

        // 1. Unauthorized user cannot run purchase_by_supplier
        try {
            $runner->run($staff, 'purchase_by_supplier');
            $this->fail('Expected unauthorized AnalysisException.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_UNAUTHORIZED, $e->errorCode);
        }

        // 2. Invalid analysis ID rejected & logged
        try {
            $runner->run($admin, 'non_existent_sql_dump');
            $this->fail('Expected not found AnalysisException.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_NOT_FOUND, $e->errorCode);
        }

        // 3. Invalid date range (date_from > date_to) rejected
        try {
            $runner->run($admin, 'sales_by_branch', [
                'date_from' => '2026-12-20',
                'date_to' => '2026-12-01',
            ]);
            $this->fail('Expected invalid parameter AnalysisException.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }

        // 4. Limit exceeding maxResultSize rejected
        try {
            $runner->run($admin, 'sales_by_branch', ['limit' => 500]);
            $this->fail('Expected invalid limit AnalysisException.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }

        // 5. Disabling dataset in admin settings blocks execution even for admins
        app(AISettingsService::class)->update([
            'enabled_datasets' => ['kpi_analysis'],
        ], $admin);

        try {
            $runner->run($admin, 'sales_by_branch');
            $this->fail('Expected disabled AnalysisException.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_DISABLED, $e->errorCode);
        }
    }

    public function test_empty_results_are_handled_cleanly(): void
    {
        $branch = Branch::firstOrCreate(['name' => 'Empty Sales Branch']);
        $admin = $this->createUserWithRole('Super Admin', $branch, true);

        $result = app(AnalysisRunnerService::class)->run($admin, 'sales_by_branch', [
            'date_from' => '2019-01-01',
            'date_to' => '2019-01-05',
            'branch_id' => $branch->id,
        ]);

        $this->assertSame([], $result->rows);
        $this->assertSame(0.0, $result->summaryMetrics['total_revenue']);
        $this->assertSame(0, $result->summaryMetrics['total_invoices']);
    }

    public function test_orchestrator_selects_analysis_runs_laravel_query_and_attaches_report_to_message(): void
    {
        $branch = Branch::firstOrCreate(['name' => 'Orchestrator Branch']);
        $admin = $this->createUserWithRole('Super Admin', $branch, true);
        Sanctum::actingAs($admin);

        $today = now()->toDateString();
        $this->createSaleRecord($branch, 320000, $today . ' 09:30:00', 'ORCH1');

        $conversation = AIConversation::create([
            'user_id' => $admin->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::sequence()
                // 1st call: AI intent router selects sales_by_branch
                ->push([
                    'id' => 'resp_router_1',
                    'model' => 'gpt-4.1-nano',
                    'status' => 'completed',
                    'output_text' => json_encode([
                        'analysis_id' => 'sales_by_branch',
                        'parameters' => [
                            'date_from' => $today,
                            'date_to' => $today,
                        ],
                    ]),
                    'usage' => ['input_tokens' => 90, 'output_tokens' => 25],
                ], 200)
                // 2nd call: AI narrative explanation grounded on verified Laravel numbers
                ->push([
                    'id' => 'resp_report_1',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output_text' => 'Executive Summary: Orchestrator Branch recorded 320,000 in sales today.',
                    'usage' => ['input_tokens' => 180, 'output_tokens' => 40],
                ], 200),
        ]);

        $res = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Show me sales by branch for today',
        ]);

        $res->assertCreated()
            ->assertJsonPath('data.assistant_message.metadata.analysis_report.source_dataset', 'sales_analysis')
            ->assertJsonPath('data.assistant_message.metadata.analysis_report.source_analysis', 'sales_by_branch');
    }
}
