<?php

namespace App\DocumentIntelligence\RAG\DTOs;

use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;

final readonly class EvidenceAssessmentDTO
{
    public const STATUS_SUFFICIENT = 'sufficient';
    public const STATUS_PARTIALLY_SUFFICIENT = 'partially_sufficient';
    public const STATUS_INSUFFICIENT = 'insufficient';

    /**
     * @param  array<int, RetrievedChunkDTO>  $acceptedChunks
     * @param  array<int, array<string, mixed>>  $rejectedCandidates
     * @param  array<string, mixed>  $judgeDiagnostics
     */
    public function __construct(
        public string $status,
        public array $acceptedChunks,
        public array $rejectedCandidates = [],
        public ?string $missingInformation = null,
        public string $reasoning = '',
        public bool $usedLlmJudge = false,
        public int $judgeInputTokens = 0,
        public int $judgeOutputTokens = 0,
        public string $judgeStatus = 'skipped',
        public array $judgeDiagnostics = [],
    ) {}

    public function isSufficient(): bool
    {
        return $this->status === self::STATUS_SUFFICIENT;
    }

    public function isPartiallySufficient(): bool
    {
        return $this->status === self::STATUS_PARTIALLY_SUFFICIENT;
    }

    public function isInsufficient(): bool
    {
        return $this->status === self::STATUS_INSUFFICIENT;
    }
}
