<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('conversation_id')
                ->constrained('ai_conversations')
                ->cascadeOnDelete();
            $table->enum('role', ['system', 'user', 'assistant']);
            $table->longText('content');
            $table->string('provider_response_id', 120)->nullable();
            $table->unsignedInteger('input_tokens')->nullable();
            $table->unsignedInteger('output_tokens')->nullable();
            $table->string('status', 30)->default('completed');
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index(['conversation_id', 'created_at'], 'ai_messages_conv_created_idx');
            $table->index(['conversation_id', 'status'], 'ai_messages_conv_status_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_messages');
    }
};
