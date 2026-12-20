<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** @var array<int, string> */
    private array $itemTables = [
        'company_document_folders',
        'company_documents',
        'company_knowledge_sheets',
        'company_word_documents',
    ];

    /** @var array<int, string> */
    private array $permissionTables = [
        'company_document_folder_permissions',
        'company_document_permissions',
        'company_knowledge_sheet_permissions',
        'company_word_document_permissions',
    ];

    public function up(): void
    {
        foreach ($this->permissionTables as $table) {
            if (Schema::hasTable($table) && ! Schema::hasColumn($table, 'expires_at')) {
                Schema::table($table, function (Blueprint $blueprint) use ($table) {
                    $col = $blueprint->timestamp('expires_at')->nullable()->after('action_permissions');
                    $blueprint->index('expires_at', "{$table}_expires_at_idx");
                });
            }
        }

        foreach ($this->itemTables as $table) {
            if (! Schema::hasTable($table)) {
                continue;
            }
            Schema::table($table, function (Blueprint $blueprint) use ($table) {
                if (! Schema::hasColumn($table, 'editors_can_share')) {
                    $blueprint->boolean('editors_can_share')->default(false)->after('security_controls');
                }
                if (! Schema::hasColumn($table, 'share_link_expires_at')) {
                    $blueprint->timestamp('share_link_expires_at')->nullable()->after('editors_can_share');
                }
                if (! Schema::hasColumn($table, 'share_link_passcode_hash')) {
                    $blueprint->string('share_link_passcode_hash', 255)->nullable()->after('share_link_expires_at');
                }
                if (! Schema::hasColumn($table, 'share_link_max_views')) {
                    $blueprint->unsignedInteger('share_link_max_views')->nullable()->after('share_link_passcode_hash');
                }
                if (! Schema::hasColumn($table, 'share_link_views_count')) {
                    $blueprint->unsignedInteger('share_link_views_count')->default(0)->after('share_link_max_views');
                }
                if (! Schema::hasColumn($table, 'share_link_max_downloads')) {
                    $blueprint->unsignedInteger('share_link_max_downloads')->nullable()->after('share_link_views_count');
                }
                if (! Schema::hasColumn($table, 'share_link_downloads_count')) {
                    $blueprint->unsignedInteger('share_link_downloads_count')->default(0)->after('share_link_max_downloads');
                }
                if (! Schema::hasColumn($table, 'allowed_branch_ids')) {
                    $blueprint->json('allowed_branch_ids')->nullable()->after('share_link_downloads_count');
                }
                if (! Schema::hasColumn($table, 'allowed_ip_cidrs')) {
                    $blueprint->json('allowed_ip_cidrs')->nullable()->after('allowed_branch_ids');
                }
                if (! Schema::hasColumn($table, 'sensitivity_label')) {
                    $blueprint->string('sensitivity_label', 32)->nullable()->after('allowed_ip_cidrs');
                    $blueprint->index('sensitivity_label', "{$table}_sensitivity_label_idx");
                }
                if (! Schema::hasColumn($table, 'watermark_enabled')) {
                    $blueprint->boolean('watermark_enabled')->nullable()->after('sensitivity_label');
                }
                if (! Schema::hasColumn($table, 'require_reauth')) {
                    $blueprint->boolean('require_reauth')->default(false)->after('watermark_enabled');
                }
                if (! Schema::hasColumn($table, 'is_locked')) {
                    $blueprint->boolean('is_locked')->default(false)->after('require_reauth');
                }
                if (! Schema::hasColumn($table, 'locked_by')) {
                    $blueprint->unsignedBigInteger('locked_by')->nullable()->after('is_locked');
                }
                if (! Schema::hasColumn($table, 'locked_at')) {
                    $blueprint->timestamp('locked_at')->nullable()->after('locked_by');
                }
                if (! Schema::hasColumn($table, 'lock_reason')) {
                    $blueprint->string('lock_reason', 255)->nullable()->after('locked_at');
                }
            });
        }

        if (! Schema::hasTable('company_drive_access_requests')) {
            Schema::create('company_drive_access_requests', function (Blueprint $table) {
                $table->id();
                $table->string('item_type', 20);
                $table->unsignedBigInteger('item_id');
                $table->string('item_uuid', 64)->nullable();
                $table->string('item_title', 255);
                $table->unsignedBigInteger('owner_id')->nullable();
                $table->unsignedBigInteger('requester_id');
                $table->string('requested_role', 20)->default('viewer');
                $table->text('message')->nullable();
                $table->string('status', 20)->default('pending');
                $table->string('granted_role', 20)->nullable();
                $table->timestamp('grant_expires_at')->nullable();
                $table->unsignedBigInteger('reviewed_by')->nullable();
                $table->timestamp('reviewed_at')->nullable();
                $table->string('review_note', 500)->nullable();
                $table->timestamps();

                $table->index(['item_type', 'item_id', 'status'], 'drive_access_req_item_status_idx');
                $table->index(['owner_id', 'status'], 'drive_access_req_owner_status_idx');
                $table->index(['requester_id', 'status'], 'drive_access_req_requester_status_idx');
            });
        }

        if (! Schema::hasTable('company_drive_audit_logs')) {
            Schema::create('company_drive_audit_logs', function (Blueprint $table) {
                $table->id();
                $table->string('item_type', 20);
                $table->unsignedBigInteger('item_id')->nullable();
                $table->string('item_uuid', 64)->nullable();
                $table->string('item_title', 255)->nullable();
                $table->unsignedBigInteger('actor_id')->nullable();
                $table->string('actor_name', 120)->nullable();
                $table->string('actor_email', 160)->nullable();
                $table->string('event', 40);
                $table->string('status', 20)->default('allowed');
                $table->string('ip_address', 45)->nullable();
                $table->string('user_agent', 500)->nullable();
                $table->json('metadata')->nullable();
                $table->timestamp('created_at')->nullable();

                $table->index(['item_type', 'item_id', 'created_at'], 'drive_audit_item_created_idx');
                $table->index(['event', 'created_at'], 'drive_audit_event_created_idx');
                $table->index(['actor_id', 'created_at'], 'drive_audit_actor_created_idx');
            });
        }

        if (! Schema::hasTable('company_drive_policy_rules')) {
            Schema::create('company_drive_policy_rules', function (Blueprint $table) {
                $table->id();
                $table->string('scope_type', 20); // 'organization' | 'department'
                $table->unsignedBigInteger('department_id')->nullable();
                $table->boolean('block_anyone_with_link')->default(false);
                $table->unsignedInteger('max_public_link_days')->nullable();
                $table->boolean('require_passcode_for_public_link')->default(false);
                $table->boolean('disable_viewer_download')->default(false);
                $table->boolean('disable_viewer_export')->default(false);
                $table->boolean('disable_viewer_print')->default(false);
                $table->boolean('disable_viewer_copy')->default(false);
                $table->boolean('enforce_watermark')->default(false);
                $table->boolean('block_ai_indexing')->default(false);
                $table->unsignedBigInteger('updated_by')->nullable();
                $table->timestamps();

                $table->unique(['scope_type', 'department_id'], 'drive_policy_scope_dept_unique');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('company_drive_policy_rules');
        Schema::dropIfExists('company_drive_audit_logs');
        Schema::dropIfExists('company_drive_access_requests');

        foreach ($this->itemTables as $table) {
            if (! Schema::hasTable($table)) {
                continue;
            }
            Schema::table($table, function (Blueprint $blueprint) use ($table) {
                $cols = [
                    'editors_can_share',
                    'share_link_expires_at',
                    'share_link_passcode_hash',
                    'share_link_max_views',
                    'share_link_views_count',
                    'share_link_max_downloads',
                    'share_link_downloads_count',
                    'allowed_branch_ids',
                    'allowed_ip_cidrs',
                    'sensitivity_label',
                    'watermark_enabled',
                    'require_reauth',
                    'is_locked',
                    'locked_by',
                    'locked_at',
                    'lock_reason',
                ];
                $existing = array_filter($cols, fn (string $c) => Schema::hasColumn($table, $c));
                if ($existing !== []) {
                    if (Schema::hasColumn($table, 'sensitivity_label')) {
                        $blueprint->dropIndex("{$table}_sensitivity_label_idx");
                    }
                    $blueprint->dropColumn(array_values($existing));
                }
            });
        }

        foreach ($this->permissionTables as $table) {
            if (Schema::hasTable($table) && Schema::hasColumn($table, 'expires_at')) {
                Schema::table($table, function (Blueprint $blueprint) use ($table) {
                    $blueprint->dropIndex("{$table}_expires_at_idx");
                    $blueprint->dropColumn('expires_at');
                });
            }
        }
    }
};
