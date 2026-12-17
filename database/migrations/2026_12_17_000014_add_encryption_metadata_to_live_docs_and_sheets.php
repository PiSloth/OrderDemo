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
                if (! Schema::hasColumn('company_word_documents', 'is_encrypted')) {
                    $table->boolean('is_encrypted')->default(false)->after('word_count');
                }
                if (! Schema::hasColumn('company_word_documents', 'encryption_mode')) {
                    $table->string('encryption_mode', 40)->default('none')->after('is_encrypted');
                }
                if (! Schema::hasColumn('company_word_documents', 'encryption_key_version')) {
                    $table->string('encryption_key_version', 32)->nullable()->after('encryption_mode');
                }
                if (! Schema::hasColumn('company_word_documents', 'encryption_metadata')) {
                    $table->json('encryption_metadata')->nullable()->after('encryption_key_version');
                }
            });
        }

        if (Schema::hasTable('company_knowledge_sheets')) {
            Schema::table('company_knowledge_sheets', function (Blueprint $table) {
                if (! Schema::hasColumn('company_knowledge_sheets', 'is_encrypted')) {
                    $table->boolean('is_encrypted')->default(false)->after('workbook_data');
                }
                if (! Schema::hasColumn('company_knowledge_sheets', 'encryption_mode')) {
                    $table->string('encryption_mode', 40)->default('none')->after('is_encrypted');
                }
                if (! Schema::hasColumn('company_knowledge_sheets', 'encryption_key_version')) {
                    $table->string('encryption_key_version', 32)->nullable()->after('encryption_mode');
                }
                if (! Schema::hasColumn('company_knowledge_sheets', 'encryption_metadata')) {
                    $table->json('encryption_metadata')->nullable()->after('encryption_key_version');
                }
            });
        }
    }

    public function down(): void
    {
        foreach (['company_word_documents', 'company_knowledge_sheets'] as $tableName) {
            if (Schema::hasTable($tableName)) {
                Schema::table($tableName, function (Blueprint $table) use ($tableName) {
                    foreach (['encryption_metadata', 'encryption_key_version', 'encryption_mode', 'is_encrypted'] as $col) {
                        if (Schema::hasColumn($tableName, $col)) {
                            $table->dropColumn($col);
                        }
                    }
                });
            }
        }
    }
};
