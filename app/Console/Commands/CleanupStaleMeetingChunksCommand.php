<?php

namespace App\Console\Commands;

use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingRecordingChunk;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

class CleanupStaleMeetingChunksCommand extends Command
{
    protected $signature = 'meetings:cleanup-temp-chunks';

    protected $description = 'Delete temporary audio chunks left behind by abandoned non-finalized meeting recordings.';

    public function handle(): int
    {
        $hours = max(1, (int) config('ai.transcription.stale_temp_chunk_hours', 72));
        $cutoff = now()->subHours($hours);

        $staleRecordings = MeetingRecording::query()
            ->whereIn('status', [
                MeetingRecording::STATUS_RECORDING,
                MeetingRecording::STATUS_PAUSED,
                MeetingRecording::STATUS_INTERRUPTED,
                MeetingRecording::STATUS_FAILED,
            ])
            ->where('updated_at', '<', $cutoff)
            ->get();

        $cleanedCount = 0;

        foreach ($staleRecordings as $recording) {
            $diskName = $recording->audio_disk ?: (string) config('ai.transcription.storage_disk', 'meetings_private');
            Storage::disk($diskName)->deleteDirectory("recordings/{$recording->uuid}/chunks");

            $updated = MeetingRecordingChunk::query()
                ->where('recording_id', $recording->id)
                ->where('upload_status', '!=', MeetingRecordingChunk::STATUS_CLEANED)
                ->update(['upload_status' => MeetingRecordingChunk::STATUS_CLEANED]);

            if ($updated > 0) {
                $cleanedCount += $updated;
            }
        }

        $this->info("Cleaned {$cleanedCount} stale meeting chunk record(s) across {$staleRecordings->count()} recording(s).");

        return self::SUCCESS;
    }
}
