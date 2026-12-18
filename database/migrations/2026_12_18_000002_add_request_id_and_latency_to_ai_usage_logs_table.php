<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ai_usage_logs', function (Blueprint $table) {
            if (! Schema::hasColumn('ai_usage_logs', 'request_id')) {
                $table->string('request_id', 64)->nullable()->after('message_id');
                $table->index('request_id', 'ai_usage_logs_request_id_idx');
            }

            if (! Schema::hasColumn('ai_usage_logs', 'latency_ms')) {
                $table->unsignedInteger('latency_ms')->nullable()->after('error_code');
            }
        });
    }

    public function down(): void
    {
        Schema::table('ai_usage_logs', function (Blueprint $table) {
            if (Schema::hasColumn('ai_usage_logs', 'request_id')) {
                $table->dropIndex('ai_usage_logs_request_id_idx');
                $table->dropColumn('request_id');
            }

            if (Schema::hasColumn('ai_usage_logs', 'latency_ms')) {
                $table->dropColumn('latency_ms');
            }
        });
    }
};
