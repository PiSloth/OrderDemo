<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('ai_rag_diagnostics')) {
            return;
        }

        Schema::create('ai_rag_diagnostics', function (Blueprint $table) {
            $table->id();
            $table->uuid('request_id')->index();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('conversation_id')->nullable()->constrained('ai_conversations')->nullOnDelete();
            $table->foreignId('message_id')->nullable()->constrained('ai_messages')->nullOnDelete();
            $table->string('entry_point', 40)->default('document_assistant'); // document_assistant | workspace_chat

            $table->string('query_hash', 64)->index();
            $table->string('query_preview', 255)->nullable();
            $table->string('detected_language', 16)->default('en'); // my | en | mixed
            $table->string('response_language', 16)->default('en'); // my | en
            $table->string('intent', 40)->nullable();
            $table->string('main_entity', 80)->nullable();
            $table->string('requested_action', 60)->nullable();

            $table->json('retrieved_document_ids')->nullable();
            $table->json('retrieval_scores')->nullable();
            $table->json('reranking_scores')->nullable();
            $table->json('rejected_candidates')->nullable();
            $table->string('evidence_status', 30)->index(); // sufficient | partially_sufficient | insufficient
            $table->json('final_citations')->nullable();
            $table->json('validation_result')->nullable();

            $table->unsignedInteger('duration_ms')->default(0);
            $table->unsignedInteger('judge_input_tokens')->default(0);
            $table->unsignedInteger('judge_output_tokens')->default(0);
            $table->unsignedInteger('generation_input_tokens')->default(0);
            $table->unsignedInteger('generation_output_tokens')->default(0);
            $table->timestamp('created_at')->useCurrent();

            $table->index(['entry_point', 'evidence_status', 'created_at'], 'ard_entry_status_created_idx');
            $table->index(['user_id', 'created_at'], 'ard_user_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_rag_diagnostics');
    }
};
