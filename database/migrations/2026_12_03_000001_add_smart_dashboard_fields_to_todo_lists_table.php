<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('todo_lists', function (Blueprint $table) {
            if (!Schema::hasColumn('todo_lists', 'description')) {
                $table->text('description')->nullable()->after('task');
            }
            if (!Schema::hasColumn('todo_lists', 'todo_priority_id')) {
                $table->foreignId('todo_priority_id')
                    ->nullable()
                    ->after('todo_status_id')
                    ->constrained('todo_priorities')
                    ->nullOnDelete();
            }
            if (!Schema::hasColumn('todo_lists', 'estimated_minutes')) {
                $table->unsignedSmallInteger('estimated_minutes')->nullable()->after('due_date');
            }
            if (!Schema::hasColumn('todo_lists', 'actual_minutes')) {
                $table->unsignedSmallInteger('actual_minutes')->nullable()->after('estimated_minutes');
            }
            if (!Schema::hasColumn('todo_lists', 'is_blocked')) {
                $table->boolean('is_blocked')->default(false)->after('actual_minutes');
            }
            if (!Schema::hasColumn('todo_lists', 'blocked_reason')) {
                $table->string('blocked_reason', 500)->nullable()->after('is_blocked');
            }
        });

        // Add composite dashboard index if not already present
        try {
            Schema::table('todo_lists', function (Blueprint $table) {
                $table->index(
                    ['assigned_user_id', 'closed_at', 'due_date', 'deleted_at'],
                    'todo_lists_dashboard_lookup_idx'
                );
            });
        } catch (\Throwable $e) {
            // Index already exists on partial retry
        }

        // Allow tasks without deadlines (avoid Doctrine DBAL timestamp limitation on MySQL)
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE `todo_lists` MODIFY `due_date` TIMESTAMP NULL DEFAULT NULL');
        }
    }

    public function down(): void
    {
        Schema::table('todo_lists', function (Blueprint $table) {
            try {
                $table->dropIndex('todo_lists_dashboard_lookup_idx');
            } catch (\Throwable $e) {
                // Ignore if already dropped
            }

            if (Schema::hasColumn('todo_lists', 'blocked_reason')) {
                $table->dropColumn('blocked_reason');
            }
            if (Schema::hasColumn('todo_lists', 'is_blocked')) {
                $table->dropColumn('is_blocked');
            }
            if (Schema::hasColumn('todo_lists', 'actual_minutes')) {
                $table->dropColumn('actual_minutes');
            }
            if (Schema::hasColumn('todo_lists', 'estimated_minutes')) {
                $table->dropColumn('estimated_minutes');
            }
            if (Schema::hasColumn('todo_lists', 'todo_priority_id')) {
                $table->dropForeign(['todo_priority_id']);
                $table->dropColumn('todo_priority_id');
            }
            if (Schema::hasColumn('todo_lists', 'description')) {
                $table->dropColumn('description');
            }
        });
    }
};
