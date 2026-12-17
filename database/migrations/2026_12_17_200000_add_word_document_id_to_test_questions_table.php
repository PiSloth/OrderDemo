<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('test_questions', 'word_document_id')) {
            Schema::table('test_questions', function (Blueprint $table): void {
                $table->foreignId('word_document_id')
                    ->nullable()
                    ->after('company_document_id')
                    ->constrained('company_word_documents')
                    ->nullOnDelete();
                $table->index(['word_document_id', 'sort_order'], 'tq_word_doc_sort_idx');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('test_questions', 'word_document_id')) {
            Schema::table('test_questions', function (Blueprint $table): void {
                $table->dropIndex('tq_word_doc_sort_idx');
                $table->dropConstrainedForeignId('word_document_id');
            });
        }
    }
};
