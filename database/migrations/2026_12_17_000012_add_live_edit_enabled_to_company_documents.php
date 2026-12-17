<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('company_documents') && ! Schema::hasColumn('company_documents', 'live_edit_enabled')) {
            Schema::table('company_documents', function (Blueprint $table) {
                $table->boolean('live_edit_enabled')->default(false)->after('ai_enabled');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('company_documents') && Schema::hasColumn('company_documents', 'live_edit_enabled')) {
            Schema::table('company_documents', function (Blueprint $table) {
                $table->dropColumn('live_edit_enabled');
            });
        }
    }
};
