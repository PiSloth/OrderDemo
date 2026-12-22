<?php

namespace Tests\Feature\Excellent;

use App\AI\Contracts\AIProviderInterface;
use App\AI\DTOs\AIRequest;
use App\AI\DTOs\AIResponse;
use App\IssueTracking\Models\Issue;
use App\IssueTracking\Models\IssueCategory;
use App\IssueTracking\Models\IssueImportanceLevel;
use App\IssueTracking\Models\IssuePriority;
use App\IssueTracking\Models\IssueRootCause;
use App\IssueTracking\Models\IssueStatus;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\Position;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ErpIssueManagementReportTest extends TestCase
{
    use DatabaseTransactions;

    protected function seedFixtures(): array
    {
        $suffix = uniqid();

        $position = Position::create(['name' => 'Staff ' . $suffix]);
        $locYangon = Location::create(['name' => 'Yangon HQ ' . $suffix]);
        $locMandalay = Location::create(['name' => 'Mandalay Office ' . $suffix]);
        $brMain = Branch::create(['name' => 'Branch 1 ' . $suffix]);
        $brSub = Branch::create(['name' => 'Branch 2 ' . $suffix]);

        $deptIt = Department::create(['name' => 'IT Department ' . $suffix]);
        $deptSales = Department::create(['name' => 'Sales Department ' . $suffix]);

        $itUser = User::create([
            'name' => 'IT Lead ' . $suffix,
            'email' => "it.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'position_id' => $position->id,
            'department_id' => $deptIt->id,
            'location_id' => $locYangon->id,
            'branch_id' => $brMain->id,
            'suspended' => false,
        ]);

        $salesUser = User::create([
            'name' => 'Sales Staff ' . $suffix,
            'email' => "sales.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'position_id' => $position->id,
            'department_id' => $deptSales->id,
            'location_id' => $locMandalay->id,
            'branch_id' => $brSub->id,
            'suspended' => false,
        ]);

        $catOdoo = IssueCategory::create(['name' => 'Odoo Module ' . $suffix, 'is_erp' => true]);
        $catPos = IssueCategory::create(['name' => 'POS Module ' . $suffix, 'is_erp' => true]);

        $priority = IssuePriority::create(['name' => 'Normal ' . $suffix, 'level' => 2]);
        $importance = IssueImportanceLevel::create(['name' => 'Standard ' . $suffix, 'level' => 1]);
        $statusClosed = IssueStatus::firstOrCreate(['code' => 'CLOSED'], ['name' => 'Closed']);
        $statusOpen = IssueStatus::firstOrCreate(['code' => 'OPEN'], ['name' => 'Open']);

        $rcBug = IssueRootCause::create(['name' => 'Sync Bug ' . $suffix, 'category' => 'Code']);
        $rcNetwork = IssueRootCause::create(['name' => 'Network Drop ' . $suffix, 'category' => 'Infra']);

        return compact(
            'suffix',
            'locYangon',
            'locMandalay',
            'brMain',
            'brSub',
            'deptIt',
            'deptSales',
            'itUser',
            'salesUser',
            'catOdoo',
            'catPos',
            'priority',
            'importance',
            'statusClosed',
            'statusOpen',
            'rcBug',
            'rcNetwork'
        );
    }

    public function test_erp_issue_management_report_computes_sla_lead_time_finished_and_root_causes(): void
    {
        $f = $this->seedFixtures();
        // Isolated past month: May 2025
        $may5 = Carbon::create(2025, 5, 5, 9, 0, 0, 'Asia/Yangon');

        // 1. Internal, End-User (Sales/Mandalay/Branch 2), created May 5, closed ON TIME in 10h (1d 2h at 8h=1d)
        $i1 = Issue::create([
            'title' => 'Odoo voucher sync stuck',
            'description' => 'cannot sync invoice',
            'issue_category_id' => $f['catOdoo']->id,
            'issue_priority_id' => $f['priority']->id,
            'issue_importance_id' => $f['importance']->id,
            'issue_by' => $f['salesUser']->name,
            'created_by' => $f['salesUser']->id,
            'assigned_user_id' => $f['itUser']->id,
            'resolution_department_id' => $f['deptIt']->id,
            'is_third_party_resolver' => false,
            'issue_at' => $may5,
            'due_date' => $may5->copy()->addHours(12),
            'closed_date' => $may5->copy()->addHours(10),
            'is_sla_failed' => false,
            'issue_status_id' => $f['statusClosed']->id,
        ]);
        DB::table('issue_root_cause_logs')->insert([
            'issue_id' => $i1->id,
            'root_cause_id' => $f['rcBug']->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // 2. Internal, IT-logged, created May 6, closed LATE (overdue) in 16h (2d at 8h=1d)
        $may6 = Carbon::create(2025, 5, 6, 9, 0, 0, 'Asia/Yangon');
        $i2 = Issue::create([
            'title' => 'Odoo stock mismatch',
            'description' => 'stock qty wrong after transfer',
            'issue_category_id' => $f['catOdoo']->id,
            'issue_priority_id' => $f['priority']->id,
            'issue_importance_id' => $f['importance']->id,
            'issue_by' => $f['itUser']->name,
            'created_by' => $f['itUser']->id,
            'assigned_user_id' => $f['itUser']->id,
            'resolution_department_id' => $f['deptIt']->id,
            'is_third_party_resolver' => false,
            'issue_at' => $may6,
            'due_date' => $may6->copy()->addHours(8),
            'closed_date' => $may6->copy()->addHours(16),
            'is_sla_failed' => false,
            'issue_status_id' => $f['statusClosed']->id,
        ]);
        DB::table('issue_root_cause_logs')->insert([
            'issue_id' => $i2->id,
            'root_cause_id' => $f['rcNetwork']->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // 3. Internal, created in APRIL (past month), closed ON TIME in May -> finished_past_period = 1, lead time = 22h
        $apr28 = Carbon::create(2025, 4, 28, 9, 0, 0, 'Asia/Yangon');
        $may7 = Carbon::create(2025, 5, 7, 15, 0, 0, 'Asia/Yangon');
        $i3 = Issue::create([
            'title' => 'POS receipt delay',
            'description' => 'receipt took long time',
            'issue_category_id' => $f['catPos']->id,
            'issue_priority_id' => $f['priority']->id,
            'issue_importance_id' => $f['importance']->id,
            'issue_by' => $f['salesUser']->name,
            'created_by' => $f['salesUser']->id,
            'assigned_user_id' => $f['itUser']->id,
            'resolution_department_id' => $f['deptIt']->id,
            'is_third_party_resolver' => false,
            'issue_at' => $apr28,
            'started_at' => $may7->copy()->subHours(6), // lead time = 6h
            'due_date' => $may7->copy()->addHours(2),
            'closed_date' => $may7,
            'is_sla_failed' => false,
            'issue_status_id' => $f['statusClosed']->id,
        ]);
        DB::table('issue_root_cause_logs')->insert([
            'issue_id' => $i3->id,
            'root_cause_id' => $f['rcBug']->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // 4. Third-party resolver issue created & closed LATE in May -> MUST be excluded from internal SLA & lead time
        $may8 = Carbon::create(2025, 5, 8, 9, 0, 0, 'Asia/Yangon');
        Issue::create([
            'title' => 'Vendor payment gateway outage',
            'description' => 'external vendor down',
            'issue_category_id' => $f['catPos']->id,
            'issue_priority_id' => $f['priority']->id,
            'issue_importance_id' => $f['importance']->id,
            'issue_by' => $f['salesUser']->name,
            'created_by' => $f['salesUser']->id,
            'assigned_user_id' => $f['itUser']->id,
            'resolution_department_id' => $f['deptIt']->id,
            'is_third_party_resolver' => true,
            'issue_at' => $may8,
            'due_date' => $may8->copy()->addHours(4),
            'closed_date' => $may8->copy()->addHours(40),
            'is_sla_failed' => true,
            'issue_status_id' => $f['statusClosed']->id,
        ]);

        // Internal closed in May: i1 (10h, PASSED), i2 (16h, FAILED), i3 (6h, PASSED)
        // Internal Pass Rate = 2 / 3 = 66.7%
        // Internal Avg Lead Time = (10 + 16 + 6) / 3 = 10.7h -> 1d 2.7h (at 8h = 1 day)
        // New Created in May = 3 (i1, i2, i4) -> 2 internal, 1 third-party; 2 end-user (i1, i4), 1 IT (i2) -> 66.7%
        // Finished in May = 4 -> 3 this period (i1, i2, i4), 1 past period (i3)
        $response = $this->actingAs($f['itUser'])
            ->get('/excellent/dashboard/information-technology?module=erp_issues&start_date=2025-05-01&end_date=2025-05-31');

        $response->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Excellent/Dashboard/InformationTechnology')
            ->where('filters.module', 'erp_issues')
            ->where('erpReport.summary.new_created', 3)
            ->where('erpReport.summary.internal_created', 2)
            ->where('erpReport.summary.third_party_created', 1)
            ->where('erpReport.summary.finished_this_period', 3)
            ->where('erpReport.summary.finished_past_period', 1)
            ->where('erpReport.summary.total_finished', 4)
            ->where('erpReport.summary.internal_passed_count', 2)
            ->where('erpReport.summary.internal_failed_count', 1)
            ->where('erpReport.summary.internal_pass_rate_pct', 66.7)
            ->where('erpReport.summary.internal_avg_lead_formatted', '1d 2.7h')
            ->where('erpReport.summary.end_user_issues', 2)
            ->where('erpReport.summary.it_logged_issues', 1)
            ->where('erpReport.summary.end_user_adoption_rate', 66.7)
            ->where('erpReport.module_breakdown.0.name', $f['catOdoo']->name)
            ->where('erpReport.module_breakdown.0.new_created', 2)
            ->where('erpReport.module_breakdown.0.finished_this_period', 2)
            ->where('erpReport.module_breakdown.0.finished_past_period', 0)
            ->where('erpReport.module_breakdown.1.name', $f['catPos']->name)
            ->where('erpReport.module_breakdown.1.new_created', 1)
            ->where('erpReport.module_breakdown.1.finished_this_period', 1)
            ->where('erpReport.module_breakdown.1.finished_past_period', 1)
            ->where('erpReport.department_branch_matrix.grand_total', 3)
            ->where('erpReport.department_branch_matrix.rows.0.department_name', $f['deptSales']->name)
            ->where('erpReport.third_party_performance.new_created', 1)
            ->where('erpReport.third_party_performance.finished_this_period', 1)
            ->where('erpReport.third_party_performance.finished_past_period', 0)
            ->where('erpReport.third_party_performance.total_finished', 1)
            ->where('erpReport.third_party_performance.total_passed', 0)
            ->where('erpReport.third_party_performance.total_failed', 1)
            ->where('erpReport.third_party_performance.overall_pass_rate_pct', 0)
            ->where('erpReport.third_party_performance.lead_time_summary.avg_formatted', '5d')
            ->where('erpReport.third_party_performance.issues.0.sla_status', 'OVERDUE')
        );
    }

    public function test_erp_ai_report_enriches_ai_categories_with_exact_db_counts_and_root_causes(): void
    {
        $f = $this->seedFixtures();
        $jun5 = Carbon::create(2025, 6, 5, 10, 0, 0, 'Asia/Yangon');
        $may20 = Carbon::create(2025, 5, 20, 10, 0, 0, 'Asia/Yangon');

        $i1 = Issue::create([
            'title' => 'voucher save fail',
            'description' => '<p>ဘောင်ချာ သိမ်းမရဘူး timeout</p>',
            'issue_category_id' => $f['catOdoo']->id,
            'issue_priority_id' => $f['priority']->id,
            'issue_importance_id' => $f['importance']->id,
            'issue_by' => $f['salesUser']->name,
            'created_by' => $f['salesUser']->id,
            'assigned_user_id' => $f['itUser']->id,
            'resolution_department_id' => $f['deptIt']->id,
            'issue_at' => $jun5,
            'closed_date' => $jun5->copy()->addHours(4),
            'issue_status_id' => $f['statusClosed']->id,
        ]);
        DB::table('issue_root_cause_logs')->insert([
            'issue_id' => $i1->id,
            'root_cause_id' => $f['rcBug']->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Past month issue closed in June
        $i2 = Issue::create([
            'title' => 'voucher print blank',
            'description' => 'old voucher still prints blank page',
            'issue_category_id' => $f['catPos']->id,
            'issue_priority_id' => $f['priority']->id,
            'issue_importance_id' => $f['importance']->id,
            'issue_by' => $f['salesUser']->name,
            'created_by' => $f['salesUser']->id,
            'assigned_user_id' => $f['itUser']->id,
            'resolution_department_id' => $f['deptIt']->id,
            'issue_at' => $may20,
            'closed_date' => $jun5->copy()->addHours(5),
            'issue_status_id' => $f['statusClosed']->id,
        ]);
        DB::table('issue_root_cause_logs')->insert([
            'issue_id' => $i2->id,
            'root_cause_id' => $f['rcNetwork']->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $capturedPrompt = null;
        $mockProvider = new class($capturedPrompt, $i1->id, $i2->id) implements AIProviderInterface {
            public function __construct(public &$capturedPrompt, public int $i1Id, public int $i2Id) {}

            public function name(): string { return 'mock'; }

            public function generate(AIRequest $request): AIResponse
            {
                $this->capturedPrompt = $request->messages[0]['content'] ?? '';
                $payload = [
                    'report_title' => 'ERP Issues Management Decision Request Report — June 2025',
                    'key_findings' => ['Voucher workflow failures caused both analyzed issues.'],
                    'ai_categories' => [
                        [
                            'category_name' => 'Voucher Save & Print Failures',
                            'ticket_ids' => [$this->i1Id, $this->i2Id],
                            'frequent_errors' => ['Saving voucher times out', 'Printing returns blank page'],
                            'how_to_fix' => ['We suggest optimizing voucher commit queries.'],
                            'user_evidence' => [['ticket_id' => $this->i1Id, 'excerpt' => 'ဘောင်ချာ သိမ်းမရဘူး timeout']],
                        ],
                    ],
                    'decision_requests' => [
                        [
                            'decision_title' => 'Approve Voucher Engine Hotfix Sprint',
                            'reason' => 'Both closed issues trace back to voucher processing.',
                            'suggested_fix_steps' => ['Profile timeout query and patch print template.'],
                            'recommended_owner' => 'ERP Engineering Team',
                            'expected_outcome' => 'Eliminate voucher timeout tickets.',
                        ],
                    ],
                ];

                return new AIResponse(
                    content: json_encode($payload, JSON_UNESCAPED_UNICODE),
                    model: 'mock-model',
                    provider: 'mock',
                );
            }

            public function stream(AIRequest $request, callable $onDelta): AIResponse
            {
                return $this->generate($request);
            }
        };

        $this->app->instance(AIProviderInterface::class, $mockProvider);

        $this->actingAs($f['itUser'])
            ->postJson('/excellent/dashboard/information-technology/erp-ai-report', [
                'start_date' => '2025-06-01',
                'end_date' => '2025-06-30',
            ])
            ->assertOk()
            ->assertJsonPath('empty', false)
            ->assertJsonPath('meta.language', 'my')
            ->assertJsonPath('ai_categories.0.category_name', 'Voucher Save & Print Failures')
            ->assertJsonPath('ai_categories.0.new_created', 1)
            ->assertJsonPath('ai_categories.0.finished_this_period', 1)
            ->assertJsonPath('ai_categories.0.finished_past_period', 1)
            ->assertJsonPath('ai_categories.0.total_finished', 2)
            ->assertJsonPath('decision_requests.0.decision_title', 'Approve Voucher Engine Hotfix Sprint');

        $this->assertNotNull($capturedPrompt);
        $this->assertStringContainsString('ဘောင်ချာ သိမ်းမရဘူး timeout', $capturedPrompt);
        $this->assertStringNotContainsString('<p>', $capturedPrompt);
        $this->assertStringNotContainsString('"priority"', $capturedPrompt);
        $this->assertStringNotContainsString('"category"', $capturedPrompt);
    }

    public function test_erp_ai_report_short_circuits_when_no_issues_match(): void
    {
        $f = $this->seedFixtures();
        $calls = 0;

        $mockProvider = new class($calls) implements AIProviderInterface {
            public function __construct(public &$calls) {}
            public function name(): string { return 'mock'; }
            public function generate(AIRequest $request): AIResponse
            {
                $this->calls++;
                return new AIResponse(content: '{}', model: 'mock', provider: 'mock');
            }
            public function stream(AIRequest $request, callable $onDelta): AIResponse
            {
                return $this->generate($request);
            }
        };

        $this->app->instance(AIProviderInterface::class, $mockProvider);

        $this->actingAs($f['itUser'])
            ->postJson('/excellent/dashboard/information-technology/erp-ai-report', [
                'start_date' => '2020-01-01',
                'end_date' => '2020-01-31',
            ])
            ->assertOk()
            ->assertJsonPath('empty', true)
            ->assertJsonPath('meta.analyzed_issue_count', 0);

        $this->assertSame(0, $calls);
    }
}
