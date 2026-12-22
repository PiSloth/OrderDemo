<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (! Schema::hasTable('meeting_recordings')) {
            Schema::create('meeting_recordings', function (Blueprint $table) {
                $table->id();
                $table->uuid('uuid')->unique();
                $table->string('title', 255);
                $table->foreignId('created_by')->constrained('users')->cascadeOnDelete();
                $table->string('status', 32)->default('recording');
                $table->timestamp('recording_started_at')->nullable();
                $table->timestamp('recording_ended_at')->nullable();
                $table->unsignedInteger('duration_seconds')->default(0);
                $table->string('audio_disk', 64)->default('meetings_private');
                $table->string('audio_path', 500)->nullable();
                $table->json('audio_segments')->nullable();
                $table->string('mime_type', 100)->nullable();
                $table->unsignedBigInteger('file_size')->default(0);
                $table->unsignedInteger('expected_chunks')->nullable();
                $table->unsignedInteger('uploaded_chunks')->default(0);
                $table->string('transcription_provider', 50)->nullable();
                $table->string('transcription_model', 100)->nullable();
                $table->string('transcription_status', 32)->default('pending');
                $table->text('transcription_error')->nullable();
                $table->unsignedInteger('transcribed_segments')->default(0);
                $table->unsignedInteger('total_segments')->default(0);
                $table->timestamp('completed_at')->nullable();
                $table->timestamps();

                $table->index(['created_by', 'created_at']);
                $table->index(['status', 'created_at']);
                $table->index(['transcription_status', 'created_at']);
            });
        }

        if (! Schema::hasTable('meeting_recording_chunks')) {
            Schema::create('meeting_recording_chunks', function (Blueprint $table) {
                $table->id();
                $table->foreignId('recording_id')->constrained('meeting_recordings')->cascadeOnDelete();
                $table->unsignedInteger('sequence');
                $table->unsignedInteger('segment_index')->default(0);
                $table->unsignedInteger('segment_sequence')->default(0);
                $table->unsignedBigInteger('segment_start_ms')->default(0);
                $table->unsignedInteger('duration_ms')->nullable();
                $table->string('storage_path', 500);
                $table->unsignedBigInteger('file_size');
                $table->string('checksum', 64);
                $table->string('upload_status', 24)->default('uploaded');
                $table->timestamps();

                $table->unique(['recording_id', 'sequence']);
                $table->index(['recording_id', 'segment_index', 'segment_sequence'], 'mrc_rec_seg_seq_idx');
            });
        }

        if (! Schema::hasTable('meeting_transcripts')) {
            Schema::create('meeting_transcripts', function (Blueprint $table) {
                $table->id();
                $table->foreignId('recording_id')->constrained('meeting_recordings')->cascadeOnDelete();
                $table->unsignedInteger('sequence');
                $table->unsignedInteger('segment_index')->default(0);
                $table->unsignedBigInteger('start_time_ms');
                $table->unsignedBigInteger('end_time_ms');
                $table->longText('text');
                $table->longText('original_text')->nullable();
                $table->string('language', 32)->nullable();
                $table->string('speaker_label', 64)->nullable();
                $table->decimal('confidence', 5, 4)->nullable();
                $table->boolean('is_edited')->default(false);
                $table->timestamps();

                $table->unique(['recording_id', 'sequence']);
                $table->index(['recording_id', 'start_time_ms']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('meeting_transcripts');
        Schema::dropIfExists('meeting_recording_chunks');
        Schema::dropIfExists('meeting_recordings');
    }
};
