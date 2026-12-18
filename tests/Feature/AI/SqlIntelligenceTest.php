<?php

namespace Tests\Feature\AI;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\SqlIntelligence\MetricRegistry;
use App\AI\SqlIntelligence\QueryCacheService;
use App\AI\SqlIntelligence\QueryExecutionService;
use App\AI\SqlIntelligence\QueryRegistry;
use App\AI\SqlIntelligence\Tools\SqlIntelligenceToolHandler;
use App\AI\SqlIntelligence\Tools\SqlIntelligenceToolRegistry;
use App\Models\AI\AIAnalysisLog;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMetricDefinition;
use App\Models\AI\AIQueryDefinition;
use App\Models\Branch;
use App\Models\Position;
use App\Models\Sale;
use App\Models\SourceSystem;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class SqlIntelligenceTest extends TestCase
{
    use DatabaseTransactions;

    protected Branch $branchA;
    protected Branch $branchB;
    protected int $positionId;

    protected function setUp(): void
    {
        parent::setUp();

        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        Permission::firstOrCreate(['name' => 'customer.view', 'guard_name' => 'web']);
        Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);

        $this->branchA = Branch::create(['name' => 'SQL Branch A ' . uniqid()]);
        $this->branchB = Branch::create(['name' => 'SQL Branch B ' . uniqid()]);
        $this->positionId = (int) Position::firstOrCreate(['name' => 'Staff'])->id;

        app(QueryCacheService::class)->invalidateAll();
    }

    protected function makeUser(?int $branchId = null, array $permissions = [], bool $superAdmin = false): User
    {
        $user = User::create([
            'name' => 'SQL User ' . uniqid(),
            'email' => 'sql_' . uniqid() . '@example.test',
            'password' => Hash::make('password'),
            'branch_id' => $branchId ?? $this->branchA->id,
            'position_id' => $this->positionId,
            'suspended' => false,
        ]);

        if ($superAdmin) {
            $user->assignRole('super_admin');
        }
        if (! empty($permissions)) {
            $user->givePermissionTo($permissions);
        }

        return $user;
    }

    protected function createSale(Branch $branch, string $saleDate, float $amount, float $weight): Sale
    {
        $source = SourceSystem::firstOrCreate(
            ['code' => 'TEST_POS'],
            ['name' => 'Test POS']
        );

        return Sale::create([
            'source_system_id' => $source->id,
            'source_sale_id' => 'SRC-SQL-' . uniqid(),
            'sale_number' => 'INV-SQL-' . uniqid(),
            'branch_id' => $branch->id,
            'branch_name_raw' => $branch->name,
            'sale_at' => $saleDate . ' 10:00:00',
            'invoice_total' => $amount,
            'invoice_total_weight_g' => $weight,
        ]);
    }

    protected function registerSalesBranchQuery(
        string $key,
        string $approvalStatus = AIQueryDefinition::APPROVAL_APPROVED,
        int $maxRows = 50,
        int $ttl = 300
    ): AIQueryDefinition {
        return app(QueryRegistry::class)->register([
            'key' => $key,
            'title' => 'Test Sales by Branch',
            'description' => 'Test query for branch sales revenue and weight.',
            'query_type' => AIQueryDefinition::TYPE_BUILDER,
            'domain' => 'sales',
            'query_config' => [
                'table' => 'sales',
                'alias' => 's',
                'default_date_range_days' => 30,
                'date_column' => 's.sale_at',
                'joins' => [
                    ['type' => 'left', 'table' => 'branches', 'alias' => 'b', 'first' => 'b.id', 'second' => 's.branch_id'],
                ],
                'select' => [
                    ['column' => 'b.name', 'alias' => 'branch_name'],
                    ['aggregate' => 'COUNT', 'column' => 's.id', 'alias' => 'invoice_count'],
                    ['aggregate' => 'SUM', 'column' => 's.invoice_total', 'alias' => 'total_revenue', 'round' => 2],
                ],
                'scope_columns' => ['branch' => 's.branch_id'],
                'group_by' => ['s.branch_id', 'b.name'],
                'order_by' => [['column' => 'total_revenue', 'direction' => 'desc']],
            ],
            'parameter_schema' => [
                'date_from' => ['type' => 'date'],
                'date_to' => ['type' => 'date'],
                'branch_id' => ['type' => 'integer', 'min' => 1],
                'limit' => ['type' => 'integer', 'min' => 1, 'max' => $maxRows],
            ],
            'permission_key' => 'customer.view',
            'scope_mode' => 'branch',
            'cache_ttl_seconds' => $ttl,
            'max_rows' => $maxRows,
            'timeout_seconds' => 10,
            'approval_status' => $approvalStatus,
        ]);
    }

    public function test_metric_registration_and_permission_filtered_lookup(): void
    {
        $registry = app(MetricRegistry::class);
        $admin = $this->makeUser($this->branchA->id, [], true);
        $restrictedUser = $this->makeUser($this->branchA->id, []);
        $authorizedUser = $this->makeUser($this->branchA->id, ['customer.view']);

        $metric = $registry->register([
            'key' => 'test_net_revenue_' . uniqid(),
            'name' => 'Test Net Revenue',
            'domain' => 'sales',
            'business_definition' => 'Sum of sales.total_amount.',
            'formula_description' => 'SUM(sales.total_amount)',
            'allowed_dimensions' => ['branch'],
            'allowed_filters' => ['date_from', 'date_to'],
            'permission_key' => 'customer.view',
            'status' => AIMetricDefinition::STATUS_ACTIVE,
        ], $admin);

        $this->assertNotNull($registry->findByKey($metric->key, $authorizedUser));
        $this->assertNull($registry->findByKey($metric->key, $restrictedUser));
    }

    public function test_query_definition_validator_blocks_unapproved_tables_sensitive_columns_and_raw_sql(): void
    {
        $registry = app(QueryRegistry::class);

        // 1. Forbidden raw SQL key
        try {
            $registry->register([
                'key' => 'bad_raw_sql_' . uniqid(),
                'title' => 'Bad Raw',
                'description' => 'Should fail',
                'query_type' => AIQueryDefinition::TYPE_BUILDER,
                'domain' => 'sales',
                'query_config' => ['raw_sql' => 'SELECT * FROM users'],
            ]);
            $this->fail('Expected raw SQL to be rejected.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }

        // 2. Unapproved table
        try {
            $registry->register([
                'key' => 'bad_table_' . uniqid(),
                'title' => 'Bad Table',
                'description' => 'Should fail',
                'query_type' => AIQueryDefinition::TYPE_BUILDER,
                'domain' => 'security',
                'query_config' => [
                    'table' => 'personal_access_tokens',
                    'select' => [['column' => 'id']],
                ],
            ]);
            $this->fail('Expected unapproved table to be rejected.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }

        // 3. Sensitive column (users.password)
        try {
            $registry->register([
                'key' => 'bad_col_' . uniqid(),
                'title' => 'Bad Col',
                'description' => 'Should fail',
                'query_type' => AIQueryDefinition::TYPE_BUILDER,
                'domain' => 'users',
                'query_config' => [
                    'table' => 'users',
                    'select' => [['column' => 'password']],
                ],
            ]);
            $this->fail('Expected sensitive column password to be rejected.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }
    }

    public function test_draft_query_cannot_execute_until_approved(): void
    {
        $admin = $this->makeUser($this->branchA->id, [], true);
        $key = 'draft_sales_q_' . uniqid();
        $query = $this->registerSalesBranchQuery($key, AIQueryDefinition::APPROVAL_DRAFT);

        $executor = app(QueryExecutionService::class);

        try {
            $executor->execute($admin, $key);
            $this->fail('Draft query should not execute.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_DISABLED, $e->errorCode);
        }

        app(QueryRegistry::class)->approve($query, $admin);
        $result = $executor->execute($admin, $key, ['branch_id' => $this->branchA->id]);
        $this->assertSame($key, $result['query_key']);
    }

    public function test_invalid_parameters_and_permission_failures_are_rejected_and_logged(): void
    {
        $key = 'param_perm_q_' . uniqid();
        $this->registerSalesBranchQuery($key);

        $unauthorized = $this->makeUser($this->branchA->id, []);
        $authorized = $this->makeUser($this->branchA->id, ['customer.view']);
        $executor = app(QueryExecutionService::class);

        // Unauthorized user
        try {
            $executor->execute($unauthorized, $key);
            $this->fail('Unauthorized user should be blocked.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_UNAUTHORIZED, $e->errorCode);
        }

        $this->assertDatabaseHas('ai_analysis_logs', [
            'user_id' => $unauthorized->id,
            'analysis_id' => $key,
            'status' => AIAnalysisLog::STATUS_DENIED,
        ]);

        // Invalid date range (date_from > date_to)
        try {
            $executor->execute($authorized, $key, [
                'date_from' => '2026-12-20',
                'date_to' => '2026-12-01',
            ]);
            $this->fail('Inverted date range should fail.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }

        // Unknown parameter
        try {
            $executor->execute($authorized, $key, ['drop_table' => 'sales']);
            $this->fail('Unknown parameter should fail.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }
    }

    public function test_branch_isolation_cache_hits_and_cross_scope_cache_isolation(): void
    {
        $key = 'branch_cache_q_' . uniqid();
        $this->registerSalesBranchQuery($key, AIQueryDefinition::APPROVAL_APPROVED, 50, 300);

        $this->createSale($this->branchA, '2026-12-10', 100000, 10.5);
        $this->createSale($this->branchB, '2026-12-10', 250000, 22.0);

        $userA = $this->makeUser($this->branchA->id, ['customer.view']);
        $userB = $this->makeUser($this->branchB->id, ['customer.view']);

        $executor = app(QueryExecutionService::class);
        $params = ['date_from' => '2026-12-01', 'date_to' => '2026-12-18'];

        // 1. Branch A first call -> cache miss, sees ONLY Branch A (even if requesting branchB)
        $resA1 = $executor->execute($userA, $key, array_merge($params, ['branch_id' => $this->branchB->id]));
        $this->assertFalse($resA1['cache_hit']);
        $this->assertEquals(100000.0, $resA1['summary_metrics']['total_revenue']);
        $this->assertSame($this->branchA->id, $resA1['scope_applied']['branch_id']);

        // 2. Branch A second call -> cache hit
        $resA2 = $executor->execute($userA, $key, array_merge($params, ['branch_id' => $this->branchB->id]));
        $this->assertTrue($resA2['cache_hit']);
        $this->assertEquals(100000.0, $resA2['summary_metrics']['total_revenue']);

        // 3. Branch B call with identical parameters -> MUST NOT reuse Branch A's cache!
        $resB = $executor->execute($userB, $key, array_merge($params, ['branch_id' => $this->branchB->id]));
        $this->assertFalse($resB['cache_hit']);
        $this->assertEquals(250000.0, $resB['summary_metrics']['total_revenue']);

        // 4. Cache invalidation forces fresh miss for Branch A
        app(QueryCacheService::class)->invalidateQuery($key);
        $resA3 = $executor->execute($userA, $key, array_merge($params, ['branch_id' => $this->branchB->id]));
        $this->assertFalse($resA3['cache_hit']);
    }

    public function test_row_limit_enforcement_and_compare_periods_accuracy(): void
    {
        $key = 'limit_compare_q_' . uniqid();
        $this->registerSalesBranchQuery($key, AIQueryDefinition::APPROVAL_APPROVED, 1, 0);

        // Previous period: Dec 1–5 (100,000), Current period: Dec 6–10 (150,000 => +50%)
        $this->createSale($this->branchA, '2026-12-02', 100000, 5.0);
        $this->createSale($this->branchA, '2026-12-08', 150000, 7.5);
        $this->createSale($this->branchB, '2026-12-08', 90000, 4.0);

        $admin = $this->makeUser($this->branchA->id, [], true);
        $executor = app(QueryExecutionService::class);

        // Row limit cap: query max_rows = 1 (2 branches exist in period, only 1 row returned)
        $limited = $executor->execute($admin, $key, [
            'date_from' => '2026-12-06',
            'date_to' => '2026-12-10',
        ]);
        $this->assertCount(1, $limited['rows']);

        // Exceeding schema max limit is rejected cleanly
        try {
            $executor->execute($admin, $key, [
                'date_from' => '2026-12-06',
                'date_to' => '2026-12-10',
                'limit' => 50,
            ]);
            $this->fail('Expected limit > max_rows to be rejected.');
        } catch (AnalysisException $e) {
            $this->assertSame(AnalysisException::CODE_INVALID_PARAMETERS, $e->errorCode);
        }

        // Compare periods for Branch A
        $comparison = $executor->comparePeriods(
            user: $admin,
            queryKey: $key,
            currentFrom: '2026-12-06',
            currentTo: '2026-12-10',
            previousFrom: '2026-12-01',
            previousTo: '2026-12-05',
            extraParameters: ['branch_id' => $this->branchA->id]
        );

        $this->assertEquals(150000.0, $comparison['comparison']['total_revenue']['current']);
        $this->assertEquals(100000.0, $comparison['comparison']['total_revenue']['previous']);
        $this->assertEquals(50000.0, $comparison['comparison']['total_revenue']['delta']);
        $this->assertEquals(50.0, $comparison['comparison']['total_revenue']['pct_change']);
    }

    public function test_openai_tool_calling_loop_executes_approved_analysis_via_mocked_http(): void
    {
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-brick2-key');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);

        $key = 'tool_loop_q_' . uniqid();
        $this->registerSalesBranchQuery($key);
        $this->createSale($this->branchA, '2026-12-12', 320000, 15.0);

        $user = $this->makeUser($this->branchA->id, ['customer.view', 'ai.access']);

        // Verify all 5 tools are registered
        $this->assertSame([
            'get_available_metrics',
            'get_metric_definition',
            'find_approved_query',
            'execute_approved_analysis',
            'compare_periods',
        ], app(SqlIntelligenceToolRegistry::class)->toolNames());

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::sequence()
                ->push([
                    'id' => 'resp_tool_1',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'function_call',
                            'call_id' => 'call_exec_1',
                            'name' => 'execute_approved_analysis',
                            'arguments' => json_encode([
                                'query_key' => $key,
                                'parameters' => [
                                    'date_from' => '2026-12-01',
                                    'date_to' => '2026-12-18',
                                ],
                            ]),
                        ],
                    ],
                    'usage' => ['input_tokens' => 120, 'output_tokens' => 30],
                ], 200)
                ->push([
                    'id' => 'resp_tool_2',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'message',
                            'role' => 'assistant',
                            'content' => [
                                ['type' => 'output_text', 'text' => 'Your branch generated 320,000 in sales revenue.'],
                            ],
                        ],
                    ],
                    'usage' => ['input_tokens' => 210, 'output_tokens' => 25],
                ], 200),
        ]);

        $loopResult = app(SqlIntelligenceToolHandler::class)->runToolLoop(
            $user,
            'What was our sales revenue this month?'
        );

        $this->assertNotNull($loopResult);
        $this->assertCount(1, $loopResult['tool_results']);
        $this->assertTrue($loopResult['tool_results'][0]['result']['ok']);
        $this->assertEquals(320000.0, $loopResult['tool_results'][0]['result']['analysis']['summary_metrics']['total_revenue']);
        $this->assertStringContainsString('320,000', $loopResult['answer']);
    }

    public function test_live_chat_message_uses_sql_intelligence_compare_periods_tool_and_attaches_report(): void
    {
        config()->set('ai.default_provider', 'openai');
        config()->set('ai.providers.openai.api_key', 'sk-test-live-chat-sql');
        config()->set('ai.providers.openai.base_url', 'https://api.openai.com/v1');
        config()->set('ai.providers.openai.retry_times', 0);

        $key = 'live_chat_compare_q_' . uniqid();
        $this->registerSalesBranchQuery($key);

        $this->createSale($this->branchA, '2026-12-02', 200000, 10.0);
        $this->createSale($this->branchA, '2026-12-10', 300000, 15.0);

        $user = $this->makeUser($this->branchA->id, ['customer.view', 'ai.access']);
        $conversation = AIConversation::create([
            'user_id' => $user->id,
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        Sanctum::actingAs($user);

        Http::fake([
            'https://api.openai.com/v1/responses' => Http::sequence()
                // 1. Orchestrator sends prompt + 5 tools -> OpenAI calls compare_periods
                ->push([
                    'id' => 'resp_chat_tool_1',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'function_call',
                            'call_id' => 'call_cmp_1',
                            'name' => 'compare_periods',
                            'arguments' => json_encode([
                                'query_key' => $key,
                                'current_from' => '2026-12-08',
                                'current_to' => '2026-12-14',
                                'previous_from' => '2026-12-01',
                                'previous_to' => '2026-12-07',
                            ]),
                        ],
                    ],
                    'usage' => ['input_tokens' => 100, 'output_tokens' => 35],
                ], 200)
                // 2. Tool loop receives compare_periods output -> stops calling tools
                ->push([
                    'id' => 'resp_chat_tool_2',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'message',
                            'role' => 'assistant',
                            'content' => [['type' => 'output_text', 'text' => 'Tool comparison complete.']],
                        ],
                    ],
                    'usage' => ['input_tokens' => 180, 'output_tokens' => 15],
                ], 200)
                // 3. Final grounded assistant chat response in ConversationService
                ->push([
                    'id' => 'resp_chat_final',
                    'model' => 'gpt-4.1-mini',
                    'status' => 'completed',
                    'output' => [
                        [
                            'type' => 'message',
                            'role' => 'assistant',
                            'content' => [
                                ['type' => 'output_text', 'text' => 'Sales grew by +50% (from 200,000 to 300,000).'],
                            ],
                        ],
                    ],
                    'usage' => ['input_tokens' => 240, 'output_tokens' => 25],
                ], 200),
        ]);

        $res = $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Compare our sales revenue this week vs last week',
        ]);

        $res->assertCreated()
            ->assertJsonPath('data.assistant_message.content', 'Sales grew by +50% (from 200,000 to 300,000).')
            ->assertJsonPath('data.assistant_message.metadata.analysis_report.source_analysis', $key)
            ->assertJsonPath('data.assistant_message.metadata.analysis_report.summary_metrics.total_revenue_current', 300000)
            ->assertJsonPath('data.assistant_message.metadata.analysis_report.summary_metrics.total_revenue_previous', 200000)
            ->assertJsonPath('data.assistant_message.metadata.analysis_report.summary_metrics.total_revenue_pct_change', 50);
    }
}
