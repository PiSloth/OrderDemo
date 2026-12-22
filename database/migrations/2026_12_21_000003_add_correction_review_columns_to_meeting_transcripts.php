<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('meeting_transcripts', function (Blueprint $table) {
            if (! Schema::hasColumn('meeting_transcripts', 'corrected_text')) {
                $table->longText('corrected_text')->nullable()->after('original_text');
            }
            if (! Schema::hasColumn('meeting_transcripts', 'review_status')) {
                $table->string('review_status', 24)->default('not_reviewed')->after('is_edited');
            }
            if (! Schema::hasColumn('meeting_transcripts', 'uncertain_terms')) {
                $table->json('uncertain_terms')->nullable()->after('review_status');
            }
            if (! Schema::hasColumn('meeting_transcripts', 'ai_corrected_at')) {
                $table->timestamp('ai_corrected_at')->nullable()->after('uncertain_terms');
            }
            if (! Schema::hasColumn('meeting_transcripts', 'reviewed_at')) {
                $table->timestamp('reviewed_at')->nullable()->after('ai_corrected_at');
            }
            if (! Schema::hasColumn('meeting_transcripts', 'reviewed_by')) {
                $table->foreignId('reviewed_by')
                    ->nullable()
                    ->after('reviewed_at')
                    ->constrained('users')
                    ->nullOnDelete();
            }
        });

        // Ensure index exists
        $indexes = collect(Schema::getIndexes('meeting_transcripts'));
        if (! $indexes->contains(fn ($idx) => ($idx['columns'] ?? []) === ['recording_id', 'review_status'])) {
            Schema::table('meeting_transcripts', function (Blueprint $table) {
                $table->index(['recording_id', 'review_status'], 'mt_rec_review_status_idx');
            });
        }

        // Backfill existing rows cleanly so original_text is always immutable and populated
        DB::table('meeting_transcripts')
            ->whereNull('original_text')
            ->update(['original_text' => DB::raw('text')]);

        DB::table('meeting_transcripts')
            ->where('is_edited', true)
            ->whereNull('corrected_text')
            ->update([
                'corrected_text' => DB::raw('text'),
                'review_status' => 'reviewed',
            ]);
    }

    public function down(): void
    {
        Schema::table('meeting_transcripts', function (Blueprint $table) {
            if (Schema::hasColumn('meeting_transcripts', 'reviewed_by')) {
                $table->dropConstrainedForeignId('reviewed_by');
            }
            $columns = array_filter([
                Schema::hasColumn('meeting_transcripts', 'corrected_text') ? 'corrected_text' : null,
                Schema::hasColumn('meeting_transcripts', 'review_status') ? 'review_status' : null,
                Schema::hasColumn('meeting_transcripts', 'uncertain_terms') ? 'uncertain_terms' : null,
                Schema::hasColumn('meeting_transcripts', 'ai_corrected_at') ? 'ai_corrected_at' : null,
                Schema::hasColumn('meeting_transcripts', 'reviewed_at') ? 'reviewed_at' : null,
            ]);
            if ($columns !== []) {
                $table->dropColumn($columns);
            }
        });
    }
};
