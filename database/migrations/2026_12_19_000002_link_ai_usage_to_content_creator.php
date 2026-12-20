<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('ai_usage_logs', function (Blueprint $table) {
            $table->foreignId('content_creator_generation_id')->nullable()->after('message_id')->constrained('content_creator_generations')->nullOnDelete();
            $table->index(['content_creator_generation_id', 'created_at'], 'ai_usage_content_creator_idx');
        });
    }
    public function down(): void
    {
        Schema::table('ai_usage_logs', function (Blueprint $table) {
            $table->dropIndex('ai_usage_content_creator_idx');
            $table->dropConstrainedForeignId('content_creator_generation_id');
        });
    }
};
