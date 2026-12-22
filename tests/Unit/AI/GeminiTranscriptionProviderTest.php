<?php

namespace Tests\Unit\AI;

use App\AI\Exceptions\AIProviderException;
use App\AI\Transcription\DTOs\TranscriptionRequest;
use App\AI\Transcription\Providers\GeminiTranscriptionProvider;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class GeminiTranscriptionProviderTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('meetings_private');
        Storage::disk('meetings_private')->put('recordings/r1/segments/segment_0000.webm', 'fake-webm-audio-data');

        config()->set('ai.transcription.enabled', true);
        config()->set('ai.transcription.model', 'gemini-2.5-flash');
        config()->set('ai.transcription.retry_times', 0);
        config()->set('ai.providers.gemini.api_key', 'AIza-secret-transcription-key');
        config()->set('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta');
    }

    public function test_uploads_audio_transcribes_with_offset_and_deletes_uploaded_file(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/upload/v1beta/files' => Http::response(
                '',
                200,
                ['X-Goog-Upload-URL' => 'https://upload.example.test/session-123']
            ),
            'https://upload.example.test/session-123' => Http::response([
                'file' => [
                    'name' => 'files/abc123',
                    'uri' => 'https://generativelanguage.googleapis.com/v1beta/files/abc123',
                    'mimeType' => 'audio/webm',
                    'state' => 'ACTIVE',
                ],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent' => Http::response([
                'responseId' => 'gem_transcribe_1',
                'modelVersion' => 'gemini-2.5-flash',
                'candidates' => [
                    [
                        'content' => [
                            'parts' => [
                                [
                                    'text' => json_encode([
                                        'segments' => [
                                            [
                                                'start_ms' => 2500,
                                                'end_ms' => 6200,
                                                'text' => 'ဒီနေ့ Order module ကို review လုပ်မယ်',
                                                'language' => 'my-en',
                                                'speaker_label' => 'Speaker 1',
                                                'confidence' => 0.94,
                                            ],
                                            [
                                                'start_ms' => 1000,
                                                'end_ms' => 2000,
                                                'text' => 'Good morning team.',
                                                'language' => 'en',
                                                'speaker_label' => 'Speaker 2',
                                                'confidence' => 0.99,
                                            ],
                                        ],
                                    ]),
                                ],
                            ],
                        ],
                    ],
                ],
                'usageMetadata' => [
                    'promptTokenCount' => 1500,
                    'candidatesTokenCount' => 85,
                ],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/files/abc123' => Http::response([], 200),
        ]);

        $provider = new GeminiTranscriptionProvider();
        $result = $provider->transcribe(new TranscriptionRequest(
            audioPath: 'recordings/r1/segments/segment_0000.webm',
            audioDisk: 'meetings_private',
            mimeType: 'audio/webm',
            model: 'gemini-2.5-flash',
            segmentIndex: 1,
            segmentOffsetMs: 600000,
            recordingId: 42,
        ));

        $this->assertSame('gemini', $result->provider);
        $this->assertSame('gemini-2.5-flash', $result->model);
        $this->assertSame(1500, $result->inputTokens);
        $this->assertSame(85, $result->outputTokens);
        $this->assertCount(2, $result->segments);

        // Segments must be chronologically sorted and offset by segmentOffsetMs (600000)
        $this->assertSame(601000, $result->segments[0]->startTimeMs);
        $this->assertSame('Good morning team.', $result->segments[0]->text);
        $this->assertSame(602500, $result->segments[1]->startTimeMs);
        $this->assertSame('ဒီနေ့ Order module ကို review လုပ်မယ်', $result->segments[1]->text);
        $this->assertSame('my-en', $result->segments[1]->language);

        // Verify strict no-translation system prompt & cleanup DELETE
        Http::assertSent(function (HttpClientRequest $req) {
            if (! str_contains($req->url(), ':generateContent')) {
                return false;
            }
            $sys = (string) data_get($req->data(), 'systemInstruction.parts.0.text', '');

            return str_contains($sys, 'NEVER translate')
                && str_contains($sys, '[unclear]')
                && $req['generationConfig']['temperature'] == 0.0;
        });

        Http::assertSent(fn (HttpClientRequest $req) => $req->method() === 'DELETE'
            && $req->url() === 'https://generativelanguage.googleapis.com/v1beta/files/abc123');
    }

    public function test_rate_limit_error_maps_safely_without_leaking_key_and_still_cleans_up_file(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/upload/v1beta/files' => Http::response(
                '',
                200,
                ['X-Goog-Upload-URL' => 'https://upload.example.test/session-999']
            ),
            'https://upload.example.test/session-999' => Http::response([
                'file' => [
                    'name' => 'files/cleanup999',
                    'uri' => 'https://generativelanguage.googleapis.com/v1beta/files/cleanup999',
                    'mimeType' => 'audio/webm',
                    'state' => 'ACTIVE',
                ],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent' => Http::response([
                'error' => [
                    'code' => 429,
                    'message' => 'Quota exceeded for AIza-secret-transcription-key',
                    'status' => 'RESOURCE_EXHAUSTED',
                ],
            ], 429),
            'https://generativelanguage.googleapis.com/v1beta/files/cleanup999' => Http::response([], 200),
        ]);

        $provider = new GeminiTranscriptionProvider();

        try {
            $provider->transcribe(new TranscriptionRequest(
                audioPath: 'recordings/r1/segments/segment_0000.webm',
                audioDisk: 'meetings_private',
                mimeType: 'audio/webm',
                model: 'gemini-2.5-flash',
            ));
            $this->fail('Expected AIProviderException to be thrown.');
        } catch (AIProviderException $e) {
            $this->assertSame(AIProviderException::CODE_RATE_LIMITED, $e->errorCode);
            $this->assertStringNotContainsString('AIza-secret-transcription-key', $e->safeMessage);
        }

        Http::assertSent(fn (HttpClientRequest $req) => $req->method() === 'DELETE'
            && $req->url() === 'https://generativelanguage.googleapis.com/v1beta/files/cleanup999');
    }

    public function test_malformed_json_response_throws_provider_unavailable(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/upload/v1beta/files' => Http::response(
                '',
                200,
                ['X-Goog-Upload-URL' => 'https://upload.example.test/session-bad']
            ),
            'https://upload.example.test/session-bad' => Http::response([
                'file' => [
                    'name' => 'files/bad1',
                    'uri' => 'https://generativelanguage.googleapis.com/v1beta/files/bad1',
                    'mimeType' => 'audio/webm',
                    'state' => 'ACTIVE',
                ],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent' => Http::response([
                'candidates' => [
                    [
                        'content' => [
                            'parts' => [
                                ['text' => 'not valid json at all'],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/files/bad1' => Http::response([], 200),
        ]);

        $provider = new GeminiTranscriptionProvider();

        $this->expectException(AIProviderException::class);
        $provider->transcribe(new TranscriptionRequest(
            audioPath: 'recordings/r1/segments/segment_0000.webm',
            audioDisk: 'meetings_private',
            mimeType: 'audio/webm',
            model: 'gemini-2.5-flash',
        ));
    }

    public function test_model_not_found_404_maps_to_model_not_available_and_cleans_up_file(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/upload/v1beta/files' => Http::response(
                '',
                200,
                ['X-Goog-Upload-URL' => 'https://upload.example.test/session-404']
            ),
            'https://upload.example.test/session-404' => Http::response([
                'file' => [
                    'name' => 'files/cleanup404',
                    'uri' => 'https://generativelanguage.googleapis.com/v1beta/files/cleanup404',
                    'mimeType' => 'audio/webm',
                    'state' => 'ACTIVE',
                ],
            ], 200),
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent' => Http::response([
                'error' => [
                    'code' => 404,
                    'message' => 'This model models/gemini-2.5-flash is no longer available to new users.',
                    'status' => 'NOT_FOUND',
                ],
            ], 404),
            'https://generativelanguage.googleapis.com/v1beta/files/cleanup404' => Http::response([], 200),
        ]);

        $provider = new GeminiTranscriptionProvider();

        try {
            $provider->transcribe(new TranscriptionRequest(
                audioPath: 'recordings/r1/segments/segment_0000.webm',
                audioDisk: 'meetings_private',
                mimeType: 'audio/webm',
                model: 'gemini-2.5-flash',
            ));
            $this->fail('Expected AIProviderException to be thrown.');
        } catch (AIProviderException $e) {
            $this->assertSame(AIProviderException::CODE_MODEL_NOT_AVAILABLE, $e->errorCode);
            $this->assertSame(404, $e->httpStatus);
            $this->assertStringContainsString('GEMINI_TRANSCRIPTION_MODEL', $e->safeMessage);
        }

        Http::assertSent(fn (HttpClientRequest $req) => $req->method() === 'DELETE'
            && $req->url() === 'https://generativelanguage.googleapis.com/v1beta/files/cleanup404');
    }
}
