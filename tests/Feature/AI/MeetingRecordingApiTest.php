<?php

namespace Tests\Feature\AI;

use App\Jobs\TranscribeMeetingSegmentJob;
use App\Models\AI\MeetingRecording;
use App\Models\AI\MeetingRecordingChunk;
use App\Models\AI\MeetingTranscript;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class MeetingRecordingApiTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('meetings_private');
        config()->set('ai.transcription.storage_disk', 'meetings_private');
        config()->set('ai.transcription.enabled', true);
        config()->set('ai.transcription.provider', 'gemini');
        config()->set('ai.transcription.model', 'gemini-2.5-flash');
    }

    private function createUser(bool $withAiAccess = true, bool $superAdmin = false): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

        $user = User::factory()->create([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'suspended' => false,
        ]);

        if ($withAiAccess) {
            Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);
            $user->givePermissionTo('ai.access');
        }

        if ($superAdmin) {
            Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
            $user->assignRole('super_admin');
        }

        return $user;
    }

    private function makeAudioChunk(string $content, string $filename = 'chunk.webm'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($filename, $content);
    }

    public function test_unauthenticated_and_unauthorized_requests_are_rejected(): void
    {
        $this->postJson('/api/v1/ai/meetings', ['title' => 'Nope'])->assertUnauthorized();

        $noAccessUser = $this->createUser(withAiAccess: false);
        Sanctum::actingAs($noAccessUser);

        $this->getJson('/api/v1/ai/meetings')->assertForbidden();
        $this->postJson('/api/v1/ai/meetings', ['title' => 'Nope'])->assertForbidden();
    }

    public function test_user_can_create_recording_session(): void
    {
        $user = $this->createUser();
        Sanctum::actingAs($user);

        $response = $this->postJson('/api/v1/ai/meetings', [
            'title' => 'Weekly Sales Sync',
            'mime_type' => 'audio/webm;codecs=opus',
        ]);

        $response->assertCreated()
            ->assertJsonPath('data.title', 'Weekly Sales Sync')
            ->assertJsonPath('data.status', MeetingRecording::STATUS_RECORDING)
            ->assertJsonPath('data.mime_type', 'audio/webm')
            ->assertJsonPath('data.transcription_status', MeetingRecording::TRANSCRIPTION_PENDING)
            ->assertJsonMissingPath('data.audio_path')
            ->assertJsonMissingPath('data.audio_disk');

        $this->assertDatabaseHas('meeting_recordings', [
            'uuid' => $response->json('data.uuid'),
            'created_by' => $user->id,
            'title' => 'Weekly Sales Sync',
        ]);
    }

    public function test_cross_user_access_is_blocked_while_super_admin_is_allowed(): void
    {
        $owner = $this->createUser();
        $other = $this->createUser();
        $admin = $this->createUser(withAiAccess: true, superAdmin: true);

        $recording = MeetingRecording::create([
            'title' => 'Private Executive Meeting',
            'created_by' => $owner->id,
            'status' => MeetingRecording::STATUS_RECORDING,
            'audio_disk' => 'meetings_private',
        ]);

        $transcript = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 1,
            'segment_index' => 0,
            'start_time_ms' => 0,
            'end_time_ms' => 5000,
            'text' => 'Confidential note',
        ]);

        Sanctum::actingAs($other);
        $this->getJson("/api/v1/ai/meetings/{$recording->uuid}")->assertForbidden();
        $this->patchJson("/api/v1/ai/meetings/{$recording->uuid}", ['title' => 'Hacked'])->assertForbidden();
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/finalize", ['total_chunks' => 1])->assertForbidden();
        $this->patchJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/{$transcript->id}", ['text' => 'Changed'])->assertForbidden();
        $this->get("/api/v1/ai/meetings/{$recording->uuid}/export/txt")->assertForbidden();
        $this->deleteJson("/api/v1/ai/meetings/{$recording->uuid}")->assertForbidden();

        $chunkFile = $this->makeAudioChunk('audio-data');
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/chunks", [
            'chunk' => $chunkFile,
            'sequence' => 1,
            'mime_type' => 'audio/webm',
        ])->assertForbidden();

        Sanctum::actingAs($admin);
        $this->getJson("/api/v1/ai/meetings/{$recording->uuid}")->assertOk();
    }

    public function test_chunk_upload_and_duplicate_rejection_with_checksum(): void
    {
        Queue::fake();
        $user = $this->createUser();
        Sanctum::actingAs($user);

        $recording = MeetingRecording::create([
            'title' => 'Chunk Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_RECORDING,
            'audio_disk' => 'meetings_private',
        ]);

        $payloadA = 'chunk-one-bytes-12345';
        $checksumA = hash('sha256', $payloadA);

        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/chunks", [
            'chunk' => $this->makeAudioChunk($payloadA),
            'sequence' => 1,
            'segment_index' => 0,
            'segment_sequence' => 1,
            'segment_start_ms' => 0,
            'duration_ms' => 15000,
            'checksum' => $checksumA,
            'mime_type' => 'audio/webm',
        ])->assertCreated()
            ->assertJsonPath('data.sequence', 1)
            ->assertJsonPath('data.uploaded_chunks', 1);

        // Duplicate with same checksum
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/chunks", [
            'chunk' => $this->makeAudioChunk($payloadA),
            'sequence' => 1,
            'checksum' => $checksumA,
            'mime_type' => 'audio/webm',
        ])->assertStatus(409)
            ->assertJsonPath('error_code', 'duplicate_chunk')
            ->assertJsonPath('checksum_matches', true);

        // Duplicate with different checksum
        $payloadB = 'different-bytes-99999';
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/chunks", [
            'chunk' => $this->makeAudioChunk($payloadB),
            'sequence' => 1,
            'checksum' => hash('sha256', $payloadB),
            'mime_type' => 'audio/webm',
        ])->assertStatus(409)
            ->assertJsonPath('error_code', 'duplicate_chunk')
            ->assertJsonPath('checksum_matches', false);

        // Transcription must NOT start until finalize
        Queue::assertNothingPushed();
    }

    public function test_finalize_rejects_missing_chunks_without_dispatching_job(): void
    {
        Queue::fake();
        $user = $this->createUser();
        Sanctum::actingAs($user);

        $recording = MeetingRecording::create([
            'title' => 'Missing Chunk Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_RECORDING,
            'audio_disk' => 'meetings_private',
        ]);

        // Upload sequences 1 and 3 only (missing 2)
        foreach ([1, 3] as $seq) {
            $data = "audio-part-{$seq}";
            $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/chunks", [
                'chunk' => $this->makeAudioChunk($data),
                'sequence' => $seq,
                'segment_index' => 0,
                'segment_sequence' => $seq,
                'checksum' => hash('sha256', $data),
                'mime_type' => 'audio/webm',
            ])->assertCreated();
        }

        $res = $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/finalize", [
            'total_chunks' => 3,
            'duration_seconds' => 45,
        ]);

        $res->assertStatus(422)
            ->assertJsonPath('error_code', 'incomplete_chunks')
            ->assertJsonPath('missing_sequences', [2]);

        Queue::assertNothingPushed();
    }

    public function test_out_of_order_chunks_assemble_in_order_clean_temp_files_and_dispatch_job(): void
    {
        Queue::fake();
        $user = $this->createUser();
        Sanctum::actingAs($user);

        $recording = MeetingRecording::create([
            'title' => 'Multi Segment Order Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_RECORDING,
            'audio_disk' => 'meetings_private',
        ]);

        // Upload out of order across 2 segments: seq 2, seq 1, seq 3
        $uploads = [
            ['seq' => 2, 'seg' => 0, 'sseq' => 2, 'start' => 0, 'data' => 'BBB-'],
            ['seq' => 1, 'seg' => 0, 'sseq' => 1, 'start' => 0, 'data' => 'AAA-'],
            ['seq' => 3, 'seg' => 1, 'sseq' => 1, 'start' => 600000, 'data' => 'CCC'],
        ];

        foreach ($uploads as $u) {
            $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/chunks", [
                'chunk' => $this->makeAudioChunk($u['data']),
                'sequence' => $u['seq'],
                'segment_index' => $u['seg'],
                'segment_sequence' => $u['sseq'],
                'segment_start_ms' => $u['start'],
                'duration_ms' => 15000,
                'checksum' => hash('sha256', $u['data']),
                'mime_type' => 'audio/webm',
            ])->assertCreated();
        }

        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/finalize", [
            'total_chunks' => 3,
            'duration_seconds' => 615,
            'mime_type' => 'audio/webm',
        ])->assertOk()
            ->assertJsonPath('data.status', MeetingRecording::STATUS_FINALIZED)
            ->assertJsonPath('data.transcription_status', MeetingRecording::TRANSCRIPTION_QUEUED)
            ->assertJsonPath('data.total_segments', 2);

        $recording->refresh();
        $segments = $recording->audio_segments;
        $this->assertCount(2, $segments);

        // Verify exact ordered byte assembly
        $this->assertSame('AAA-BBB-', Storage::disk('meetings_private')->get($segments[0]['path']));
        $this->assertSame('CCC', Storage::disk('meetings_private')->get($segments[1]['path']));

        // Verify temporary chunk files are purged
        $this->assertEmpty(Storage::disk('meetings_private')->files("recordings/{$recording->uuid}/chunks"));
        $this->assertSame(
            0,
            MeetingRecordingChunk::where('recording_id', $recording->id)
                ->where('upload_status', '!=', MeetingRecordingChunk::STATUS_CLEANED)
                ->count()
        );

        // Verify queue job dispatched for segment 0
        Queue::assertPushed(TranscribeMeetingSegmentJob::class, function (TranscribeMeetingSegmentJob $job) use ($recording) {
            return $job->recordingId === $recording->id && $job->segmentIndex === 0;
        });
    }

    public function test_owner_can_edit_transcript_export_txt_retry_and_delete(): void
    {
        Queue::fake();
        $user = $this->createUser();
        Sanctum::actingAs($user);

        $segPath = 'recordings/test-uuid/segments/segment_0000.webm';
        Storage::disk('meetings_private')->put($segPath, 'audio-bytes');

        $recording = MeetingRecording::create([
            'uuid' => '11111111-2222-3333-4444-555555555555',
            'title' => 'Sprint Review Meeting',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'duration_seconds' => 125,
            'audio_disk' => 'meetings_private',
            'audio_path' => $segPath,
            'audio_segments' => [
                ['index' => 0, 'path' => $segPath, 'start_ms' => 0, 'mime_type' => 'audio/webm', 'transcribed' => false],
            ],
            'transcription_status' => MeetingRecording::TRANSCRIPTION_FAILED,
            'transcription_error' => 'Temporary outage',
            'total_segments' => 1,
        ]);

        $transcript = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 1,
            'segment_index' => 0,
            'start_time_ms' => 65000,
            'end_time_ms' => 70000,
            'text' => 'ဒီနေ့ API latency ကို check လုပ်မယ်',
            'language' => 'my-en',
            'speaker_label' => 'Speaker 1',
        ]);

        // Edit transcript & preserve original_text
        $this->patchJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/{$transcript->id}", [
            'text' => 'ဒီနေ့ API latency ကို review လုပ်မယ်',
        ])->assertOk()
            ->assertJsonPath('data.is_edited', true)
            ->assertJsonPath('data.text', 'ဒီနေ့ API latency ကို review လုပ်မယ်');

        $transcript->refresh();
        $this->assertSame('ဒီနေ့ API latency ကို check လုပ်မယ်', $transcript->original_text);

        // Export TXT (corrected, original, both)
        $export = $this->get("/api/v1/ai/meetings/{$recording->uuid}/export/txt");
        $export->assertOk();
        $this->assertStringContainsString('Sprint Review Meeting', $export->getContent());
        $this->assertStringContainsString('[00:01:05-00:01:10] Speaker 1: ဒီနေ့ API latency ကို review လုပ်မယ်', $export->getContent());

        $exportRaw = $this->get("/api/v1/ai/meetings/{$recording->uuid}/export/txt?layer=original");
        $exportRaw->assertOk();
        $this->assertStringContainsString('ဒီနေ့ API latency ကို check လုပ်မယ်', $exportRaw->getContent());

        $exportBoth = $this->get("/api/v1/ai/meetings/{$recording->uuid}/export/txt?layer=both");
        $exportBoth->assertOk();
        $this->assertStringContainsString('[Corrected] ဒီနေ့ API latency ကို review လုပ်မယ်', $exportBoth->getContent());
        $this->assertStringContainsString('[Raw STT] ဒီနေ့ API latency ကို check လုပ်မယ်', $exportBoth->getContent());

        // Retry failed transcription
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/retry-transcription")
            ->assertStatus(202)
            ->assertJsonPath('data.transcription_status', MeetingRecording::TRANSCRIPTION_QUEUED);

        Queue::assertPushed(TranscribeMeetingSegmentJob::class, function (TranscribeMeetingSegmentJob $job) use ($recording) {
            return $job->recordingId === $recording->id && $job->segmentIndex === 0;
        });

        // Delete recording & private files
        $this->deleteJson("/api/v1/ai/meetings/{$recording->uuid}")->assertNoContent();
        $this->assertDatabaseMissing('meeting_recordings', ['id' => $recording->id]);
    }

    public function test_show_endpoints_return_transcripts_as_plain_array_not_wrapped_object(): void
    {
        $user = $this->createUser();

        $recording = MeetingRecording::create([
            'title' => 'Array Serialization Check',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'transcription_status' => MeetingRecording::TRANSCRIPTION_COMPLETED,
            'total_segments' => 1,
            'transcribed_segments' => 1,
        ]);

        MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 1,
            'segment_index' => 0,
            'start_time_ms' => 1000,
            'end_time_ms' => 3000,
            'text' => 'Hello မင်္ဂလာပါ',
            'language' => 'my-en',
            'speaker_label' => 'Speaker 1',
        ]);

        Sanctum::actingAs($user);
        $apiRes = $this->getJson("/api/v1/ai/meetings/{$recording->uuid}")->assertOk();
        $this->assertTrue(array_is_list($apiRes->json('data.transcripts')));
        $this->assertSame('Hello မင်္ဂလာပါ', $apiRes->json('data.transcripts.0.text'));

        $this->actingAs($user)
            ->get("/ai/meetings/{$recording->uuid}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('AI/Meetings/Show')
                ->where('recording.transcripts', function ($transcripts) {
                    $items = $transcripts instanceof \Illuminate\Support\Collection ? $transcripts->all() : $transcripts;

                    return is_array($items)
                        && array_is_list($items)
                        && count($items) === 1
                        && ($items[0]['text'] ?? null) === 'Hello မင်္ဂလာပါ';
                })
            );
    }

    public function test_private_audio_streaming_supports_http_range_and_enforces_authorization(): void
    {
        $owner = $this->createUser();
        $other = $this->createUser();

        $segPath = 'recordings/stream-uuid/segments/segment_0000.webm';
        $audioContent = '0123456789ABCDEF';
        Storage::disk('meetings_private')->put($segPath, $audioContent);

        $recording = MeetingRecording::create([
            'uuid' => '22222222-3333-4444-5555-666666666666',
            'title' => 'Audio Range Test',
            'created_by' => $owner->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'audio_path' => $segPath,
            'audio_segments' => [
                ['index' => 0, 'path' => $segPath, 'start_ms' => 0, 'duration_ms' => 8000, 'mime_type' => 'audio/webm', 'transcribed' => true],
            ],
            'mime_type' => 'audio/webm',
            'file_size' => strlen($audioContent),
            'transcription_status' => MeetingRecording::TRANSCRIPTION_COMPLETED,
            'total_segments' => 1,
            'transcribed_segments' => 1,
        ]);

        // Cross-user forbidden
        Sanctum::actingAs($other);
        $this->get("/api/v1/ai/meetings/{$recording->uuid}/audio/0")->assertForbidden();

        // Owner full stream (200)
        Sanctum::actingAs($owner);
        $full = $this->get("/api/v1/ai/meetings/{$recording->uuid}/audio/0");
        $full->assertOk();
        $this->assertSame('bytes', $full->headers->get('Accept-Ranges'));
        $this->assertStringContainsString('private', (string) $full->headers->get('Cache-Control'));
        $this->assertStringContainsString('no-store', (string) $full->headers->get('Cache-Control'));
        $this->assertSame($audioContent, $full->streamedContent());

        // Range request (206 Partial Content)
        $partial = $this->get("/api/v1/ai/meetings/{$recording->uuid}/audio/0", [
            'Range' => 'bytes=2-6',
        ]);
        $partial->assertStatus(206);
        $this->assertSame('bytes 2-6/16', $partial->headers->get('Content-Range'));
        $this->assertSame('5', $partial->headers->get('Content-Length'));
        $this->assertSame('23456', $partial->streamedContent());

        // Invalid range (416)
        $this->get("/api/v1/ai/meetings/{$recording->uuid}/audio/0", [
            'Range' => 'bytes=50-60',
        ])->assertStatus(416);

        // API detail exposes safe playback URL, never internal disk/path
        $detail = $this->getJson("/api/v1/ai/meetings/{$recording->uuid}")->assertOk();
        $this->assertSame(
            "/api/v1/ai/meetings/{$recording->uuid}/audio/0",
            $detail->json('data.audio_playback_segments.0.url')
        );
        $detail->assertJsonMissingPath('data.audio_path');
    }

    public function test_two_layer_editing_ai_correction_split_and_merge_preserve_raw_stt_and_timestamps(): void
    {
        config()->set('ai.default_provider', 'gemini');
        config()->set('ai.providers.gemini.api_key', 'AIza-test-correction-key');
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
        config()->set('ai.providers.gemini.retry_times', 0);
        config()->set('ai.transcription.model', 'gemini-3.5-flash-lite');

        $user = $this->createUser();
        Sanctum::actingAs($user);

        $recording = MeetingRecording::create([
            'title' => 'Two Layer Review Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'transcription_status' => MeetingRecording::TRANSCRIPTION_COMPLETED,
            'total_segments' => 1,
            'transcribed_segments' => 1,
        ]);

        $seg = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 1,
            'segment_index' => 0,
            'start_time_ms' => 0,
            'end_time_ms' => 10000,
            'original_text' => 'မင်္ဂလာ ပါ လေယာထားသည့် ဘက်ချက် များ',
            'text' => 'မင်္ဂလာ ပါ လေယာထားသည့် ဘက်ချက် များ',
            'language' => 'my-en',
            'review_status' => MeetingTranscript::REVIEW_NOT_REVIEWED,
        ]);

        // 1. AI-assisted correction keeps original_text immutable and flags uncertain terms
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent' => Http::response([
                'modelVersion' => 'gemini-3.5-flash-lite',
                'candidates' => [[
                    'content' => [
                        'parts' => [[
                            'text' => json_encode([
                                'corrections' => [[
                                    'id' => $seg->id,
                                    'corrected_text' => 'မင်္ဂလာပါ။ လျာထားသည့် Budget များ',
                                    'needs_review' => true,
                                    'uncertain_terms' => [[
                                        'original' => 'ဘက်ချက်',
                                        'suggestion' => 'Budget',
                                        'reason' => 'Homophone ASR candidate; verify against audio.',
                                    ]],
                                ]],
                            ]),
                        ]],
                    ],
                ]],
                'usageMetadata' => ['promptTokenCount' => 120, 'candidatesTokenCount' => 45],
            ], 200),
        ]);

        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/ai-correct", [
            'transcript_ids' => [$seg->id],
        ])->assertOk()
            ->assertJsonPath('data.0.original_text', 'မင်္ဂလာ ပါ လေယာထားသည့် ဘက်ချက် များ')
            ->assertJsonPath('data.0.corrected_text', 'မင်္ဂလာပါ။ လျာထားသည့် Budget များ')
            ->assertJsonPath('data.0.review_status', MeetingTranscript::REVIEW_NEEDS_REVIEW)
            ->assertJsonPath('data.0.uncertain_terms.0.original', 'ဘက်ချက်');

        $this->assertDatabaseHas('ai_usage_logs', [
            'meeting_recording_id' => $recording->id,
            'provider' => 'gemini',
            'model' => 'gemini-3.5-flash-lite',
            'input_tokens' => 120,
        ]);

        // 2. Human review marks reviewed & keeps original_text + timestamps unchanged
        $this->patchJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/{$seg->id}", [
            'corrected_text' => 'မင်္ဂလာပါ။ လျာထားသည့် Budget များအား',
            'review_status' => MeetingTranscript::REVIEW_REVIEWED,
        ])->assertOk()
            ->assertJsonPath('data.review_status', MeetingTranscript::REVIEW_REVIEWED)
            ->assertJsonPath('data.original_text', 'မင်္ဂလာ ပါ လေယာထားသည့် ဘက်ချက် များ')
            ->assertJsonPath('data.start_time_ms', 0)
            ->assertJsonPath('data.end_time_ms', 10000);

        // 3. Reset to original restores cleanly
        $this->patchJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/{$seg->id}", [
            'reset_to_original' => true,
        ])->assertOk()
            ->assertJsonPath('data.corrected_text', null)
            ->assertJsonPath('data.text', 'မင်္ဂလာ ပါ လေယာထားသည့် ဘက်ချက် များ')
            ->assertJsonPath('data.is_edited', false)
            ->assertJsonPath('data.review_status', MeetingTranscript::REVIEW_NOT_REVIEWED);

        // 4. Split segment at 4000ms
        $splitRes = $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/{$seg->id}/split", [
            'split_time_ms' => 4000,
            'first_text' => 'မင်္ဂလာပါ။',
            'second_text' => 'လျာထားသည့် Budget များ',
        ])->assertOk();

        $splitList = $splitRes->json('data');
        $this->assertCount(2, $splitList);
        $this->assertSame(0, $splitList[0]['start_time_ms']);
        $this->assertSame(4000, $splitList[0]['end_time_ms']);
        $this->assertSame(4000, $splitList[1]['start_time_ms']);
        $this->assertSame(10000, $splitList[1]['end_time_ms']);

        // 5. Merge the 2 split segments back together
        $mergeRes = $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/merge", [
            'transcript_ids' => [$splitList[0]['id'], $splitList[1]['id']],
        ])->assertOk();

        $mergedList = $mergeRes->json('data');
        $this->assertCount(1, $mergedList);
        $this->assertSame(0, $mergedList[0]['start_time_ms']);
        $this->assertSame(10000, $mergedList[0]['end_time_ms']);
        $this->assertSame('မင်္ဂလာပါ။ လျာထားသည့် Budget များ', $mergedList[0]['corrected_text']);
    }

    public function test_user_can_continue_recording_in_same_conversation_and_append_segments_without_overwriting_existing_transcripts(): void
    {
        Queue::fake();
        $user = $this->createUser();
        Sanctum::actingAs($user);

        // Create & finalize Take 1 (chunks 1 and 2, segment 0)
        $createRes = $this->postJson('/api/v1/ai/meetings', [
            'title' => 'Continuous Operations Sync',
            'mime_type' => 'audio/webm',
        ])->assertCreated();

        $uuid = $createRes->json('data.uuid');
        $recording = MeetingRecording::where('uuid', $uuid)->firstOrFail();

        foreach ([1, 2] as $seq) {
            $data = "take1-part-{$seq}";
            $this->postJson("/api/v1/ai/meetings/{$uuid}/chunks", [
                'chunk' => $this->makeAudioChunk($data),
                'sequence' => $seq,
                'segment_index' => 0,
                'segment_sequence' => $seq,
                'segment_start_ms' => 0,
                'duration_ms' => 6000,
                'checksum' => hash('sha256', $data),
                'mime_type' => 'audio/webm',
            ])->assertCreated();
        }

        $this->postJson("/api/v1/ai/meetings/{$uuid}/finalize", [
            'total_chunks' => 2,
            'duration_seconds' => 12,
            'mime_type' => 'audio/webm',
        ])->assertOk();

        // Simulate Take 1 already transcribed & reviewed
        $recording->refresh();
        $segments = $recording->audio_segments;
        $segments[0]['transcribed'] = true;
        $recording->update([
            'audio_segments' => $segments,
            'transcribed_segments' => 1,
            'transcription_status' => MeetingRecording::TRANSCRIPTION_COMPLETED,
        ]);

        MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 1,
            'segment_index' => 0,
            'start_time_ms' => 0,
            'end_time_ms' => 12000,
            'original_text' => 'Take 1 raw STT',
            'corrected_text' => 'Take 1 reviewed text',
            'text' => 'Take 1 reviewed text',
            'review_status' => MeetingTranscript::REVIEW_REVIEWED,
        ]);

        Queue::fake();

        // Continue recording in the SAME conversation
        $contRes = $this->postJson("/api/v1/ai/meetings/{$uuid}/continue")->assertOk();
        $this->assertSame(3, $contRes->json('append.next_sequence'));
        $this->assertSame(1, $contRes->json('append.next_segment_index'));
        $this->assertGreaterThanOrEqual(12000, $contRes->json('append.base_duration_ms'));

        // Upload Take 2 chunk (sequence 3, segment_index 1)
        $take2Data = 'take2-audio-bytes';
        $this->postJson("/api/v1/ai/meetings/{$uuid}/chunks", [
            'chunk' => $this->makeAudioChunk($take2Data),
            'sequence' => 3,
            'segment_index' => 1,
            'segment_sequence' => 1,
            'segment_start_ms' => 12000,
            'duration_ms' => 8000,
            'checksum' => hash('sha256', $take2Data),
            'mime_type' => 'audio/webm',
        ])->assertCreated();

        // Finalize Take 2 only (start_sequence=3, total_chunks=3)
        $this->postJson("/api/v1/ai/meetings/{$uuid}/finalize", [
            'start_sequence' => 3,
            'total_chunks' => 3,
            'duration_seconds' => 20,
            'mime_type' => 'audio/webm',
        ])->assertOk()
            ->assertJsonPath('data.title', 'Continuous Operations Sync')
            ->assertJsonPath('data.total_segments', 2)
            ->assertJsonPath('data.transcribed_segments', 1);

        $recording->refresh();
        $this->assertTrue($recording->audio_segments[0]['transcribed']);
        $this->assertFalse($recording->audio_segments[1]['transcribed']);

        // Existing reviewed transcript stays completely untouched
        $this->assertDatabaseHas('meeting_transcripts', [
            'recording_id' => $recording->id,
            'sequence' => 1,
            'corrected_text' => 'Take 1 reviewed text',
            'review_status' => MeetingTranscript::REVIEW_REVIEWED,
        ]);

        // Job dispatched specifically for new segment index 1
        Queue::assertPushed(TranscribeMeetingSegmentJob::class, function (TranscribeMeetingSegmentJob $job) use ($recording) {
            return $job->recordingId === $recording->id && $job->segmentIndex === 1;
        });
    }

    public function test_multi_select_merge_supports_three_or_more_contiguous_segments_and_rejects_gaps_or_cross_audio_segments(): void
    {
        $user = $this->createUser();
        Sanctum::actingAs($user);

        $recording = MeetingRecording::create([
            'title' => 'Multi Select Merge Test',
            'created_by' => $user->id,
            'status' => MeetingRecording::STATUS_FINALIZED,
            'audio_disk' => 'meetings_private',
            'transcription_status' => MeetingRecording::TRANSCRIPTION_COMPLETED,
            'total_segments' => 2,
            'transcribed_segments' => 2,
        ]);

        $seg1 = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 1,
            'segment_index' => 0,
            'start_time_ms' => 0,
            'end_time_ms' => 2000,
            'original_text' => 'Raw one',
            'corrected_text' => 'One',
            'text' => 'One',
            'review_status' => MeetingTranscript::REVIEW_REVIEWED,
        ]);
        $seg2 = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 2,
            'segment_index' => 0,
            'start_time_ms' => 2000,
            'end_time_ms' => 4500,
            'original_text' => 'Raw two',
            'corrected_text' => 'Two',
            'text' => 'Two',
            'uncertain_terms' => [['original' => 't2', 'suggestion' => 'Two', 'reason' => 'Unclear']],
            'review_status' => MeetingTranscript::REVIEW_NEEDS_REVIEW,
        ]);
        $seg3 = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 3,
            'segment_index' => 0,
            'start_time_ms' => 4500,
            'end_time_ms' => 7000,
            'original_text' => 'Raw three',
            'corrected_text' => 'Three',
            'text' => 'Three',
            'review_status' => MeetingTranscript::REVIEW_NOT_REVIEWED,
        ]);
        $seg4 = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 4,
            'segment_index' => 0,
            'start_time_ms' => 7000,
            'end_time_ms' => 10000,
            'original_text' => 'Raw four',
            'corrected_text' => 'Four',
            'text' => 'Four',
            'uncertain_terms' => [['original' => 'f4', 'suggestion' => 'Four', 'reason' => 'Noise']],
            'review_status' => MeetingTranscript::REVIEW_NEEDS_REVIEW,
        ]);
        $seg5 = MeetingTranscript::create([
            'recording_id' => $recording->id,
            'sequence' => 5,
            'segment_index' => 1,
            'start_time_ms' => 10000,
            'end_time_ms' => 13000,
            'original_text' => 'Raw five',
            'corrected_text' => 'Five',
            'text' => 'Five',
            'review_status' => MeetingTranscript::REVIEW_NOT_REVIEWED,
        ]);

        // Reject non-contiguous gap selection
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/merge", [
            'transcript_ids' => [$seg1->id, $seg3->id],
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['transcript_ids']);

        // Reject cross-audio-segment merge
        $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/merge", [
            'transcript_ids' => [$seg4->id, $seg5->id],
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['transcript_ids']);

        // Merge 3 contiguous segments (seg2, seg3, seg4)
        $res = $this->postJson("/api/v1/ai/meetings/{$recording->uuid}/transcripts/merge", [
            'transcript_ids' => [$seg4->id, $seg2->id, $seg3->id],
        ])->assertOk();

        $list = $res->json('data');
        $this->assertCount(3, $list);
        $this->assertSame([1, 2, 3], array_column($list, 'sequence'));

        // First and last remain untouched
        $this->assertSame('One', $list[0]['corrected_text']);
        $this->assertSame('Five', $list[2]['corrected_text']);
        $this->assertSame(1, $list[2]['segment_index']);

        // Merged segment preserves bounds, raw STT, reading text, and uncertain terms
        $merged = $list[1];
        $this->assertSame(2000, $merged['start_time_ms']);
        $this->assertSame(10000, $merged['end_time_ms']);
        $this->assertSame('Raw two Raw three Raw four', $merged['original_text']);
        $this->assertSame('Two Three Four', $merged['corrected_text']);
        $this->assertSame(MeetingTranscript::REVIEW_NEEDS_REVIEW, $merged['review_status']);
        $this->assertCount(2, $merged['uncertain_terms']);
    }
}
