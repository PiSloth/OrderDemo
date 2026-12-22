<?php

namespace Tests\Feature\AI;

use App\AI\Exceptions\AIProviderException;
use App\AI\Services\AIUsageService;
use App\AI\Transcription\Contracts\TranscriptionProvider;
use App\AI\Transcription\DTOs\TranscriptionRequest;
use App\AI\Transcription\DTOs\TranscriptionResult;
use App\AI\Transcription\DTOs\TranscriptSegmentData;
use App\Jobs\TranscribeMeetingSegmentJob;
use App\Models\AI\AIUsageLog;
use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingTranscript;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Queue;
use Mockery;
use Tests\TestCase;

class TranscribeMeetingSegmentJobTest extends TestCase
{
    use DatabaseTransactions;

    private function createUser(): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

        return User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'suspended' => false,
        ]);
    }

    public function test_job_persists_burmese_english_segments_chains_next_segment_and_logs_usage(): void
    {
        Queue::fake();
        $user = $this->createUser();

        $recording = MeetingRecording::create([
            'title' => 'Mixed Language Sync',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'audio_segments' => [
                ['index' => 0, 'path' => 'recordings/a/segments/segment_0000.webm', 'start_ms' => 0, 'mime_type' => 'audio/webm', 'transcribed' => false],
                ['index' => 1, 'path' => 'recordings/a/segments/segment_0001.webm', 'start_ms' => 600000, 'mime_type' => 'audio/webm', 'transcribed' => false],
            ],
            'transcription_provider' => 'gemini',
            'transcription_model' => 'gemini-2.5-flash',
            'transcription_status' => MeetingRecording::TRANSCRIPTION_QUEUED,
            'total_segments' => 2,
            'transcribed_segments' => 0,
        ]);

        $provider = Mockery::mock(TranscriptionProvider::class);
        $provider->shouldReceive('name')->andReturn('gemini');
        $provider->shouldReceive('transcribe')
            ->once()
            ->withArgs(fn (TranscriptionRequest $req) => $req->segmentIndex === 0 && $req->segmentOffsetMs === 0)
            ->andReturn(new TranscriptionResult(
                segments: [
                    new TranscriptSegmentData(1000, 4500, 'ဒီနေ့ sprint review စမယ်', 'my-en', 'Speaker 1', 0.96),
                    new TranscriptSegmentData(5000, 8000, 'API latency is under 200ms.', 'en', 'Speaker 2', 0.98),
                ],
                provider: 'gemini',
                model: 'gemini-2.5-flash',
                providerResponseId: 'resp_seg_0',
                inputTokens: 19200,
                outputTokens: 120,
                latencyMs: 3200,
            ));

        $job0 = new TranscribeMeetingSegmentJob($recording->id, 0);
        $job0->handle($provider, app(AIUsageService::class));

        $recording->refresh();
        $this->assertSame(1, $recording->transcribed_segments);
        $this->assertSame(MeetingRecording::TRANSCRIPTION_PROCESSING, $recording->transcription_status);
        $this->assertTrue($recording->audio_segments[0]['transcribed']);
        $this->assertFalse($recording->audio_segments[1]['transcribed']);

        $this->assertDatabaseHas('meeting_transcripts', [
            'recording_id' => $recording->id,
            'sequence' => 1,
            'text' => 'ဒီနေ့ sprint review စမယ်',
            'language' => 'my-en',
            'speaker_label' => 'Speaker 1',
        ]);

        $this->assertDatabaseHas('ai_usage_logs', [
            'meeting_recording_id' => $recording->id,
            'provider' => 'gemini',
            'model' => 'gemini-2.5-flash',
            'input_tokens' => 19200,
            'output_tokens' => 120,
            'request_status' => AIUsageLog::STATUS_SUCCEEDED,
        ]);

        Queue::assertPushed(TranscribeMeetingSegmentJob::class, function (TranscribeMeetingSegmentJob $job) use ($recording) {
            return $job->recordingId === $recording->id && $job->segmentIndex === 1;
        });

        // Now run segment 1 and verify completion + offset sequence numbering
        $provider2 = Mockery::mock(TranscriptionProvider::class);
        $provider2->shouldReceive('name')->andReturn('gemini');
        $provider2->shouldReceive('transcribe')
            ->once()
            ->withArgs(fn (TranscriptionRequest $req) => $req->segmentIndex === 1 && $req->segmentOffsetMs === 600000)
            ->andReturn(new TranscriptionResult(
                segments: [
                    new TranscriptSegmentData(602000, 606000, 'Deploy [unclear] နောက်အပတ် လုပ်မယ်', 'my-en', 'Speaker 1', 0.85),
                ],
                provider: 'gemini',
                model: 'gemini-2.5-flash',
                providerResponseId: 'resp_seg_1',
                inputTokens: 9600,
                outputTokens: 60,
                latencyMs: 2100,
            ));

        $job1 = new TranscribeMeetingSegmentJob($recording->id, 1);
        $job1->handle($provider2, app(AIUsageService::class));

        $recording->refresh();
        $this->assertSame(MeetingRecording::TRANSCRIPTION_COMPLETED, $recording->transcription_status);
        $this->assertSame(2, $recording->transcribed_segments);
        $this->assertNotNull($recording->completed_at);
        $this->assertSame(3, MeetingTranscript::where('recording_id', $recording->id)->count());
        $this->assertDatabaseHas('meeting_transcripts', [
            'recording_id' => $recording->id,
            'sequence' => 3,
            'start_time_ms' => 602000,
        ]);
    }

    public function test_failed_hook_records_safe_error_message(): void
    {
        $user = $this->createUser();

        $recording = MeetingRecording::create([
            'title' => 'Failing Job Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'audio_segments' => [
                ['index' => 0, 'path' => 'recordings/b/segments/segment_0000.webm', 'start_ms' => 0, 'mime_type' => 'audio/webm', 'transcribed' => false],
            ],
            'transcription_status' => MeetingRecording::TRANSCRIPTION_PROCESSING,
            'total_segments' => 1,
        ]);

        $job = new TranscribeMeetingSegmentJob($recording->id, 0);
        $job->failed(AIProviderException::rateLimited());

        $recording->refresh();
        $this->assertSame(MeetingRecording::TRANSCRIPTION_FAILED, $recording->transcription_status);
        $this->assertStringContainsString('busy', (string) $recording->transcription_error);
    }

    public function test_non_retryable_model_not_available_fails_immediately(): void
    {
        $user = $this->createUser();

        $recording = MeetingRecording::create([
            'title' => 'Unavailable Model Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'audio_segments' => [
                ['index' => 0, 'path' => 'recordings/c/segments/segment_0000.webm', 'start_ms' => 0, 'mime_type' => 'audio/webm', 'transcribed' => false],
            ],
            'transcription_provider' => 'gemini',
            'transcription_model' => 'gemini-2.5-flash',
            'transcription_status' => MeetingRecording::TRANSCRIPTION_QUEUED,
            'total_segments' => 1,
        ]);

        $provider = Mockery::mock(TranscriptionProvider::class);
        $provider->shouldReceive('name')->andReturn('gemini');
        $provider->shouldReceive('transcribe')
            ->once()
            ->andThrow(AIProviderException::modelNotAvailable('gemini-2.5-flash'));

        $job = new TranscribeMeetingSegmentJob($recording->id, 0);
        $job->handle($provider, app(AIUsageService::class));

        $recording->refresh();
        $this->assertSame(MeetingRecording::TRANSCRIPTION_FAILED, $recording->transcription_status);
        $this->assertStringContainsString('gemini-2.5-flash', (string) $recording->transcription_error);
    }
}
