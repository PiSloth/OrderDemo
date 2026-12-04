<?php

namespace Tests\Feature\Kpi;

use App\Models\Kpi\KpiGroup;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskTemplate;
use App\Models\TaskNotification;
use App\Models\User;
use App\Services\Mobile\ExpoPushService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Mockery;
use Tests\TestCase;

class KpiTaskReminderCommandTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Config::set('database.default', 'sqlite');
        Config::set('database.connections.sqlite.database', ':memory:');
        DB::purge('sqlite');
        DB::reconnect('sqlite');

        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->unique();
            $table->string('password')->nullable();
            $table->boolean('suspended')->default(false);
            $table->string('expo_push_token')->nullable();
            $table->timestamps();
        });

        Schema::create('kpi_groups', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('kpi_task_templates', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('kpi_group_id')->nullable();
            $table->string('title');
            $table->string('frequency')->default('daily');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('kpi_task_assignments', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('task_template_id');
            $table->unsignedBigInteger('user_id');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('kpi_task_instances', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('task_assignment_id')->nullable();
            $table->unsignedBigInteger('task_template_id');
            $table->unsignedBigInteger('kpi_group_id')->nullable();
            $table->unsignedBigInteger('user_id');
            $table->date('task_date')->nullable();
            $table->dateTime('due_at')->nullable();
            $table->string('status')->default('pending');
            $table->string('period_type')->default('daily');
            $table->date('period_start')->nullable();
            $table->date('period_end')->nullable();
            $table->integer('period_index')->default(1);
            $table->unsignedBigInteger('todo_list_id')->nullable();
            $table->timestamps();
        });

        Schema::create('task_notifications', function (Blueprint $table) {
            $table->id();
            $table->string('type');
            $table->string('title');
            $table->text('message');
            $table->unsignedBigInteger('user_id');
            $table->unsignedBigInteger('task_comment_id')->nullable();
            $table->unsignedBigInteger('todo_list_id')->nullable();
            $table->json('data')->nullable();
            $table->boolean('read')->default(false);
            $table->timestamp('read_at')->nullable();
            $table->timestamps();
        });
    }

    public function test_command_sends_reminder_for_daily_and_this_week_due_kpi_tasks_once_per_day(): void
    {
        $pushMock = Mockery::mock(ExpoPushService::class);
        $pushMock->shouldReceive('sendToUser')->once()->andReturn(true);
        $this->app->instance(ExpoPushService::class, $pushMock);

        $user = User::withoutEvents(fn () => User::create([
            'name' => 'KPI User',
            'email' => 'kpi-reminder@example.com',
            'password' => bcrypt('password'),
            'suspended' => false,
            'expo_push_token' => 'ExponentPushToken[test-token]',
        ]));

        $group = KpiGroup::create(['name' => 'Daily Ops', 'is_active' => true]);
        $dailyTemplate = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Morning Stock Check',
            'frequency' => 'daily',
            'is_active' => true,
        ]);
        $weeklyTemplate = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Weekly Audit Sheet',
            'frequency' => 'weekly',
            'is_active' => true,
        ]);
        $nextMonthTemplate = KpiTaskTemplate::create([
            'kpi_group_id' => $group->id,
            'title' => 'Next Month Report',
            'frequency' => 'monthly',
            'is_active' => true,
        ]);

        $now = now()->timezone(config('app.timezone', 'Asia/Yangon'));

        // 1. Open daily KPI task (included)
        KpiTaskInstance::create([
            'task_template_id' => $dailyTemplate->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'task_date' => $now->toDateString(),
            'due_at' => $now->copy()->endOfDay(),
            'status' => 'pending',
            'period_type' => 'daily',
            'period_start' => $now->toDateString(),
            'period_end' => $now->toDateString(),
        ]);

        // 2. Open weekly KPI task due later this week (included)
        $weekDue = $now->copy()->endOfWeek()->subHours(2);
        if ($weekDue->lte($now->copy()->endOfDay())) {
            $weekDue = $now->copy()->endOfWeek();
        }
        KpiTaskInstance::create([
            'task_template_id' => $weeklyTemplate->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'task_date' => $weekDue->toDateString(),
            'due_at' => $weekDue,
            'status' => 'pending',
            'period_type' => 'weekly',
            'period_start' => $now->copy()->startOfWeek()->toDateString(),
            'period_end' => $now->copy()->endOfWeek()->toDateString(),
        ]);

        // 3. Open monthly KPI task due next month (excluded)
        $nextMonthDue = $now->copy()->addDays(20);
        KpiTaskInstance::create([
            'task_template_id' => $nextMonthTemplate->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'task_date' => $nextMonthDue->toDateString(),
            'due_at' => $nextMonthDue,
            'status' => 'pending',
            'period_type' => 'monthly',
            'period_start' => $now->copy()->startOfMonth()->toDateString(),
            'period_end' => $nextMonthDue->toDateString(),
        ]);

        // 4. Already approved daily KPI task (excluded)
        KpiTaskInstance::create([
            'task_template_id' => $dailyTemplate->id,
            'kpi_group_id' => $group->id,
            'user_id' => $user->id,
            'task_date' => $now->toDateString(),
            'due_at' => $now->copy()->endOfDay(),
            'status' => 'approved',
            'period_type' => 'daily',
            'period_start' => $now->toDateString(),
            'period_end' => $now->toDateString(),
        ]);

        $this->artisan('kpi:send-reminders')->assertExitCode(0);

        $notifications = TaskNotification::where('user_id', $user->id)
            ->where('type', 'kpi_reminder')
            ->get();

        $this->assertCount(1, $notifications);
        $this->assertStringContainsString('Morning Stock Check', $notifications[0]->message);
        $this->assertStringContainsString('Weekly Audit Sheet', $notifications[0]->message);
        $this->assertStringNotContainsString('Next Month Report', $notifications[0]->message);

        // Running a second time on the same day should NOT duplicate the reminder
        $this->artisan('kpi:send-reminders')->assertExitCode(0);
        $this->assertCount(1, TaskNotification::where('user_id', $user->id)->where('type', 'kpi_reminder')->get());
    }
}
