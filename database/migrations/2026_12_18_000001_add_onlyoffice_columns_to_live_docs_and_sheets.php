<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('company_word_documents')) {
            Schema::table('company_word_documents', function (Blueprint $table) {
                if (! Schema::hasColumn('company_word_documents', 'onlyoffice_file_path')) {
                    $table->string('onlyoffice_file_path', 500)->nullable()->after('content_text');
                }
                if (! Schema::hasColumn('company_word_documents', 'onlyoffice_revision')) {
                    $table->unsignedInteger('onlyoffice_revision')->default(1)->after('onlyoffice_file_path');
                }
            });
        }

        if (Schema::hasTable('company_knowledge_sheets')) {
            Schema::table('company_knowledge_sheets', function (Blueprint $table) {
                if (! Schema::hasColumn('company_knowledge_sheets', 'onlyoffice_file_path')) {
                    $table->string('onlyoffice_file_path', 500)->nullable()->after('workbook_data');
                }
                if (! Schema::hasColumn('company_knowledge_sheets', 'onlyoffice_revision')) {
                    $table->unsignedInteger('onlyoffice_revision')->default(1)->after('onlyoffice_file_path');
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('company_word_documents')) {
            Schema::table('company_word_documents', function (Blueprint $table) {
                $drop = array_values(array_filter(
                    ['onlyoffice_file_path', 'onlyoffice_revision'],
                    fn (string $col) => Schema::hasColumn('company_word_documents', $col)
                ));
                if ($drop !== []) {
                    $table->dropColumn($drop);
                }
            });
        }

        if (Schema::hasTable('company_knowledge_sheets')) {
            Schema::table('company_knowledge_sheets', function (Blueprint $table) {
                $drop = array_values(array_filter(
                    ['onlyoffice_file_path', 'onlyoffice_revision'],
                    fn (string $col) => Schema::hasColumn('company_knowledge_sheets', $col)
                ));
                if ($drop !== []) {
                    $table->dropColumn($drop);
                }
            });
        }
    }
};
