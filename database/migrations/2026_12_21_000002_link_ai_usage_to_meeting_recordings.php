<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (Schema::hasTable('ai_usage_logs') && ! Schema::hasColumn('ai_usage_logs', 'meeting_recording_id')) {
            Schema::table('ai_usage_logs', function (Blueprint $table) {
                $table->foreignId('meeting_recording_id')
                    ->nullable()
                    ->after('content_creator_generation_id')
                    ->constrained('meeting_recordings')
                    ->nullOnDelete();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('ai_usage_logs') && Schema::hasColumn('ai_usage_logs', 'meeting_recording_id')) {
            Schema::table('ai_usage_logs', function (Blueprint $table) {
                $table->dropConstrainedForeignId('meeting_recording_id');
            });
        }
    }
};
