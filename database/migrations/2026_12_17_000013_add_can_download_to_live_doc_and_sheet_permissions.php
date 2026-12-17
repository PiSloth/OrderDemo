<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('company_knowledge_sheet_permissions') && ! Schema::hasColumn('company_knowledge_sheet_permissions', 'can_download')) {
            Schema::table('company_knowledge_sheet_permissions', function (Blueprint $table) {
                $table->boolean('can_download')->default(false)->after('can_edit');
            });
        }

        if (Schema::hasTable('company_word_document_permissions') && ! Schema::hasColumn('company_word_document_permissions', 'can_download')) {
            Schema::table('company_word_document_permissions', function (Blueprint $table) {
                $table->boolean('can_download')->default(false)->after('can_edit');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('company_knowledge_sheet_permissions') && Schema::hasColumn('company_knowledge_sheet_permissions', 'can_download')) {
            Schema::table('company_knowledge_sheet_permissions', function (Blueprint $table) {
                $table->dropColumn('can_download');
            });
        }

        if (Schema::hasTable('company_word_document_permissions') && Schema::hasColumn('company_word_document_permissions', 'can_download')) {
            Schema::table('company_word_document_permissions', function (Blueprint $table) {
                $table->dropColumn('can_download');
            });
        }
    }
};
