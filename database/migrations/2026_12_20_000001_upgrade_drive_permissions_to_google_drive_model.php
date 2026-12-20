<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        // 1. Add Google Drive permission columns to folders, documents, sheets, and word documents
        $itemTables = [
            'company_document_folders' => ['default_access' => 'department', 'dept_role' => 'viewer'],
            'company_documents' => ['default_access' => 'restricted', 'dept_role' => 'viewer'],
            'company_knowledge_sheets' => ['default_access' => 'department', 'dept_role' => 'editor'],
            'company_word_documents' => ['default_access' => 'department', 'dept_role' => 'viewer'],
        ];

        foreach ($itemTables as $tableName => $meta) {
            if (! Schema::hasTable($tableName)) {
                continue;
            }

            Schema::table($tableName, function (Blueprint $table) use ($tableName, $meta) {
                if (! Schema::hasColumn($tableName, 'general_access')) {
                    $table->string('general_access', 30)->default($meta['default_access'])->after('visibility');
                }
                if (! Schema::hasColumn($tableName, 'general_access_role')) {
                    $table->string('general_access_role', 20)->default('viewer')->after('general_access');
                }
                if (! Schema::hasColumn($tableName, 'limited_access')) {
                    $table->boolean('limited_access')->default(false)->after('general_access_role');
                }
                if (! Schema::hasColumn($tableName, 'share_token')) {
                    $table->string('share_token', 64)->nullable()->unique()->after('limited_access');
                }
            });

            // Backfill from legacy visibility column
            DB::table($tableName)->where('visibility', 'company')->update([
                'general_access' => 'organization',
                'general_access_role' => 'viewer',
            ]);
            DB::table($tableName)->where('visibility', 'department')->update([
                'general_access' => 'department',
                'general_access_role' => $meta['dept_role'],
            ]);
            DB::table($tableName)->where('visibility', 'restricted')->update([
                'general_access' => 'restricted',
                'general_access_role' => 'viewer',
            ]);

            // Populate share_token where missing
            DB::table($tableName)->whereNull('share_token')->orderBy('id')->chunkById(200, function ($rows) use ($tableName) {
                foreach ($rows as $row) {
                    DB::table($tableName)
                        ->where('id', $row->id)
                        ->update(['share_token' => Str::random(40)]);
                }
            });
        }

        // 2. Add `role` column to existing permission tables and backfill
        if (Schema::hasTable('company_document_permissions') && ! Schema::hasColumn('company_document_permissions', 'role')) {
            Schema::table('company_document_permissions', function (Blueprint $table) {
                $table->string('role', 20)->default('viewer')->after('grantee_id');
            });

            DB::table('company_document_permissions')->where('can_manage', true)->update(['role' => 'editor']);
            DB::table('company_document_permissions')->where('can_manage', false)->update(['role' => 'viewer']);
        }

        if (Schema::hasTable('company_knowledge_sheet_permissions') && ! Schema::hasColumn('company_knowledge_sheet_permissions', 'role')) {
            Schema::table('company_knowledge_sheet_permissions', function (Blueprint $table) {
                $table->string('role', 20)->default('viewer')->after('grantee_id');
            });

            DB::table('company_knowledge_sheet_permissions')
                ->where(function ($q) {
                    $q->where('can_manage', true)->orWhere('can_edit', true);
                })
                ->update(['role' => 'editor']);
            DB::table('company_knowledge_sheet_permissions')
                ->where('can_manage', false)
                ->where('can_edit', false)
                ->update(['role' => 'viewer']);
        }

        if (Schema::hasTable('company_word_document_permissions') && ! Schema::hasColumn('company_word_document_permissions', 'role')) {
            Schema::table('company_word_document_permissions', function (Blueprint $table) {
                $table->string('role', 20)->default('viewer')->after('grantee_id');
            });

            DB::table('company_word_document_permissions')
                ->where(function ($q) {
                    $q->where('can_manage', true)->orWhere('can_edit', true);
                })
                ->update(['role' => 'editor']);
            DB::table('company_word_document_permissions')
                ->where('can_manage', false)
                ->where('can_edit', false)
                ->update(['role' => 'viewer']);
        }

        // 3. Create company_document_folder_permissions
        if (! Schema::hasTable('company_document_folder_permissions')) {
            Schema::create('company_document_folder_permissions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('folder_id')
                    ->constrained('company_document_folders')
                    ->cascadeOnDelete();
                $table->string('grantee_type', 20); // user | department | role
                $table->unsignedBigInteger('grantee_id');
                $table->string('role', 20)->default('viewer'); // viewer | commenter | editor
                $table->boolean('can_download')->default(true);
                $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['folder_id', 'grantee_type', 'grantee_id'], 'cdfp_folder_grantee_uniq');
                $table->index(['grantee_type', 'grantee_id'], 'cdfp_grantee_idx');
            });
        }

        // 4. Create company_drive_access_removals (explicitly removed inherited access)
        if (! Schema::hasTable('company_drive_access_removals')) {
            Schema::create('company_drive_access_removals', function (Blueprint $table) {
                $table->id();
                $table->string('item_type', 20); // folder | document | sheet | word
                $table->unsignedBigInteger('item_id');
                $table->string('grantee_type', 30); // user | department | role | general_access
                $table->unsignedBigInteger('grantee_id')->default(0);
                $table->foreignId('removed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['item_type', 'item_id', 'grantee_type', 'grantee_id'], 'cdar_item_grantee_uniq');
                $table->index(['item_type', 'item_id'], 'cdar_item_idx');
            });
        }

        // 5. Create company_drive_comments
        if (! Schema::hasTable('company_drive_comments')) {
            Schema::create('company_drive_comments', function (Blueprint $table) {
                $table->id();
                $table->string('item_type', 20); // folder | document | sheet | word
                $table->unsignedBigInteger('item_id');
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->text('body');
                $table->timestamp('resolved_at')->nullable();
                $table->foreignId('resolved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['item_type', 'item_id', 'created_at'], 'cdc_item_created_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('company_drive_comments');
        Schema::dropIfExists('company_drive_access_removals');
        Schema::dropIfExists('company_document_folder_permissions');

        foreach (['company_word_document_permissions', 'company_knowledge_sheet_permissions', 'company_document_permissions'] as $permTable) {
            if (Schema::hasTable($permTable) && Schema::hasColumn($permTable, 'role')) {
                Schema::table($permTable, function (Blueprint $table) {
                    $table->dropColumn('role');
                });
            }
        }

        foreach (['company_word_documents', 'company_knowledge_sheets', 'company_documents', 'company_document_folders'] as $tableName) {
            if (! Schema::hasTable($tableName)) {
                continue;
            }
            $cols = array_values(array_filter(
                ['general_access', 'general_access_role', 'limited_access', 'share_token'],
                static fn (string $c): bool => Schema::hasColumn($tableName, $c)
            ));
            if ($cols !== []) {
                Schema::table($tableName, function (Blueprint $table) use ($cols) {
                    $table->dropColumn($cols);
                });
            }
        }
    }
};
