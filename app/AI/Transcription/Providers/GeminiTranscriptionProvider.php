<?php

namespace App\AI\Transcription\Providers;

use App\AI\Exceptions\AIProviderException;
use App\AI\Providers\GeminiProvider;
use App\AI\Transcription\Contracts\TranscriptionProvider;
use App\AI\Transcription\DTOs\TranscriptionRequest;
use App\AI\Transcription\DTOs\TranscriptionResult;
use App\AI\Transcription\DTOs\TranscriptSegmentData;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

class GeminiTranscriptionProvider implements TranscriptionProvider
{
    public const SYSTEM_PROMPT = <<<'PROMPT'
You are a strict verbatim speech-to-text transcription engine.
Your ONLY task is to transcribe spoken audio faithfully into text with accurate timestamps.

MANDATORY RULES — NO EXCEPTIONS:
1. Perform speech-to-text ONLY. NEVER translate.
2. Preserve the original spoken language of every sentence and phrase.
3. Support natural Burmese (Myanmar) and English code-switching within the same conversation and even within the same sentence.
4. Burmese speech MUST remain in Burmese Unicode script. Do NOT romanize or translate Burmese into English.
5. English speech MUST remain in English. Do NOT translate English into Burmese.
6. Do NOT summarize, paraphrase, polish, correct grammar, omit filler words unnecessarily, or rewrite what was spoken.
7. Preserve technical terminology, product names, person names, numbers, dates, and abbreviations as accurately as possible.
8. Use automatic language detection per segment ("my" for Burmese, "en" for English, "my-en" for mixed Burmese-English, or another ISO code if spoken). Do NOT force the entire recording into one language.
9. If a word or phrase cannot be recognized confidently, write [unclear] instead of guessing or translating it.
10. Do NOT invent employee or real-person names. Use neutral labels such as "Speaker 1", "Speaker 2" only when distinct voices are clearly distinguishable; otherwise set speaker_label to null.
11. Return segment timestamps (start_ms and end_ms) relative to the start of this audio clip in milliseconds, strictly ordered chronologically.
12. Ignore pure silence or background noise without inventing text.
PROMPT;

    public const USER_PROMPT = 'Transcribe this meeting audio verbatim following all rules. Return JSON matching the required schema with start_ms, end_ms, text, language, speaker_label, and confidence for each spoken segment.';

    public function name(): string
    {
        return 'gemini';
    }

    public function transcribe(TranscriptionRequest $request): TranscriptionResult
    {
        $enabled = (bool) config('ai.transcription.enabled', true);
        if (! $enabled) {
            throw AIProviderException::notConfigured();
        }

        $geminiConfig = (array) config('ai.providers.gemini', []);
        $apiKey = (string) ($geminiConfig['api_key'] ?? '');
        if ($apiKey === '') {
            throw AIProviderException::notConfigured();
        }

        $baseUrl = rtrim((string) ($geminiConfig['base_url'] ?? 'https://generativelanguage.googleapis.com/v1beta'), '/');
        $uploadUrl = $this->resolveUploadEndpoint($baseUrl);
        $model = trim($request->model) !== ''
            ? trim($request->model)
            : (string) config('ai.transcription.model', 'gemini-3.5-flash-lite');
        $timeout = max(30, $request->timeoutSeconds);
        $connectTimeout = max(5, (int) config('ai.transcription.connect_timeout', 20));
        $maxOutputTokens = max(1024, (int) config('ai.transcription.max_output_tokens', 32768));
        $retryTimes = max(0, (int) config('ai.transcription.retry_times', 2));
        $retrySleepMs = max(100, (int) config('ai.transcription.retry_sleep_ms', 1000));
        $requestId = $request->requestId ?: Str::uuid()->toString();
        $startedAt = microtime(true);

        $uploadedFileName = null;

        try {
            $uploaded = $this->uploadAudioFile(
                $request,
                $apiKey,
                $uploadUrl,
                $baseUrl,
                $connectTimeout,
                $timeout
            );
            $uploadedFileName = $uploaded['name'];
            $fileUri = $uploaded['uri'];
            $resolvedMime = $uploaded['mime_type'] ?: $request->mimeType;

            if (($uploaded['state'] ?? '') === 'PROCESSING') {
                $this->waitForFileActive($uploadedFileName, $apiKey, $baseUrl, $connectTimeout);
            }

            $response = $this->callGenerateContent(
                $request,
                $apiKey,
                $baseUrl,
                $model,
                $fileUri,
                $resolvedMime,
                $maxOutputTokens,
                $connectTimeout,
                $timeout,
                $retryTimes,
                $retrySleepMs
            );

            $data = $response->json();
            if (! is_array($data)) {
                throw AIProviderException::providerUnavailable();
            }

            return $this->parseTranscriptionResponse($data, $model, $request->segmentOffsetMs, $requestId, $startedAt);
        } finally {
            if ($uploadedFileName !== null && $uploadedFileName !== '') {
                $this->deleteUploadedFile($uploadedFileName, $apiKey, $baseUrl, $connectTimeout);
            }
        }
    }

    /**
     * @return array{name: string, uri: string, mime_type: string, state: string}
     */
    protected function uploadAudioFile(
        TranscriptionRequest $request,
        string $apiKey,
        string $uploadUrl,
        string $baseUrl,
        int $connectTimeout,
        int $timeout
    ): array {
        $disk = Storage::disk($request->audioDisk);
        if (! $disk->exists($request->audioPath)) {
            throw AIProviderException::invalidRequest();
        }

        $fileSize = (int) $disk->size($request->audioPath);
        if ($fileSize <= 0) {
            throw AIProviderException::invalidRequest();
        }

        $displayName = sprintf('meeting-%s-seg-%04d', $request->recordingId ?? 'rec', $request->segmentIndex);

        try {
            $startResponse = Http::withHeaders([
                'x-goog-api-key' => $apiKey,
                'X-Goog-Upload-Protocol' => 'resumable',
                'X-Goog-Upload-Command' => 'start',
                'X-Goog-Upload-Header-Content-Length' => (string) $fileSize,
                'X-Goog-Upload-Header-Content-Type' => $request->mimeType,
            ])
                ->acceptJson()
                ->asJson()
                ->connectTimeout($connectTimeout)
                ->timeout($timeout)
                ->post($uploadUrl, [
                    'file' => [
                        'display_name' => $displayName,
                    ],
                ]);
        } catch (ConnectionException $e) {
            Log::warning('Gemini Files API start upload timeout', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
            ]);
            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('Gemini Files API start upload failed', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
                'exception' => $e::class,
            ]);
            throw AIProviderException::providerUnavailable($e);
        }

        if ($startResponse->failed()) {
            throw $this->mapErrorResponse($startResponse, $request->model, $request->recordingId, $request->segmentIndex);
        }

        $sessionUploadUrl = (string) ($startResponse->header('x-goog-upload-url') ?: $startResponse->header('X-Goog-Upload-URL'));
        if ($sessionUploadUrl === '') {
            Log::error('Gemini Files API missing resumable upload URL', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
            ]);
            throw AIProviderException::providerUnavailable();
        }

        $stream = $disk->readStream($request->audioPath);
        if (! is_resource($stream)) {
            throw AIProviderException::providerUnavailable();
        }

        try {
            $uploadResponse = Http::withHeaders([
                'x-goog-api-key' => $apiKey,
                'X-Goog-Upload-Offset' => '0',
                'X-Goog-Upload-Command' => 'upload, finalize',
            ])
                ->connectTimeout($connectTimeout)
                ->timeout($timeout)
                ->withBody($stream, $request->mimeType)
                ->post($sessionUploadUrl);
        } catch (ConnectionException $e) {
            Log::warning('Gemini Files API audio stream upload timeout', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
            ]);
            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('Gemini Files API audio stream upload failed', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
                'exception' => $e::class,
            ]);
            throw AIProviderException::providerUnavailable($e);
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }

        if ($uploadResponse->failed()) {
            throw $this->mapErrorResponse($uploadResponse, $request->model, $request->recordingId, $request->segmentIndex);
        }

        $fileData = (array) ($uploadResponse->json('file') ?? $uploadResponse->json() ?? []);
        $name = (string) ($fileData['name'] ?? '');
        $uri = (string) ($fileData['uri'] ?? '');
        $mimeType = (string) ($fileData['mimeType'] ?? $request->mimeType);
        $state = (string) ($fileData['state'] ?? 'ACTIVE');

        if ($uri === '' || $name === '') {
            throw AIProviderException::providerUnavailable();
        }

        return [
            'name' => $name,
            'uri' => $uri,
            'mime_type' => $mimeType,
            'state' => $state,
        ];
    }

    protected function waitForFileActive(string $fileName, string $apiKey, string $baseUrl, int $connectTimeout): void
    {
        $maxAttempts = 15;
        $statusUrl = $baseUrl . '/' . ltrim($fileName, '/');

        for ($attempt = 0; $attempt < $maxAttempts; $attempt++) {
            sleep(2);

            try {
                $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
                    ->acceptJson()
                    ->connectTimeout($connectTimeout)
                    ->timeout(20)
                    ->get($statusUrl);
            } catch (Throwable $e) {
                throw AIProviderException::providerUnavailable($e);
            }

            if ($response->failed()) {
                throw $this->mapErrorResponse($response, 'files-api', null, null);
            }

            $state = (string) data_get($response->json(), 'state', 'ACTIVE');
            if ($state === 'ACTIVE') {
                return;
            }
            if ($state === 'FAILED') {
                throw AIProviderException::invalidRequest();
            }
        }

        throw AIProviderException::timeout();
    }

    protected function callGenerateContent(
        TranscriptionRequest $request,
        string $apiKey,
        string $baseUrl,
        string $model,
        string $fileUri,
        string $mimeType,
        int $maxOutputTokens,
        int $connectTimeout,
        int $timeout,
        int $retryTimes,
        int $retrySleepMs
    ): Response {
        $endpoint = "{$baseUrl}/models/" . rawurlencode($model) . ':generateContent';

        $schema = GeminiProvider::normalizeGeminiSchema([
            'type' => 'object',
            'properties' => [
                'segments' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'properties' => [
                            'start_ms' => ['type' => 'integer'],
                            'end_ms' => ['type' => 'integer'],
                            'text' => ['type' => 'string'],
                            'language' => ['type' => ['string', 'null']],
                            'speaker_label' => ['type' => ['string', 'null']],
                            'confidence' => ['type' => ['number', 'null']],
                        ],
                        'required' => ['start_ms', 'end_ms', 'text'],
                    ],
                ],
            ],
            'required' => ['segments'],
        ]);

        $payload = [
            'systemInstruction' => [
                'parts' => [
                    ['text' => self::SYSTEM_PROMPT],
                ],
            ],
            'contents' => [
                [
                    'role' => 'user',
                    'parts' => [
                        [
                            'file_data' => [
                                'mime_type' => $mimeType,
                                'file_uri' => $fileUri,
                            ],
                        ],
                        ['text' => self::USER_PROMPT],
                    ],
                ],
            ],
            'generationConfig' => [
                'temperature' => 0.0,
                'maxOutputTokens' => $maxOutputTokens,
                'responseMimeType' => 'application/json',
                'responseSchema' => $schema,
            ],
        ];

        try {
            $response = Http::withHeaders([
                'x-goog-api-key' => $apiKey,
            ])
                ->acceptJson()
                ->asJson()
                ->connectTimeout($connectTimeout)
                ->timeout($timeout)
                ->retry(
                    $retryTimes,
                    $retrySleepMs,
                    function (Throwable $exception, PendingRequest $pendingRequest): bool {
                        if ($exception instanceof ConnectionException) {
                            return true;
                        }

                        if ($exception instanceof RequestException && $exception->response) {
                            $status = $exception->response->status();

                            return $status === 429 || ($status >= 500 && $status < 600);
                        }

                        return false;
                    },
                    false
                )
                ->post($endpoint, $payload);
        } catch (ConnectionException $e) {
            Log::warning('Gemini transcription timeout', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
                'model' => $model,
            ]);
            throw AIProviderException::timeout($e);
        } catch (Throwable $e) {
            Log::error('Gemini transcription unexpected transport error', [
                'recording_id' => $request->recordingId,
                'segment_index' => $request->segmentIndex,
                'model' => $model,
                'exception' => $e::class,
            ]);
            throw AIProviderException::providerUnavailable($e);
        }

        if ($response->failed()) {
            throw $this->mapErrorResponse($response, $model, $request->recordingId, $request->segmentIndex);
        }

        return $response;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    protected function parseTranscriptionResponse(
        array $data,
        string $fallbackModel,
        int $segmentOffsetMs,
        string $requestId,
        float $startedAt
    ): TranscriptionResult {
        $parts = data_get($data, 'candidates.0.content.parts', []);
        $chunks = [];
        if (is_array($parts)) {
            foreach ($parts as $part) {
                if (is_array($part) && isset($part['text']) && is_string($part['text'])) {
                    $chunks[] = $part['text'];
                }
            }
        }

        $rawText = trim(implode('', $chunks));
        if ($rawText === '') {
            throw AIProviderException::providerUnavailable();
        }

        $decoded = json_decode($rawText, true);
        if (! is_array($decoded) || ! isset($decoded['segments']) || ! is_array($decoded['segments'])) {
            Log::warning('Gemini transcription returned invalid JSON structure', [
                'model' => $fallbackModel,
                'request_id' => $requestId,
            ]);
            throw AIProviderException::providerUnavailable();
        }

        $normalized = [];
        $order = 0;
        foreach ($decoded['segments'] as $rawSegment) {
            if (! is_array($rawSegment)) {
                continue;
            }

            $text = trim((string) ($rawSegment['text'] ?? ''));
            if ($text === '') {
                continue;
            }

            $startMs = max(0, (int) round((float) ($rawSegment['start_ms'] ?? 0)));
            $endMs = max($startMs, (int) round((float) ($rawSegment['end_ms'] ?? $startMs)));

            $language = isset($rawSegment['language']) && is_string($rawSegment['language'])
                ? trim($rawSegment['language'])
                : null;
            if ($language === '') {
                $language = null;
            } elseif ($language !== null) {
                $language = mb_substr($language, 0, 32);
            }

            $speaker = isset($rawSegment['speaker_label']) && is_string($rawSegment['speaker_label'])
                ? trim($rawSegment['speaker_label'])
                : null;
            if ($speaker === '') {
                $speaker = null;
            } elseif ($speaker !== null) {
                $speaker = mb_substr($speaker, 0, 64);
            }

            $confidence = null;
            if (isset($rawSegment['confidence']) && is_numeric($rawSegment['confidence'])) {
                $confidence = max(0.0, min(1.0, round((float) $rawSegment['confidence'], 4)));
            }

            $normalized[] = [
                'order' => $order++,
                'segment' => new TranscriptSegmentData(
                    startTimeMs: $segmentOffsetMs + $startMs,
                    endTimeMs: $segmentOffsetMs + $endMs,
                    text: $text,
                    language: $language,
                    speakerLabel: $speaker,
                    confidence: $confidence,
                ),
            ];
        }

        usort($normalized, static function (array $a, array $b): int {
            $cmp = $a['segment']->startTimeMs <=> $b['segment']->startTimeMs;

            return $cmp !== 0 ? $cmp : ($a['order'] <=> $b['order']);
        });

        $inputTokens = data_get($data, 'usageMetadata.promptTokenCount');
        $outputTokens = data_get($data, 'usageMetadata.candidatesTokenCount');

        return new TranscriptionResult(
            segments: array_map(static fn (array $item): TranscriptSegmentData => $item['segment'], $normalized),
            provider: $this->name(),
            model: (string) ($data['modelVersion'] ?? $fallbackModel),
            providerResponseId: isset($data['responseId']) ? (string) $data['responseId'] : null,
            inputTokens: is_numeric($inputTokens) ? (int) $inputTokens : null,
            outputTokens: is_numeric($outputTokens) ? (int) $outputTokens : null,
            latencyMs: (int) round((microtime(true) - $startedAt) * 1000),
            requestId: $requestId,
        );
    }

    protected function deleteUploadedFile(string $fileName, string $apiKey, string $baseUrl, int $connectTimeout): void
    {
        try {
            $deleteUrl = $baseUrl . '/' . ltrim($fileName, '/');
            $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
                ->connectTimeout($connectTimeout)
                ->timeout(20)
                ->delete($deleteUrl);

            if ($response->failed() && $response->status() !== 404) {
                Log::warning('Gemini Files API cleanup returned non-success status', [
                    'http_status' => $response->status(),
                ]);
            }
        } catch (Throwable $e) {
            Log::warning('Gemini Files API cleanup exception', [
                'exception' => $e::class,
            ]);
        }
    }

    protected function mapErrorResponse(Response $response, string $model, ?int $recordingId, ?int $segmentIndex): AIProviderException
    {
        $status = $response->status();
        $errorStatus = (string) data_get($response->json(), 'error.status', '');

        Log::warning('Gemini transcription API returned error status', [
            'provider' => $this->name(),
            'model' => $model,
            'recording_id' => $recordingId,
            'segment_index' => $segmentIndex,
            'http_status' => $status,
            'provider_error_status' => $errorStatus,
        ]);

        if ($status === 429 || $errorStatus === 'RESOURCE_EXHAUSTED') {
            return AIProviderException::rateLimited();
        }

        return match (true) {
            $status === 404 || $errorStatus === 'NOT_FOUND' => AIProviderException::modelNotAvailable($model),
            $status === 401 || $status === 403 || $errorStatus === 'PERMISSION_DENIED' => AIProviderException::authenticationFailed(),
            $status === 400 || $status === 422 || $errorStatus === 'INVALID_ARGUMENT' => AIProviderException::invalidRequest(),
            $status === 408 || $status === 504 || $errorStatus === 'DEADLINE_EXCEEDED' => AIProviderException::timeout(),
            default => AIProviderException::providerUnavailable(),
        };
    }

    protected function resolveUploadEndpoint(string $baseUrl): string
    {
        if (str_contains($baseUrl, '/v1beta')) {
            return str_replace('/v1beta', '/upload/v1beta', $baseUrl) . '/files';
        }

        if (str_contains($baseUrl, '/v1')) {
            return str_replace('/v1', '/upload/v1', $baseUrl) . '/files';
        }

        return $baseUrl . '/upload/v1beta/files';
    }
}
