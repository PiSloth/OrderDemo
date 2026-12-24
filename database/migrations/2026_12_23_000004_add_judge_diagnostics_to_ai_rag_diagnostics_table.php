<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('ai_rag_diagnostics')) {
            return;
        }

        Schema::table('ai_rag_diagnostics', function (Blueprint $table) {
            if (! Schema::hasColumn('ai_rag_diagnostics', 'judge_status')) {
                $table->string('judge_status', 30)->nullable()->index()->after('evidence_status');
            }
            if (! Schema::hasColumn('ai_rag_diagnostics', 'judge_diagnostics')) {
                $table->json('judge_diagnostics')->nullable()->after('judge_status');
            }
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('ai_rag_diagnostics')) {
            return;
        }

        Schema::table('ai_rag_diagnostics', function (Blueprint $table) {
            $drop = [];
            if (Schema::hasColumn('ai_rag_diagnostics', 'judge_diagnostics')) {
                $drop[] = 'judge_diagnostics';
            }
            if (Schema::hasColumn('ai_rag_diagnostics', 'judge_status')) {
                $drop[] = 'judge_status';
            }
            if ($drop !== []) {
                $table->dropColumn($drop);
            }
        });
    }
};
