<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $itemTables = [
            'company_document_folders',
            'company_documents',
            'company_knowledge_sheets',
            'company_word_documents',
        ];

        foreach ($itemTables as $tableName) {
            if (! Schema::hasTable($tableName) || Schema::hasColumn($tableName, 'security_controls')) {
                continue;
            }

            Schema::table($tableName, function (Blueprint $table) {
                $table->json('security_controls')->nullable()->after('limited_access');
            });
        }

        $permissionTables = [
            'company_document_folder_permissions',
            'company_document_permissions',
            'company_knowledge_sheet_permissions',
            'company_word_document_permissions',
        ];

        foreach ($permissionTables as $tableName) {
            if (! Schema::hasTable($tableName) || Schema::hasColumn($tableName, 'action_permissions')) {
                continue;
            }

            Schema::table($tableName, function (Blueprint $table) {
                $table->json('action_permissions')->nullable()->after('role');
            });
        }
    }

    public function down(): void
    {
        foreach ([
            'company_word_document_permissions',
            'company_knowledge_sheet_permissions',
            'company_document_permissions',
            'company_document_folder_permissions',
        ] as $tableName) {
            if (Schema::hasTable($tableName) && Schema::hasColumn($tableName, 'action_permissions')) {
                Schema::table($tableName, function (Blueprint $table) {
                    $table->dropColumn('action_permissions');
                });
            }
        }

        foreach ([
            'company_word_documents',
            'company_knowledge_sheets',
            'company_documents',
            'company_document_folders',
        ] as $tableName) {
            if (Schema::hasTable($tableName) && Schema::hasColumn($tableName, 'security_controls')) {
                Schema::table($tableName, function (Blueprint $table) {
                    $table->dropColumn('security_controls');
                });
            }
        }
    }
};
