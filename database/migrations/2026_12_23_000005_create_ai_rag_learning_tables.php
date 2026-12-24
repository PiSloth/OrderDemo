<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('ai_rag_feedback')) {
            Schema::create('ai_rag_feedback', function (Blueprint $table) {
                $table->id();
                $table->foreignId('diagnostic_id')->constrained('ai_rag_diagnostics')->cascadeOnDelete();
                $table->foreignId('message_id')->nullable()->constrained('ai_messages')->nullOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();

                $table->string('rating', 20); // helpful | not_helpful
                $table->string('reason', 40)->nullable(); // wrong_document | incorrect_answer | missing_information | burmese_language | unsupported_by_source | other
                $table->text('comment')->nullable();
                $table->text('correction_text')->nullable(); // For admin review/eval ONLY; never injected as policy

                $table->foreignId('corrected_document_id')->nullable()->constrained('company_documents')->nullOnDelete();
                $table->foreignId('corrected_revision_id')->nullable()->constrained('company_document_revisions')->nullOnDelete();

                $table->string('review_status', 20)->default('pending')->index(); // pending | approved | rejected
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->text('review_notes')->nullable();
                $table->timestamps();

                $table->unique(['diagnostic_id', 'user_id'], 'arf_diagnostic_user_unique');
                $table->index(['review_status', 'created_at'], 'arf_status_created_idx');
                $table->index(['reason', 'review_status'], 'arf_reason_status_idx');
            });
        }

        if (! Schema::hasTable('ai_rag_learning_examples')) {
            Schema::create('ai_rag_learning_examples', function (Blueprint $table) {
                $table->id();
                $table->foreignId('source_feedback_id')->nullable()->constrained('ai_rag_feedback')->nullOnDelete();
                $table->foreignId('source_diagnostic_id')->nullable()->constrained('ai_rag_diagnostics')->nullOnDelete();

                $table->text('question');
                $table->text('normalized_question');
                $table->char('question_hash', 64)->index();

                // Optional & nullable until evaluation proves semantic example matching is needed
                $table->json('question_embedding')->nullable();
                $table->string('embedding_provider', 32)->nullable();
                $table->string('embedding_model', 80)->nullable();

                $table->string('language', 16)->default('en'); // my | en | mixed
                $table->string('expected_action', 20)->default('answer')->index(); // answer | abstain

                // Revision-pinned & hash-verified approved evidence
                $table->foreignId('company_document_id')->nullable()->constrained('company_documents')->nullOnDelete();
                $table->foreignId('company_document_revision_id')->nullable()->constrained('company_document_revisions')->nullOnDelete();
                $table->json('relevant_chunk_ids')->nullable();
                $table->json('relevant_chunk_hashes')->nullable();

                // Non-blocking abstention scope: array of {document_id, revision_id}
                $table->json('excluded_document_refs')->nullable();

                $table->string('approval_status', 20)->default('pending')->index(); // pending | approved | rejected
                $table->boolean('is_published')->default(false)->index();
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('approved_at')->nullable();
                $table->timestamp('published_at')->nullable();
                $table->text('notes')->nullable();
                $table->timestamps();

                $table->index(['approval_status', 'is_published'], 'arle_approval_published_idx');
                $table->index(['company_document_id', 'company_document_revision_id'], 'arle_doc_rev_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_rag_learning_examples');
        Schema::dropIfExists('ai_rag_feedback');
    }
};
