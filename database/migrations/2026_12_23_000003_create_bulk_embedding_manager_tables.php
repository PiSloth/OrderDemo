<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('ai_embedding_rate_limits')) {
            Schema::create('ai_embedding_rate_limits', function (Blueprint $table) {
                $table->id();
                $table->string('scope_key', 120)->unique();
                $table->string('provider', 40);
                $table->string('model', 100);
                $table->timestamp('window_started_at')->nullable();
                $table->unsignedInteger('window_consumed')->default(0);
                $table->unsignedInteger('target_rpm')->default(90);
                $table->string('in_flight_token', 64)->nullable();
                $table->timestamp('in_flight_expires_at')->nullable();
                $table->timestamp('cooldown_until')->nullable();
                $table->boolean('is_paused')->default(false);
                $table->string('pause_reason', 120)->nullable();
                $table->timestamp('paused_until')->nullable();
                $table->json('last_error')->nullable();
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('company_document_embedding_batches')) {
            Schema::create('company_document_embedding_batches', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_document_id')
                    ->constrained('company_documents')
                    ->cascadeOnDelete();
                $table->unsignedBigInteger('company_document_revision_id');
                $table->foreign('company_document_revision_id', 'cdeb_rev_id_fk')
                    ->references('id')
                    ->on('company_document_revisions')
                    ->cascadeOnDelete();
                $table->unsignedInteger('batch_number');
                $table->json('chunk_ids');
                $table->unsignedInteger('chunk_count');
                $table->string('provider', 40);
                $table->string('model', 100);
                $table->string('status', 24)->default('pending'); // pending|processing|retrying|completed|failed|paused
                $table->unsignedSmallInteger('attempts')->default(0);
                $table->unsignedSmallInteger('max_attempts')->default(8);
                $table->timestamp('next_retry_at')->nullable();
                $table->timestamp('started_at')->nullable();
                $table->timestamp('completed_at')->nullable();
                $table->text('last_error')->nullable();
                $table->json('last_error_diagnostics')->nullable();
                $table->timestamps();

                $table->unique(['company_document_revision_id', 'batch_number'], 'cdeb_rev_batch_unique');
                $table->index(['status', 'next_retry_at'], 'cdeb_status_retry_idx');
                $table->index(['company_document_id', 'status'], 'cdeb_doc_status_idx');
            });
        }

        if (! Schema::hasTable('company_document_indexing_sessions')) {
            Schema::create('company_document_indexing_sessions', function (Blueprint $table) {
                $table->id();
                $table->uuid('uuid')->unique();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->string('status', 30)->default('running'); // running|paused|completed|completed_with_errors|cancelled
                $table->string('provider', 40);
                $table->string('model', 100);
                $table->json('document_ids');
                $table->unsignedInteger('total_documents')->default(0);
                $table->unsignedInteger('estimated_chunks')->default(0);
                $table->timestamp('started_at')->nullable();
                $table->timestamp('paused_at')->nullable();
                $table->timestamp('completed_at')->nullable();
                $table->text('notes')->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('company_document_indexing_sessions');
        Schema::dropIfExists('company_document_embedding_batches');
        Schema::dropIfExists('ai_embedding_rate_limits');
    }
};
