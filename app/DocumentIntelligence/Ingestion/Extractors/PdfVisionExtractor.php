<?php

namespace App\DocumentIntelligence\Ingestion\Extractors;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Process;
use Throwable;

class PdfVisionExtractor
{
    public const VISION_BATCH_SCHEMA = [
        'type' => 'object',
        'properties' => [
            'pages' => [
                'type' => 'array',
                'items' => [
                    'type' => 'object',
                    'properties' => [
                        'page_number' => ['type' => 'integer'],
                        'text' => ['type' => 'string'],
                    ],
                    'required' => ['page_number', 'text'],
                ],
            ],
        ],
        'required' => ['pages'],
    ];

    public function isEnabled(): bool
    {
        if (! (bool) config('document_intelligence.indexing.vision_fallback.enabled', false)) {
            return false;
        }

        return trim((string) config('ai.providers.gemini.api_key', '')) !== '';
    }

    /**
     * Extract ONLY the specified failing 1-based page numbers using Gemini Vision.
     * - Path 1 (`pdftoppm` installed): renders individual PNGs per failing page.
     * - Path 2 (no `pdftoppm`): sends native `application/pdf` inlineData in small page batches.
     *
     * @param  array<int, int>  $pageNumbers
     * @return array<int, array{text: string, model: string, transport: string}>
     */
    public function extractPages(string $absoluteFilePath, array $pageNumbers): array
    {
        if (! $this->isEnabled() || ! is_file($absoluteFilePath) || $pageNumbers === []) {
            return [];
        }

        $maxPages = max(1, (int) config('document_intelligence.indexing.vision_fallback.max_pages_per_document', 60));
        $targets = array_slice(array_values(array_unique(array_map('intval', $pageNumbers))), 0, $maxPages);
        sort($targets);

        $model = trim((string) config('document_intelligence.indexing.vision_fallback.model', ''));
        if ($model === '') {
            $model = (string) config('ai.providers.gemini.default_model', 'gemini-2.5-flash');
        }

        $delayMs = max(0, (int) config('document_intelligence.indexing.vision_fallback.delay_ms', 250));

        if ($this->hasPdftoppm()) {
            return $this->extractViaPdftoppmPng($absoluteFilePath, $targets, $model, $delayMs);
        }

        return $this->extractViaNativePdfBatches($absoluteFilePath, $targets, $model, $delayMs);
    }

    protected function hasPdftoppm(): bool
    {
        $binary = trim((string) config('document_intelligence.indexing.vision_fallback.pdftoppm_binary', 'pdftoppm'));
        if ($binary === '') {
            return false;
        }

        try {
            $process = new Process([$binary, '-v']);
            $process->setTimeout(5);
            $process->run();

            return $process->isSuccessful() || str_contains(strtolower($process->getErrorOutput() . $process->getOutput()), 'pdftoppm');
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * @param  array<int, int>  $pageNumbers
     * @return array<int, array{text: string, model: string, transport: string}>
     */
    protected function extractViaPdftoppmPng(string $absoluteFilePath, array $pageNumbers, string $model, int $delayMs): array
    {
        $binary = trim((string) config('document_intelligence.indexing.vision_fallback.pdftoppm_binary', 'pdftoppm'));
        $dpi = max(100, min(300, (int) config('document_intelligence.indexing.vision_fallback.render_dpi', 150)));
        $results = [];

        foreach ($pageNumbers as $idx => $pageNum) {
            $tmpPrefix = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'di_vis_' . uniqid('', true) . "_p{$pageNum}";
            $renderedFile = null;

            try {
                $process = new Process([
                    $binary,
                    '-png',
                    '-r',
                    (string) $dpi,
                    '-f',
                    (string) $pageNum,
                    '-l',
                    (string) $pageNum,
                    '-singlefile',
                    $absoluteFilePath,
                    $tmpPrefix,
                ]);
                $process->setTimeout(30);
                $process->run();

                $renderedFile = $tmpPrefix . '.png';
                if (! $process->isSuccessful() || ! is_file($renderedFile)) {
                    continue;
                }

                $pngBytes = file_get_contents($renderedFile);
                if ($pngBytes === false || $pngBytes === '') {
                    continue;
                }

                $prompt = "Transcribe page {$pageNum} verbatim in valid Myanmar Unicode (Pyidaungsu standard) and English. "
                    . "Preserve headings, numbered clauses, Markdown tables, bullet lists, and ALL numeric values/times exactly as shown. "
                    . 'Return ONLY the extracted text with no commentary.';

                $text = $this->callGeminiInline($model, 'image/png', base64_encode($pngBytes), $prompt, false);
                if (is_string($text) && trim($text) !== '') {
                    $results[$pageNum] = [
                        'text' => trim($text),
                        'model' => $model,
                        'transport' => 'pdftoppm_png',
                    ];
                }

                if ($delayMs > 0 && $idx < count($pageNumbers) - 1) {
                    usleep($delayMs * 1000);
                }
            } catch (Throwable $e) {
                Log::warning('PDF Vision page extraction failed', [
                    'page_number' => $pageNum,
                    'transport' => 'pdftoppm_png',
                    'exception' => $e::class,
                ]);
            } finally {
                if ($renderedFile !== null && is_file($renderedFile)) {
                    @unlink($renderedFile);
                }
            }
        }

        return $results;
    }

    /**
     * Pure-PHP fallback when `pdftoppm` is not installed (e.g., Windows / shared hosting).
     * Sends native PDF bytes in small batches requesting ONLY the specified failing pages.
     *
     * @param  array<int, int>  $pageNumbers
     * @return array<int, array{text: string, model: string, transport: string}>
     */
    protected function extractViaNativePdfBatches(string $absoluteFilePath, array $pageNumbers, string $model, int $delayMs): array
    {
        $maxBytes = max(1024, (int) config('document_intelligence.indexing.vision_fallback.max_inline_pdf_bytes', 15728640));
        $fileSize = @filesize($absoluteFilePath);
        if ($fileSize === false || $fileSize <= 0 || $fileSize > $maxBytes) {
            Log::info('Skipping native PDF Vision fallback due to file size limit', [
                'file_size' => $fileSize,
                'max_inline_pdf_bytes' => $maxBytes,
            ]);

            return [];
        }

        $pdfBytes = file_get_contents($absoluteFilePath);
        if ($pdfBytes === false || $pdfBytes === '') {
            return [];
        }

        $encodedPdf = base64_encode($pdfBytes);
        $batchSize = max(1, min(10, (int) config('document_intelligence.indexing.vision_fallback.pdf_batch_size', 5)));
        $batches = array_chunk($pageNumbers, $batchSize);
        $results = [];

        foreach ($batches as $bIdx => $batchPages) {
            $pageList = implode(', ', $batchPages);
            $prompt = "Extract ONLY the following 1-based page numbers from this PDF: [{$pageList}]. "
                . "Transcribe every word verbatim in clean valid Myanmar Unicode (Pyidaungsu standard) and English. "
                . "Preserve headings, numbered clauses, lists, Markdown tables, and ALL numeric values/times (e.g., ၁၀:၃၀, ၃၀ မိနစ်). "
                . 'Return JSON matching the schema with one entry per requested page.';

            try {
                $rawJson = $this->callGeminiInline($model, 'application/pdf', $encodedPdf, $prompt, true);
                if (! is_string($rawJson) || trim($rawJson) === '') {
                    continue;
                }

                $decoded = json_decode(trim($rawJson), true);
                $items = is_array($decoded['pages'] ?? null) ? $decoded['pages'] : [];
                $allowed = array_flip($batchPages);

                foreach ($items as $item) {
                    if (! is_array($item) || ! isset($item['page_number'], $item['text'])) {
                        continue;
                    }
                    $pNum = (int) $item['page_number'];
                    $txt = trim((string) $item['text']);
                    if ($txt !== '' && isset($allowed[$pNum])) {
                        $results[$pNum] = [
                            'text' => $txt,
                            'model' => $model,
                            'transport' => 'native_pdf',
                        ];
                    }
                }

                if ($delayMs > 0 && $bIdx < count($batches) - 1) {
                    usleep($delayMs * 1000);
                }
            } catch (Throwable $e) {
                Log::warning('PDF Vision batch extraction failed', [
                    'pages' => $batchPages,
                    'transport' => 'native_pdf',
                    'exception' => $e::class,
                ]);
            }
        }

        return $results;
    }

    protected function callGeminiInline(
        string $model,
        string $mimeType,
        string $base64Data,
        string $prompt,
        bool $jsonSchemaMode
    ): ?string {
        $apiKey = (string) config('ai.providers.gemini.api_key', '');
        $baseUrl = rtrim((string) config('ai.providers.gemini.base_url', 'https://generativelanguage.googleapis.com/v1beta'), '/');
        $url = "{$baseUrl}/models/" . rawurlencode($model) . ':generateContent';

        $timeout = max(15, (int) config('document_intelligence.indexing.vision_fallback.timeout', 90));
        $maxRetries = max(0, (int) config('document_intelligence.indexing.vision_fallback.retry_times', 3));

        $generationConfig = [
            'temperature' => 0.0,
            'maxOutputTokens' => 8192,
        ];
        if ($jsonSchemaMode) {
            $generationConfig['responseMimeType'] = 'application/json';
            $generationConfig['responseSchema'] = self::VISION_BATCH_SCHEMA;
        }

        $payload = [
            'contents' => [[
                'role' => 'user',
                'parts' => [
                    [
                        'inline_data' => [
                            'mime_type' => $mimeType,
                            'data' => $base64Data,
                        ],
                    ],
                    ['text' => $prompt],
                ],
            ]],
            'generationConfig' => $generationConfig,
        ];

        for ($attempt = 0; $attempt <= $maxRetries; $attempt++) {
            /** @var Response $response */
            $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
                ->acceptJson()
                ->asJson()
                ->connectTimeout(15)
                ->timeout($timeout)
                ->post($url, $payload);

            if ($response->successful()) {
                $parts = data_get($response->json(), 'candidates.0.content.parts', []);
                if (! is_array($parts)) {
                    return null;
                }
                $textChunks = [];
                foreach ($parts as $part) {
                    if (is_array($part) && isset($part['text']) && is_string($part['text'])) {
                        $textChunks[] = $part['text'];
                    }
                }

                return implode('', $textChunks);
            }

            $status = $response->status();
            $retryable = $status === 429 || ($status >= 500 && $status < 600);
            if (! $retryable || $attempt >= $maxRetries) {
                Log::warning('Gemini Vision extraction returned error status', [
                    'http_status' => $status,
                    'model' => $model,
                    'mime_type' => $mimeType,
                ]);

                return null;
            }

            $sleepSec = $this->parseRetryDelaySeconds($response, $attempt);
            if ($sleepSec > 0 && $sleepSec <= 15) {
                usleep($sleepSec * 1_000_000);
            } elseif ($sleepSec > 15) {
                // Do not block a worker indefinitely inside extraction; let caller keep raw text or retry later
                Log::warning('Gemini Vision retry delay exceeded inline cap; skipping page fallback', [
                    'retry_delay_seconds' => $sleepSec,
                    'model' => $model,
                ]);

                return null;
            }
        }

        return null;
    }

    protected function parseRetryDelaySeconds(Response $response, int $attempt): int
    {
        $details = data_get($response->json(), 'error.details', []);
        if (is_array($details)) {
            foreach ($details as $detail) {
                $rawDelay = data_get($detail, 'retryDelay');
                if (is_string($rawDelay) && preg_match('/(\d+(?:\.\d+)?)s/', $rawDelay, $m) === 1) {
                    return max(1, (int) ceil((float) $m[1]));
                }
            }
        }

        return min(8, (int) pow(2, $attempt + 1));
    }
}
