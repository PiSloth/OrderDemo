<?php

namespace App\DocumentIntelligence\Summarization;

use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AIUsageService;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\DTOs\SummaryResultDTO;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use InvalidArgumentException;
use RuntimeException;

class DocumentSummarizer
{
    public const MODE_SHORT = 'short';
    public const MODE_DETAILED = 'detailed';
    public const MODE_KEY_POINTS = 'key_points';
    public const MODE_PROCEDURES = 'procedures';
    public const MODE_DATES_RESPONSIBILITIES = 'dates_responsibilities';

    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected AIService $aiService,
        protected AIUsageService $usageService,
    ) {}

    public function summarize(
        User $user,
        CompanyDocument $document,
        string $mode = self::MODE_SHORT,
        ?int $revisionId = null
    ): SummaryResultDTO {
        if (! $this->permissionService->canSummarize($user, $document)) {
            throw new AuthorizationException('You do not have permission to summarize this document.');
        }

        $validModes = [
            self::MODE_SHORT,
            self::MODE_DETAILED,
            self::MODE_KEY_POINTS,
            self::MODE_PROCEDURES,
            self::MODE_DATES_RESPONSIBILITIES,
        ];

        if (! in_array($mode, $validModes, true)) {
            throw new InvalidArgumentException("Unsupported summary mode [{$mode}].");
        }

        $revision = $revisionId
            ? $document->revisions()->where('id', $revisionId)->first()
            : $document->currentRevision;

        if (! $revision) {
            throw new RuntimeException('No document version is available to summarize.');
        }

        $chunks = $revision->chunks()->orderBy('chunk_index')->get();
        $sourceText = '';

        if ($chunks->isNotEmpty()) {
            $sourceText = $chunks->map(static function ($c): string {
                $prefix = $c->page_number ? "[Page {$c->page_number}" . ($c->section_title ? " - {$c->section_title}" : '') . "]\n" : '';

                return $prefix . $c->content;
            })->implode("\n\n");
        } elseif (! empty($revision->body) || ! empty($document->body)) {
            $sourceText = trim(strip_tags((string) ($revision->body ?: $document->body)));
        }

        if (trim($sourceText) === '') {
            throw new RuntimeException('This document version has not been indexed yet or contains no extractable text.');
        }

        // Keep input within safe bounds while preserving structure
        $maxChars = 24000;
        if (mb_strlen($sourceText) > $maxChars) {
            $sourceText = mb_substr($sourceText, 0, $maxChars) . "\n\n[Note: Additional pages omitted due to summary input limit.]";
        }

        $modeInstruction = match ($mode) {
            self::MODE_SHORT => 'Write a concise executive summary in 3 to 5 sentences.',
            self::MODE_DETAILED => 'Write a structured, detailed summary covering purpose, scope, main rules, and exceptions.',
            self::MODE_KEY_POINTS => 'Extract the key points as clear, concise bullet points.',
            self::MODE_PROCEDURES => 'Extract all important step-by-step procedures, rules, and compliance requirements. If none exist, explicitly state that.',
            self::MODE_DATES_RESPONSIBILITIES => 'Extract all important dates, deadlines, timelines, and role/department responsibilities mentioned in the document. If none exist, explicitly state that.',
        };

        $prompt = "Document Title: {$document->title}\n"
            . "Version: v{$revision->version}\n"
            . "Status: {$revision->status}\n\n"
            . "Task: {$modeInstruction}\n\n"
            . "Document Content:\n{$sourceText}";

        $request = new AIRequest(
            model: $this->aiService->defaultModel(),
            messages: [['role' => 'user', 'content' => $prompt]],
            systemPrompt: 'You are a precise corporate document analyst. Summarize ONLY facts explicitly present in the provided document. Never invent policies, dates, or requirements. Always reference the document title and version.',
            maxOutputTokens: $mode === self::MODE_SHORT ? 450 : 1200,
            userIdentifier: 'user:' . $user->id,
        );

        $response = $this->aiService->generate($request);
        $this->usageService->recordSuccess($user, null, null, $response);

        return new SummaryResultDTO(
            documentUuid: (string) $document->uuid,
            documentTitle: (string) $document->title,
            versionNumber: (int) $revision->version,
            mode: $mode,
            summary: trim($response->content),
            inputTokens: $response->inputTokens,
            outputTokens: $response->outputTokens,
        );
    }
}
