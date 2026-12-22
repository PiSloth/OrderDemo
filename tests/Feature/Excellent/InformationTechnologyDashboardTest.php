<?php

namespace Tests\Feature\Excellent;

use App\AI\Contracts\AIProviderInterface;
use App\AI\DTOs\AIRequest;
use App\AI\DTOs\AIResponse;
use App\AI\Exceptions\AIProviderException;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\Position;
use App\Models\TodoCategory;
use App\Models\TodoDueTime;
use App\Models\TodoList;
use App\Models\TodoPriority;
use App\Models\TodoStatus;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class InformationTechnologyDashboardTest extends TestCase
{
    use DatabaseTransactions;

    protected function seedFixtures(): array
    {
        $suffix = uniqid();

        $locYangon = Location::create(['name' => 'Yangon HQ ' . $suffix]);
        $locMandalay = Location::create(['name' => 'Mandalay Office ' . $suffix]);

        $brMain = Branch::create(['name' => 'Branch 1 Main ' . $suffix]);
        $brSub = Branch::create(['name' => 'Branch 2 Sub ' . $suffix]);

        $deptIt = Department::create(['name' => 'IT Department ' . $suffix]);
        $deptSales = Department::create(['name' => 'Sales Department ' . $suffix]);
        $deptFinance = Department::create(['name' => 'Finance Department ' . $suffix]);

        $statusOpen = TodoStatus::create(['status' => 'In Progress ' . $suffix, 'color_code' => '#F59E0B']);
        $statusClosed = TodoStatus::create(['status' => 'Completed ' . $suffix, 'color_code' => '#10B981']);
        $nextRank = ((int) TodoPriority::max('rank')) + 1;
        $priorityHigh = TodoPriority::create(['level' => 'High ' . $suffix, 'rank' => $nextRank, 'color_code' => '#EF4444']);

        $catNetwork = TodoCategory::create(['name' => 'Network Issue ' . $suffix, 'department_id' => $deptIt->id]);
        $catErp = TodoCategory::create(['name' => 'ERP Support ' . $suffix, 'department_id' => $deptIt->id]);
        $catFinance = TodoCategory::create(['name' => 'Petty Cash ' . $suffix, 'department_id' => $deptFinance->id]);

        $dtNetwork = TodoDueTime::create([
            'todo_category_id' => $catNetwork->id,
            'todo_priority_id' => $priorityHigh->id,
            'duration' => 4,
        ]);
        $dtErp = TodoDueTime::create([
            'todo_category_id' => $catErp->id,
            'todo_priority_id' => $priorityHigh->id,
            'duration' => 8,
        ]);
        $dtFinance = TodoDueTime::create([
            'todo_category_id' => $catFinance->id,
            'todo_priority_id' => $priorityHigh->id,
            'duration' => 4,
        ]);

        $position = Position::create(['name' => 'Staff ' . $suffix]);

        $itAlice = User::create([
            'name' => 'Alice IT ' . $suffix,
            'email' => "alice.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'position_id' => $position->id,
            'department_id' => $deptIt->id,
            'location_id' => $locYangon->id,
            'branch_id' => $brMain->id,
            'suspended' => false,
        ]);
        $itBob = User::create([
            'name' => 'Bob IT ' . $suffix,
            'email' => "bob.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'position_id' => $position->id,
            'department_id' => $deptIt->id,
            'location_id' => $locYangon->id,
            'branch_id' => $brMain->id,
            'suspended' => false,
        ]);
        $salesUser = User::create([
            'name' => 'Carol Sales ' . $suffix,
            'email' => "carol.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'position_id' => $position->id,
            'department_id' => $deptSales->id,
            'location_id' => $locYangon->id,
            'branch_id' => $brMain->id,
            'suspended' => false,
        ]);
        $financeUser = User::create([
            'name' => 'Dave Finance ' . $suffix,
            'email' => "dave.{$suffix}@test.local",
            'password' => bcrypt('secret'),
            'position_id' => $position->id,
            'department_id' => $deptFinance->id,
            'location_id' => $locMandalay->id,
            'branch_id' => $brSub->id,
            'suspended' => false,
        ]);

        return compact(
            'suffix',
            'locYangon',
            'locMandalay',
            'brMain',
            'brSub',
            'deptIt',
            'deptSales',
            'deptFinance',
            'statusOpen',
            'statusClosed',
            'catNetwork',
            'catErp',
            'catFinance',
            'dtNetwork',
            'dtErp',
            'dtFinance',
            'itAlice',
            'itBob',
            'salesUser',
            'financeUser'
        );
    }

    public function test_guest_is_redirected_to_login(): void
    {
        $this->get('/excellent/dashboard')->assertRedirect('/login');
        $this->get('/excellent/dashboard/information-technology')->assertRedirect('/login');
    }

    public function test_index_redirects_to_information_technology_page(): void
    {
        $f = $this->seedFixtures();

        $this->actingAs($f['itAlice'])
            ->get('/excellent/dashboard')
            ->assertRedirect(route('excellent.dashboard.information-technology'));
    }

    public function test_information_technology_report_computes_all_five_sections_accurately(): void
    {
        $f = $this->seedFixtures();
        // Isolated past range so existing seeded rows (e.g. 2026-12) do not interfere
        $base = Carbon::create(2025, 2, 10, 9, 0, 0, 'Asia/Yangon');

        // 1. End-user (Sales, Yangon, Branch 1 Main) -> Network Issue -> assigned Alice -> closed 3h EARLY
        $t1 = TodoList::create([
            'task' => 'Fix WiFi router',
            'todo_due_time_id' => $f['dtNetwork']->id,
            'todo_status_id' => $f['statusClosed']->id,
            'assigned_user_id' => $f['itAlice']->id,
            'created_by_user_id' => $f['salesUser']->id,
            'requested_by_department_id' => $f['deptSales']->id,
            'requested_by_branch_id' => $f['brMain']->id,
            'due_date' => $base->copy()->addHours(5),
            'closed_at' => $base->copy()->addHours(2),
            'closed_by_user_id' => $f['itAlice']->id,
        ]);
        DB::table('todo_lists')->where('id', $t1->id)->update(['created_at' => $base->toDateTimeString()]);

        // 2. End-user (Sales, Yangon, Branch 1 Main) -> Network Issue -> assigned Alice -> closed 2h LATE
        $t2 = TodoList::create([
            'task' => 'Switch port down',
            'todo_due_time_id' => $f['dtNetwork']->id,
            'todo_status_id' => $f['statusClosed']->id,
            'assigned_user_id' => $f['itAlice']->id,
            'created_by_user_id' => $f['salesUser']->id,
            'requested_by_department_id' => $f['deptSales']->id,
            'requested_by_branch_id' => $f['brMain']->id,
            'due_date' => $base->copy()->addHours(4),
            'closed_at' => $base->copy()->addHours(6),
            'closed_by_user_id' => $f['itAlice']->id,
        ]);
        DB::table('todo_lists')->where('id', $t2->id)->update(['created_at' => $base->copy()->addDay()->toDateTimeString()]);

        // 3. IT self-logged (Finance, Yangon creator, Branch 2 Sub) -> ERP Support -> assigned Alice -> OPEN
        $t3 = TodoList::create([
            'task' => 'ERP sync error',
            'todo_due_time_id' => $f['dtErp']->id,
            'todo_status_id' => $f['statusOpen']->id,
            'assigned_user_id' => $f['itAlice']->id,
            'created_by_user_id' => $f['itAlice']->id,
            'requested_by_department_id' => $f['deptFinance']->id,
            'requested_by_branch_id' => $f['brSub']->id,
            'due_date' => $base->copy()->addHours(8),
        ]);
        DB::table('todo_lists')->where('id', $t3->id)->update(['created_at' => $base->copy()->addDays(2)->toDateTimeString()]);

        // 4. Non-IT Finance task (should be excluded in IT scope, included in scope=all)
        $t4 = TodoList::create([
            'task' => 'Count petty cash',
            'todo_due_time_id' => $f['dtFinance']->id,
            'todo_status_id' => $f['statusOpen']->id,
            'assigned_user_id' => $f['financeUser']->id,
            'created_by_user_id' => $f['financeUser']->id,
            'requested_by_department_id' => $f['deptFinance']->id,
            'requested_by_branch_id' => $f['brSub']->id,
            'due_date' => $base->copy()->addHours(4),
        ]);
        DB::table('todo_lists')->where('id', $t4->id)->update(['created_at' => $base->copy()->addDays(2)->toDateTimeString()]);

        // 5. Out-of-range January task (excluded)
        $t5 = TodoList::create([
            'task' => 'Old January IT ticket',
            'todo_due_time_id' => $f['dtNetwork']->id,
            'todo_status_id' => $f['statusOpen']->id,
            'assigned_user_id' => $f['itBob']->id,
            'created_by_user_id' => $f['salesUser']->id,
            'requested_by_department_id' => $f['deptSales']->id,
            'requested_by_branch_id' => $f['brMain']->id,
            'due_date' => Carbon::create(2025, 1, 15, 10, 0, 0, 'Asia/Yangon'),
        ]);
        DB::table('todo_lists')->where('id', $t5->id)->update(['created_at' => '2025-01-15 09:00:00']);

        // Default IT scope with target=3 (Alice hits 3/3 = achieved; Bob has 0/3 = needs_push)
        $response = $this->actingAs($f['itAlice'])
            ->get('/excellent/dashboard/information-technology?start_date=2025-02-01&end_date=2025-02-28&scope=it&target=3');

        $response->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Excellent/Dashboard/InformationTechnology')
            ->where('report.meta.scope_counts.it', 3)
            ->where('report.meta.scope_counts.all', 4)
            ->where('report.summary.total_tickets', 3)
            ->where('report.summary.end_user_tickets', 2)
            ->where('report.summary.it_logged_tickets', 1)
            ->where('report.summary.end_user_adoption_rate', 66.7)
            ->where('report.summary.early_closed_count', 1)
            ->where('report.summary.closed_with_due_count', 2)
            ->where('report.summary.early_closure_rate', 50)
            ->where('report.issue_categories.0.name', $f['catNetwork']->name)
            ->where('report.issue_categories.0.count', 2)
            ->where('report.early_closures.leaderboard.0.name', $f['itAlice']->name)
            ->where('report.early_closures.leaderboard.0.early_count', 1)
            ->where('report.early_closures.leaderboard.0.avg_hours_early', 3)
            ->where('report.department_branch_matrix.grand_total', 3)
            ->where('report.department_branch_matrix.rows.0.department_name', $f['deptSales']->name)
            ->where('report.department_branch_matrix.rows.0.top_category', $f['catNetwork']->name)
            ->where('report.colleague_workload.rows', function ($rows) use ($f) {
                $collection = collect($rows);
                $alice = $collection->firstWhere('id', $f['itAlice']->id);
                $bob = $collection->firstWhere('id', $f['itBob']->id);

                return $alice !== null
                    && $alice['assigned_count'] === 3
                    && $alice['status'] === 'achieved'
                    && $bob !== null
                    && $bob['assigned_count'] === 0
                    && $bob['status'] === 'needs_push';
            })
        );

        // Switch to scope=all + Mandalay location filter -> shows t4 (Dave Finance, Mandalay, Branch 2 Sub)
        $this->actingAs($f['itAlice'])
            ->get('/excellent/dashboard/information-technology?start_date=2025-02-01&end_date=2025-02-28&scope=all&location_id=' . $f['locMandalay']->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('report.summary.total_tickets', 4)
                ->where('report.department_branch_matrix.grand_total', 1)
                ->where('report.department_branch_matrix.rows.0.location_name', $f['locMandalay']->name)
                ->where('report.department_branch_matrix.rows.0.department_name', $f['deptFinance']->name)
                ->where('report.department_branch_matrix.rows.0.top_category', $f['catFinance']->name)
            );
    }

    public function test_ai_report_classifies_informal_ticket_descriptions_and_returns_management_report(): void
    {
        $f = $this->seedFixtures();
        $base = Carbon::create(2025, 3, 5, 10, 0, 0, 'Asia/Yangon');

        $t1 = TodoList::create([
            'task' => 'wifi broken again',
            'description' => '<p>counter 2 wifi မရဘူး pls fix asap customer waiting</p>',
            'todo_due_time_id' => $f['dtNetwork']->id,
            'todo_status_id' => $f['statusOpen']->id,
            'assigned_user_id' => $f['itAlice']->id,
            'created_by_user_id' => $f['salesUser']->id,
            'requested_by_department_id' => $f['deptSales']->id,
            'requested_by_branch_id' => $f['brMain']->id,
            'due_date' => $base->copy()->addHours(4),
        ]);
        DB::table('todo_lists')->where('id', $t1->id)->update(['created_at' => $base->toDateTimeString()]);

        $t2 = TodoList::create([
            'task' => 'internet slow',
            'description' => 'cannot open ERP page wifi keeps dropping',
            'todo_due_time_id' => $f['dtErp']->id,
            'todo_status_id' => $f['statusOpen']->id,
            'assigned_user_id' => $f['itBob']->id,
            'created_by_user_id' => $f['salesUser']->id,
            'requested_by_department_id' => $f['deptSales']->id,
            'requested_by_branch_id' => $f['brMain']->id,
            'due_date' => $base->copy()->addHours(6),
        ]);
        DB::table('todo_lists')->where('id', $t2->id)->update(['created_at' => $base->copy()->addHour()->toDateTimeString()]);

        $capturedPrompt = null;
        $mockProvider = new class($capturedPrompt, $t1->id, $t2->id) implements AIProviderInterface {
            public function __construct(
                public &$capturedPrompt,
                public int $t1Id,
                public int $t2Id,
            ) {}

            public function name(): string
            {
                return 'mock';
            }

            public function generate(AIRequest $request): AIResponse
            {
                $this->capturedPrompt = $request->messages[0]['content'] ?? '';
                $payload = [
                    'report_title' => 'IT Management Decision Request Report — March 2025',
                    'key_findings' => [
                        'WiFi dropouts account for 2 of 2 analyzed tickets (100%) based on user descriptions.',
                        'Sales Department at Branch 1 Main is the primary affected hotspot.',
                    ],
                    'ai_categories' => [
                        [
                            'category_name' => 'Branch WiFi & ERP Access Drops',
                            'ticket_count' => 2,
                            'share_pct' => 100.0,
                            'frequent_errors' => [
                                'Counter 2 WiFi disconnecting repeatedly during customer checkout',
                                'ERP web page failing to load due to unstable internet',
                            ],
                            'how_to_fix' => [
                                'We suggest replacing or relocating the Branch 1 Main access point near counter 2.',
                                'Consider adding a backup failover router for sales counters.',
                            ],
                            'user_evidence' => [
                                ['ticket_id' => $this->t1Id, 'excerpt' => 'counter 2 wifi မရဘူး pls fix asap'],
                                ['ticket_id' => $this->t2Id, 'excerpt' => 'wifi keeps dropping'],
                            ],
                            'affected_departments' => ['Sales Department'],
                        ],
                    ],
                    'decision_requests' => [
                        [
                            'decision_title' => 'Approve Access Point Upgrade for Branch 1 Main',
                            'reason' => '2 of 2 user-described tickets stem from counter WiFi instability.',
                            'suggested_fix_steps' => [
                                'Survey signal coverage around counter 2.',
                                'Install enterprise-grade dual-band AP and monitor for 2 weeks.',
                            ],
                            'recommended_owner' => 'IT Infrastructure Team',
                            'expected_outcome' => 'Reduce branch WiFi downtime tickets by ~80%.',
                        ],
                    ],
                ];

                return new AIResponse(
                    content: json_encode($payload, JSON_UNESCAPED_UNICODE),
                    model: 'mock-model',
                    provider: 'mock',
                    inputTokens: 120,
                    outputTokens: 200,
                );
            }

            public function stream(AIRequest $request, callable $onDelta): AIResponse
            {
                return $this->generate($request);
            }
        };

        $this->app->instance(AIProviderInterface::class, $mockProvider);

        $response = $this->actingAs($f['itAlice'])
            ->postJson('/excellent/dashboard/information-technology/ai-report', [
                'start_date' => '2025-03-01',
                'end_date' => '2025-03-31',
                'scope' => 'it',
            ]);

        $response->assertOk()
            ->assertJsonPath('empty', false)
            ->assertJsonPath('meta.language', 'my')
            ->assertJsonPath('meta.analyzed_ticket_count', 2)
            ->assertJsonPath('meta.model', 'mock-model')
            ->assertJsonPath('report_title', 'IT Management Decision Request Report — March 2025')
            ->assertJsonPath('key_findings.0', 'WiFi dropouts account for 2 of 2 analyzed tickets (100%) based on user descriptions.')
            ->assertJsonPath('ai_categories.0.category_name', 'Branch WiFi & ERP Access Drops')
            ->assertJsonPath('ai_categories.0.ticket_count', 2)
            ->assertJsonPath('ai_categories.0.frequent_errors.0', 'Counter 2 WiFi disconnecting repeatedly during customer checkout')
            ->assertJsonPath('ai_categories.0.how_to_fix.0', 'We suggest replacing or relocating the Branch 1 Main access point near counter 2.')
            ->assertJsonPath('decision_requests.0.decision_title', 'Approve Access Point Upgrade for Branch 1 Main');

        // Confirm HTML was stripped, Myanmar text preserved unescaped, and category/priority omitted
        $this->assertNotNull($capturedPrompt);
        $this->assertStringContainsString('counter 2 wifi မရဘူး pls fix asap customer waiting', $capturedPrompt);
        $this->assertStringNotContainsString('<p>', $capturedPrompt);
        $this->assertStringContainsString('cannot open ERP page wifi keeps dropping', $capturedPrompt);
        $this->assertStringNotContainsString('"priority"', $capturedPrompt);
        $this->assertStringNotContainsString('"category"', $capturedPrompt);
        $this->assertStringNotContainsString('"status"', $capturedPrompt);
    }

    public function test_ai_report_returns_empty_state_when_no_tickets_match(): void
    {
        $f = $this->seedFixtures();
        $calls = 0;

        $mockProvider = new class($calls) implements AIProviderInterface {
            public function __construct(public &$calls) {}

            public function name(): string
            {
                return 'mock';
            }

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

        $this->actingAs($f['itAlice'])
            ->postJson('/excellent/dashboard/information-technology/ai-report', [
                'start_date' => '2020-01-01',
                'end_date' => '2020-01-31',
                'scope' => 'it',
            ])
            ->assertOk()
            ->assertJsonPath('empty', true)
            ->assertJsonPath('meta.analyzed_ticket_count', 0);

        $this->assertSame(0, $calls);
    }

    public function test_ai_report_handles_provider_exception_gracefully(): void
    {
        $f = $this->seedFixtures();
        $base = Carbon::create(2025, 4, 2, 9, 0, 0, 'Asia/Yangon');

        $t1 = TodoList::create([
            'task' => 'printer jammed',
            'description' => 'receipt printer stuck',
            'todo_due_time_id' => $f['dtNetwork']->id,
            'todo_status_id' => $f['statusOpen']->id,
            'assigned_user_id' => $f['itAlice']->id,
            'created_by_user_id' => $f['salesUser']->id,
            'requested_by_department_id' => $f['deptSales']->id,
            'requested_by_branch_id' => $f['brMain']->id,
            'due_date' => $base->copy()->addHours(4),
        ]);
        DB::table('todo_lists')->where('id', $t1->id)->update(['created_at' => $base->toDateTimeString()]);

        $mockProvider = new class implements AIProviderInterface {
            public function name(): string
            {
                return 'mock';
            }

            public function generate(AIRequest $request): AIResponse
            {
                throw AIProviderException::usageLimitExceeded('daily');
            }

            public function stream(AIRequest $request, callable $onDelta): AIResponse
            {
                return $this->generate($request);
            }
        };

        $this->app->instance(AIProviderInterface::class, $mockProvider);

        $this->actingAs($f['itAlice'])
            ->postJson('/excellent/dashboard/information-technology/ai-report', [
                'start_date' => '2025-04-01',
                'end_date' => '2025-04-30',
                'scope' => 'it',
            ])
            ->assertStatus(422)
            ->assertJsonStructure(['message']);
    }
}
