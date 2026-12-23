<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('company_documents', function (Blueprint $table) {
            if (! Schema::hasColumn('company_documents', 'active_indexed_revision_id')) {
                $table->unsignedBigInteger('active_indexed_revision_id')->nullable()->after('current_revision_id');
                $table->index('active_indexed_revision_id', 'cd_active_idx_rev_idx');
                $table->foreign('active_indexed_revision_id', 'cd_active_idx_rev_fk')
                    ->references('id')
                    ->on('company_document_revisions')
                    ->nullOnDelete();
            }

            if (! Schema::hasColumn('company_documents', 'ai_document_type')) {
                $table->string('ai_document_type', 40)->nullable()->after('ai_enabled');
                $table->index('ai_document_type', 'cd_ai_doc_type_idx');
            }

            if (! Schema::hasColumn('company_documents', 'ai_subject')) {
                $table->string('ai_subject', 120)->nullable()->after('ai_document_type');
            }

            if (! Schema::hasColumn('company_documents', 'ai_primary_language')) {
                $table->string('ai_primary_language', 16)->nullable()->after('ai_subject');
            }

            if (! Schema::hasColumn('company_documents', 'ai_classification_verified')) {
                $table->boolean('ai_classification_verified')->default(false)->after('ai_primary_language');
            }
        });

        Schema::table('company_document_revisions', function (Blueprint $table) {
            if (! Schema::hasColumn('company_document_revisions', 'activated_at')) {
                $table->timestamp('activated_at')->nullable()->after('indexed_at');
            }

            if (! Schema::hasColumn('company_document_revisions', 'indexing_metadata')) {
                $table->json('indexing_metadata')->nullable()->after('activated_at');
            }
        });

        // Backfill active_indexed_revision_id for existing documents whose current revision is already indexed
        if (Schema::hasColumn('company_documents', 'active_indexed_revision_id')) {
            DB::table('company_documents')
                ->whereNull('active_indexed_revision_id')
                ->whereNotNull('current_revision_id')
                ->orderBy('id')
                ->chunkById(100, function ($docs): void {
                    $revIds = collect($docs)->pluck('current_revision_id')->filter()->unique()->all();
                    if ($revIds === []) {
                        return;
                    }

                    $completedRevIds = DB::table('company_document_revisions')
                        ->whereIn('id', $revIds)
                        ->where('indexing_status', 'completed')
                        ->pluck('id')
                        ->flip();

                    foreach ($docs as $doc) {
                        if (isset($completedRevIds[$doc->current_revision_id])) {
                            DB::table('company_documents')
                                ->where('id', $doc->id)
                                ->update(['active_indexed_revision_id' => $doc->current_revision_id]);
                        }
                    }
                });
        }
    }

    public function down(): void
    {
        Schema::table('company_document_revisions', function (Blueprint $table) {
            if (Schema::hasColumn('company_document_revisions', 'indexing_metadata')) {
                $table->dropColumn('indexing_metadata');
            }
            if (Schema::hasColumn('company_document_revisions', 'activated_at')) {
                $table->dropColumn('activated_at');
            }
        });

        Schema::table('company_documents', function (Blueprint $table) {
            if (Schema::hasColumn('company_documents', 'active_indexed_revision_id')) {
                $table->dropForeign('cd_active_idx_rev_fk');
                $table->dropIndex('cd_active_idx_rev_idx');
                $table->dropColumn('active_indexed_revision_id');
            }
            if (Schema::hasColumn('company_documents', 'ai_classification_verified')) {
                $table->dropColumn('ai_classification_verified');
            }
            if (Schema::hasColumn('company_documents', 'ai_primary_language')) {
                $table->dropColumn('ai_primary_language');
            }
            if (Schema::hasColumn('company_documents', 'ai_subject')) {
                $table->dropColumn('ai_subject');
            }
            if (Schema::hasColumn('company_documents', 'ai_document_type')) {
                $table->dropIndex('cd_ai_doc_type_idx');
                $table->dropColumn('ai_document_type');
            }
        });
    }
};
