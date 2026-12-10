<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('todo_lists', function (Blueprint $table) {
            if (!Schema::hasColumn('todo_lists', 'todo_creation_rule_id')) {
                $table->foreignId('todo_creation_rule_id')
                    ->nullable()
                    ->after('todo_due_time_id')
                    ->constrained('todo_creation_rules')
                    ->nullOnDelete();
            }
            if (!Schema::hasColumn('todo_lists', 'rule_batch_uuid')) {
                $table->uuid('rule_batch_uuid')->nullable()->index()->after('todo_creation_rule_id');
            }
            if (!Schema::hasColumn('todo_lists', 'skip_approval')) {
                $table->boolean('skip_approval')->nullable()->after('rule_batch_uuid');
            }
            if (!Schema::hasColumn('todo_lists', 'proposed_changes')) {
                $table->json('proposed_changes')->nullable()->after('skip_approval');
            }
            if (!Schema::hasColumn('todo_lists', 'closing_remark')) {
                $table->text('closing_remark')->nullable()->after('proposed_changes');
            }
        });
    }

    public function down(): void
    {
        Schema::table('todo_lists', function (Blueprint $table) {
            if (Schema::hasColumn('todo_lists', 'todo_creation_rule_id')) {
                $table->dropConstrainedForeignId('todo_creation_rule_id');
            }
            $cols = array_filter(
                ['rule_batch_uuid', 'skip_approval', 'proposed_changes', 'closing_remark'],
                fn (string $col) => Schema::hasColumn('todo_lists', $col)
            );
            if (!empty($cols)) {
                $table->dropColumn($cols);
            }
        });
    }
};
