<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        // 1. Hierarchical Folders for Document Library (Phase 1 + Phase 2 Knowledge Sheets ready)
        if (! Schema::hasTable('company_document_folders')) {
            Schema::create('company_document_folders', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('parent_id')
                ->nullable()
                ->constrained('company_document_folders')
                ->nullOnDelete();
            $table->foreignId('department_id')
                ->nullable()
                ->constrained('departments')
                ->nullOnDelete();
            $table->string('name', 160);
            $table->text('description')->nullable();
            $table->string('visibility', 30)->default('company'); // company | department | restricted
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['parent_id', 'name'], 'cdf_parent_name_idx');
            $table->index(['department_id', 'visibility'], 'cdf_dept_vis_idx');
            });
        }

        // 2. Extend existing company_documents with backward-compatible columns
        if (! Schema::hasColumn('company_documents', 'uuid')) {
            Schema::table('company_documents', function (Blueprint $table) {
            $table->uuid('uuid')->nullable()->unique()->after('id');
            $table->foreignId('folder_id')
                ->nullable()
                ->after('company_document_type_id')
                ->constrained('company_document_folders')
                ->nullOnDelete();
            $table->text('description')->nullable()->after('title');
            $table->foreignId('owner_id')
                ->nullable()
                ->after('department_id')
                ->constrained('users')
                ->nullOnDelete();
            $table->unsignedBigInteger('current_revision_id')->nullable()->after('owner_id');
            $table->string('source_type', 20)->default('editor')->after('current_revision_id'); // editor | file
            $table->string('status', 30)->default('approved')->after('source_type'); // draft | review | approved | archived | superseded
            $table->string('visibility', 30)->default('company')->after('status'); // company | department | restricted
            $table->boolean('ai_enabled')->default(false)->after('visibility');
            $table->date('effective_date')->nullable()->after('announced_at');
            $table->date('review_date')->nullable()->after('effective_date');

            $table->index(['status', 'visibility'], 'cd_status_vis_idx');
            $table->index(['folder_id', 'status'], 'cd_folder_status_idx');
            $table->index(['ai_enabled', 'status'], 'cd_ai_status_idx');
            });
        }

        // Backfill UUIDs for any pre-existing rows
        DB::table('company_documents')->whereNull('uuid')->orderBy('id')->chunkById(100, function ($rows) {
            foreach ($rows as $row) {
                DB::table('company_documents')
                    ->where('id', $row->id)
                    ->update(['uuid' => (string) Str::uuid()]);
            }
        });

        // 3. Extend existing company_document_revisions for file versions & indexing lifecycle
        if (! Schema::hasColumn('company_document_revisions', 'uuid')) {
            Schema::table('company_document_revisions', function (Blueprint $table) {
            $table->uuid('uuid')->nullable()->unique()->after('id');
            $table->string('status', 30)->default('approved')->after('version');
            $table->boolean('is_current')->default(false)->after('status');
            $table->string('original_filename', 255)->nullable()->after('body');
            $table->string('mime_type', 120)->nullable()->after('original_filename');
            $table->string('file_extension', 16)->nullable()->after('mime_type');
            $table->unsignedBigInteger('file_size_bytes')->nullable()->after('file_extension');
            $table->string('file_hash_sha256', 64)->nullable()->after('file_size_bytes');
            $table->string('storage_disk', 40)->nullable()->after('file_hash_sha256');
            $table->string('storage_path', 500)->nullable()->after('storage_disk');
            $table->unsignedInteger('page_count')->nullable()->after('storage_path');
            $table->string('indexing_status', 30)->default('pending')->after('page_count'); // pending | processing | completed | failed | skipped
            $table->text('indexing_error')->nullable()->after('indexing_status');
            $table->timestamp('indexed_at')->nullable()->after('indexing_error');
            $table->foreignId('approved_by')->nullable()->after('edited_by')->constrained('users')->nullOnDelete();
            $table->timestamp('approved_at')->nullable()->after('approved_by');
            $table->text('change_notes')->nullable()->after('approved_at');

            $table->index(['company_document_id', 'is_current'], 'cdr_doc_current_idx');
            $table->index(['indexing_status', 'status'], 'cdr_idx_status_idx');
            });
        }

        // 4. Per-document granular permissions (separate view vs download vs summarize vs manage)
        if (! Schema::hasTable('company_document_permissions')) {
            Schema::create('company_document_permissions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_document_id')
                ->constrained('company_documents')
                ->cascadeOnDelete();
            $table->string('grantee_type', 20); // user | department | role
            $table->unsignedBigInteger('grantee_id');
            $table->boolean('can_view')->default(true);
            $table->boolean('can_download')->default(false);
            $table->boolean('can_summarize')->default(true);
            $table->boolean('can_manage')->default(false);
            $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['company_document_id', 'grantee_type', 'grantee_id'], 'cdp_doc_grantee_unique');
            $table->index(['grantee_type', 'grantee_id', 'can_view'], 'cdp_grantee_view_idx');
            });
        }

        // 5. Document Chunks (traceable to exact document, revision, page, and section)
        if (! Schema::hasTable('company_document_chunks')) {
            Schema::create('company_document_chunks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_document_id')
                ->constrained('company_documents')
                ->cascadeOnDelete();
            $table->foreignId('company_document_revision_id')
                ->constrained('company_document_revisions')
                ->cascadeOnDelete();
            $table->unsignedInteger('chunk_index');
            $table->unsignedInteger('page_number')->nullable();
            $table->string('section_title', 255)->nullable();
            $table->longText('content');
            $table->unsignedInteger('token_estimate')->default(0);
            $table->string('content_hash', 64);
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index(['company_document_revision_id', 'chunk_index'], 'cdc_rev_chunk_idx');
            $table->index(['company_document_id', 'company_document_revision_id'], 'cdc_doc_rev_idx');
            $table->fullText('content', 'cdc_content_fulltext');
            });
        }

        // 6. Document Embeddings (provider-agnostic vector storage)
        if (! Schema::hasTable('company_document_embeddings')) {
            Schema::create('company_document_embeddings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('chunk_id')
                ->unique()
                ->constrained('company_document_chunks')
                ->cascadeOnDelete();
            $table->foreignId('company_document_id')
                ->constrained('company_documents')
                ->cascadeOnDelete();
            $table->foreignId('company_document_revision_id')
                ->constrained('company_document_revisions')
                ->cascadeOnDelete();
            $table->string('provider', 40);
            $table->string('model', 100);
            $table->unsignedSmallInteger('dimensions')->default(0);
            $table->json('vector');
            $table->timestamps();

            $table->index(['company_document_id', 'company_document_revision_id'], 'cde_doc_rev_idx');
            });
        }

        // 7. Processing & Indexing Audit Logs
        if (! Schema::hasTable('company_document_processing_logs')) {
            Schema::create('company_document_processing_logs', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('company_document_revision_id');
                $table->foreign('company_document_revision_id', 'cdpl_rev_id_fk')
                    ->references('id')
                    ->on('company_document_revisions')
                    ->cascadeOnDelete();
                $table->string('stage', 40); // extract | chunk | embed | index
                $table->string('status', 30); // started | completed | failed
                $table->unsignedInteger('chunks_created')->default(0);
                $table->unsignedInteger('duration_ms')->default(0);
                $table->text('error_message')->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->index(['company_document_revision_id', 'created_at'], 'cdpl_rev_created_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('company_document_processing_logs');
        Schema::dropIfExists('company_document_embeddings');
        Schema::dropIfExists('company_document_chunks');
        Schema::dropIfExists('company_document_permissions');

        Schema::table('company_document_revisions', function (Blueprint $table) {
            $table->dropIndex('cdr_doc_current_idx');
            $table->dropIndex('cdr_idx_status_idx');
            $table->dropConstrainedForeignId('approved_by');
            $table->dropColumn([
                'uuid', 'status', 'is_current', 'original_filename', 'mime_type',
                'file_extension', 'file_size_bytes', 'file_hash_sha256',
                'storage_disk', 'storage_path', 'page_count',
                'indexing_status', 'indexing_error', 'indexed_at',
                'approved_at', 'change_notes',
            ]);
        });

        Schema::table('company_documents', function (Blueprint $table) {
            $table->dropIndex('cd_status_vis_idx');
            $table->dropIndex('cd_folder_status_idx');
            $table->dropIndex('cd_ai_status_idx');
            $table->dropConstrainedForeignId('folder_id');
            $table->dropConstrainedForeignId('owner_id');
            $table->dropColumn([
                'uuid', 'description', 'current_revision_id', 'source_type',
                'status', 'visibility', 'ai_enabled', 'effective_date', 'review_date',
            ]);
        });

        Schema::dropIfExists('company_document_folders');
    }
};
