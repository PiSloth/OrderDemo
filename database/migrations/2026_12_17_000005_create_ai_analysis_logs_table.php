<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_analysis_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('conversation_id')
                ->nullable()
                ->constrained('ai_conversations')
                ->nullOnDelete();
            $table->string('dataset_id', 80);
            $table->string('analysis_id', 100);
            $table->json('parameters')->nullable();
            $table->json('scope_applied')->nullable();
            $table->unsignedInteger('row_count')->default(0);
            $table->string('status', 30)->default('succeeded');
            $table->string('error_code', 64)->nullable();
            $table->unsignedInteger('duration_ms')->default(0);
            $table->timestamp('created_at')->useCurrent();

            $table->index(['user_id', 'created_at'], 'ai_analysis_logs_user_created_idx');
            $table->index(['dataset_id', 'analysis_id'], 'ai_analysis_logs_dataset_analysis_idx');
            $table->index(['status', 'created_at'], 'ai_analysis_logs_status_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_analysis_logs');
    }
};
