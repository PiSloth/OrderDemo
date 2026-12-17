<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('company_knowledge_sheets', 'workbook_data')) {
            Schema::table('company_knowledge_sheets', function (Blueprint $table) {
                $table->longText('workbook_data')->nullable()->after('columns_schema');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('company_knowledge_sheets', 'workbook_data')) {
            Schema::table('company_knowledge_sheets', function (Blueprint $table) {
                $table->dropColumn('workbook_data');
            });
        }
    }
};
