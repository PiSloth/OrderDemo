<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('company_knowledge_sheets')) {
            Schema::create('company_knowledge_sheets', function (Blueprint $table) {
                $table->id();
                $table->uuid('uuid')->unique();
                $table->string('title', 255);
                $table->text('description')->nullable();
                $table->foreignId('folder_id')
                    ->nullable()
                    ->constrained('company_document_folders')
                    ->nullOnDelete();
                $table->foreignId('department_id')
                    ->nullable()
                    ->constrained('departments')
                    ->nullOnDelete();
                $table->foreignId('owner_id')
                    ->constrained('users')
                    ->cascadeOnDelete();
                $table->string('visibility', 30)->default('department'); // company | department | restricted
                $table->string('status', 30)->default('active'); // active | archived
                $table->json('columns_schema');
                $table->boolean('ai_enabled')->default(false);
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->softDeletes();

                $table->index(['folder_id', 'status'], 'cks_folder_status_idx');
                $table->index(['department_id', 'visibility'], 'cks_dept_vis_idx');
            });
        }

        if (! Schema::hasTable('company_knowledge_sheet_rows')) {
            Schema::create('company_knowledge_sheet_rows', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('sheet_id');
                $table->foreign('sheet_id', 'cksr_sheet_fk')
                    ->references('id')
                    ->on('company_knowledge_sheets')
                    ->cascadeOnDelete();
                $table->unsignedInteger('row_order')->default(0);
                $table->json('cells');
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['sheet_id', 'row_order'], 'cksr_sheet_order_idx');
            });
        }

        if (! Schema::hasTable('company_knowledge_sheet_permissions')) {
            Schema::create('company_knowledge_sheet_permissions', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('sheet_id');
                $table->foreign('sheet_id', 'cksp_sheet_fk')
                    ->references('id')
                    ->on('company_knowledge_sheets')
                    ->cascadeOnDelete();
                $table->string('grantee_type', 20); // user | department | role
                $table->unsignedBigInteger('grantee_id');
                $table->boolean('can_view')->default(true);
                $table->boolean('can_edit')->default(false);
                $table->boolean('can_manage')->default(false);
                $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['sheet_id', 'grantee_type', 'grantee_id'], 'cksp_sheet_grantee_uniq');
                $table->index(['grantee_type', 'grantee_id', 'can_view'], 'cksp_grantee_view_idx');
            });
        }

        if (! Schema::hasTable('company_knowledge_sheet_activities')) {
            Schema::create('company_knowledge_sheet_activities', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('sheet_id');
                $table->foreign('sheet_id', 'cksa_sheet_fk')
                    ->references('id')
                    ->on('company_knowledge_sheets')
                    ->cascadeOnDelete();
                $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('action', 50);
                $table->unsignedBigInteger('row_id')->nullable();
                $table->string('column_key', 80)->nullable();
                $table->text('old_value')->nullable();
                $table->text('new_value')->nullable();
                $table->string('summary', 255);
                $table->timestamp('created_at')->useCurrent();

                $table->index(['sheet_id', 'created_at'], 'cksa_sheet_created_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('company_knowledge_sheet_activities');
        Schema::dropIfExists('company_knowledge_sheet_permissions');
        Schema::dropIfExists('company_knowledge_sheet_rows');
        Schema::dropIfExists('company_knowledge_sheets');
    }
};
