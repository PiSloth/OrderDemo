<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ai_conversations', function (Blueprint $table) {
            $table->longText('context_summary')->nullable()->after('status');
            $table->unsignedBigInteger('summarized_until_message_id')->nullable()->after('context_summary');
        });

        Schema::table('ai_messages', function (Blueprint $table) {
            $table->unsignedInteger('cached_tokens')->nullable()->after('output_tokens');
        });

        Schema::table('ai_usage_logs', function (Blueprint $table) {
            $table->unsignedInteger('cached_tokens')->default(0)->after('output_tokens');
        });

        Schema::create('ai_settings', function (Blueprint $table) {
            $table->id();
            $table->string('key', 100)->unique();
            $table->json('value')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_settings');

        Schema::table('ai_usage_logs', function (Blueprint $table) {
            $table->dropColumn('cached_tokens');
        });

        Schema::table('ai_messages', function (Blueprint $table) {
            $table->dropColumn('cached_tokens');
        });

        Schema::table('ai_conversations', function (Blueprint $table) {
            $table->dropColumn(['context_summary', 'summarized_until_message_id']);
        });
    }
};
