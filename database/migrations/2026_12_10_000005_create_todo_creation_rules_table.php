<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('todo_creation_rules', function (Blueprint $table) {
            $table->id();
            $table->string('name', 255);
            $table->string('model_type', 150)->index();
            $table->string('trigger_type', 50)->index(); // created, state_change, manual
            $table->json('trigger_pointer')->nullable(); // e.g. {"status_id": 1} or {"from_status_id": 1, "to_status_id": 2}
            $table->foreignId('department_id')->nullable()->constrained('departments')->nullOnDelete();
            $table->foreignId('todo_category_id')->nullable()->constrained('todo_categories')->nullOnDelete();
            $table->foreignId('todo_due_time_id')->nullable()->constrained('todo_due_times')->nullOnDelete();
            $table->string('task_title_template', 255)->nullable();
            $table->string('assignee_scope_type', 30); // department, office_position, role, specific
            $table->json('assignee_scope_ids');
            $table->string('approver_scope_type', 30)->nullable(); // department, office_position, role, specific
            $table->json('approver_scope_ids')->nullable();
            $table->string('completion_logic', 10)->default('and'); // and, or
            $table->unsignedBigInteger('target_status_id')->nullable();
            $table->json('editable_fields')->nullable();
            $table->boolean('allow_skip_approval')->default(false);
            $table->boolean('is_active')->default(true)->index();
            $table->foreignId('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->softDeletes();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('todo_creation_rules');
    }
};
