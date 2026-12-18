<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('company_documents') && ! Schema::hasColumn('company_documents', 'onlyoffice_revision')) {
            Schema::table('company_documents', function (Blueprint $table) {
                $table->unsignedInteger('onlyoffice_revision')->default(1)->after('live_edit_enabled');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('company_documents') && Schema::hasColumn('company_documents', 'onlyoffice_revision')) {
            Schema::table('company_documents', function (Blueprint $table) {
                $table->dropColumn('onlyoffice_revision');
            });
        }
    }
};
