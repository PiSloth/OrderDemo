<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_conversations', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title', 255)->nullable();
            $table->string('provider', 50)->default('openai');
            $table->string('model', 100);
            $table->string('status', 30)->default('active');
            $table->timestamp('last_message_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'last_message_at'], 'ai_conversations_user_last_msg_idx');
            $table->index(['user_id', 'status'], 'ai_conversations_user_status_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_conversations');
    }
};
