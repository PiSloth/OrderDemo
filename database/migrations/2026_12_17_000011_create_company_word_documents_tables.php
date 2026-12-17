<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('company_word_documents')) {
            Schema::create('company_word_documents', function (Blueprint $table) {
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
                $table->longText('content_html')->nullable();
                $table->longText('content_text')->nullable();
                $table->unsignedInteger('word_count')->default(0);
                $table->boolean('ai_enabled')->default(false);
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->softDeletes();

                $table->index(['folder_id', 'status'], 'cwd_folder_status_idx');
                $table->index(['department_id', 'visibility'], 'cwd_dept_vis_idx');
            });
        }

        if (! Schema::hasTable('company_word_document_permissions')) {
            Schema::create('company_word_document_permissions', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('word_document_id');
                $table->foreign('word_document_id', 'cwdp_doc_fk')
                    ->references('id')
                    ->on('company_word_documents')
                    ->cascadeOnDelete();
                $table->string('grantee_type', 20); // user | department | role
                $table->unsignedBigInteger('grantee_id');
                $table->boolean('can_view')->default(true);
                $table->boolean('can_edit')->default(false);
                $table->boolean('can_manage')->default(false);
                $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['word_document_id', 'grantee_type', 'grantee_id'], 'cwdp_doc_grantee_uniq');
                $table->index(['grantee_type', 'grantee_id', 'can_view'], 'cwdp_grantee_view_idx');
            });
        }

        if (! Schema::hasTable('company_word_document_activities')) {
            Schema::create('company_word_document_activities', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('word_document_id');
                $table->foreign('word_document_id', 'cwda_doc_fk')
                    ->references('id')
                    ->on('company_word_documents')
                    ->cascadeOnDelete();
                $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('action', 50);
                $table->string('summary', 255);
                $table->timestamp('created_at')->useCurrent();

                $table->index(['word_document_id', 'created_at'], 'cwda_doc_created_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('company_word_document_activities');
        Schema::dropIfExists('company_word_document_permissions');
        Schema::dropIfExists('company_word_documents');
    }
};
