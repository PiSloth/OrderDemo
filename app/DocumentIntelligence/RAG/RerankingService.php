<?php

namespace App\DocumentIntelligence\RAG;

use App\AI\DTOs\AIRequest;
use App\AI\Exceptions\AIProviderException;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

class RerankingService
{
    public const JUDGE_STATUS_SUCCESS = 'success';
    public const JUDGE_STATUS_SKIPPED = 'skipped';
    public const JUDGE_STATUS_RATE_LIMITED = 'rate_limited';
    public const JUDGE_STATUS_INVALID_JSON = 'invalid_json';
    public const JUDGE_STATUS_TRUNCATED = 'truncated';
    public const JUDGE_STATUS_PROVIDER_ERROR = 'provider_error';
    public const JUDGE_STATUS_EMPTY_RESPONSE = 'empty_response';

    /**
     * Strict JSON Schema supported by both OpenAIProvider and GeminiProvider.
     */
    public const RERANK_EVALUATION_SCHEMA = [
        'type' => 'object',
        'properties' => [
            'evidence_status' => [
                'type' => 'string',
                'enum' => ['sufficient', 'partially_sufficient', 'insufficient'],
            ],
            'missing_information' => [
                'type' => ['string', 'null'],
            ],
            'reasoning' => [
                'type' => 'string',
            ],
            'candidates' => [
                'type' => 'array',
                'items' => [
                    'type' => 'object',
                    'properties' => [
                        'source_index' => ['type' => 'integer'],
                        'relevance_score' => ['type' => 'number'],
                        'directly_addresses_subject' => ['type' => 'boolean'],
                        'directly_addresses_action' => ['type' => 'boolean'],
                        'reject_reason' => ['type' => ['string', 'null']],
                    ],
                    'required' => [
                        'source_index',
                        'relevance_score',
                        'directly_addresses_subject',
                        'directly_addresses_action',
                        'reject_reason',
                    ],
                    'additionalProperties' => false,
                ],
            ],
        ],
        'required' => ['evidence_status', 'missing_information', 'reasoning', 'candidates'],
        'additionalProperties' => false,
    ];

    /**
     * Ultra-compact retry schema omitting prose fields to prevent MAX_TOKENS truncation.
     */
    public const RERANK_SIMPLIFIED_SCHEMA = [
        'type' => 'object',
        'properties' => [
            'evidence_status' => [
                'type' => 'string',
                'enum' => ['sufficient', 'partially_sufficient', 'insufficient'],
            ],
            'candidates' => [
                'type' => 'array',
                'items' => [
                    'type' => 'object',
                    'properties' => [
                        'source_index' => ['type' => 'integer'],
                        'relevance_score' => ['type' => 'number'],
                        'directly_addresses_subject' => ['type' => 'boolean'],
                        'directly_addresses_action' => ['type' => 'boolean'],
                    ],
                    'required' => [
                        'source_index',
                        'relevance_score',
                        'directly_addresses_subject',
                        'directly_addresses_action',
                    ],
                    'additionalProperties' => false,
                ],
            ],
        ],
        'required' => ['evidence_status', 'candidates'],
        'additionalProperties' => false,
    ];

    public function __construct(
        protected AIService $aiService,
        protected AISettingsService $settingsService,
    ) {}

    /**
     * Rerank retrieved candidate chunks against the complete question using a two-layer approach:
     * Layer A: Deterministic subject/action/contact-noise guardrails (always active, 0 API cost).
     * Layer B: Single provider-independent structured LLM reranker & sufficiency judge (configurable).
     *
     * @param  array<int, RetrievedChunkDTO>  $candidates
     * @return array{
     *   ranked: array<int, RetrievedChunkDTO>,
     *   llm_evidence_status: ?string,
     *   llm_missing_information: ?string,
     *   llm_reasoning: ?string,
     *   used_llm_judge: bool,
     *   judge_input_tokens: int,
     *   judge_output_tokens: int,
     *   judge_status: string,
     *   judge_diagnostics: array<string, mixed>
     * }
     */
    public function rank(User $user, QueryAnalysisDTO $analysis, array $candidates): array
    {
        if ($candidates === []) {
            return [
                'ranked' => [],
                'llm_evidence_status' => 'insufficient',
                'llm_missing_information' => null,
                'llm_reasoning' => 'No authorized candidate documents were retrieved.',
                'used_llm_judge' => false,
                'judge_input_tokens' => 0,
                'judge_output_tokens' => 0,
                'judge_status' => self::JUDGE_STATUS_SKIPPED,
                'judge_diagnostics' => ['reason' => 'no_candidates'],
            ];
        }

        // Layer A: Deterministic evaluation for every candidate
        $deterministic = [];
        $hardGuardRejected = [];
        foreach ($candidates as $candidate) {
            $eval = $this->evaluateDeterministically($analysis, $candidate);
            $deterministic[$candidate->sourceIndex] = $candidate->withRerankAssessment(
                rerankScore: $eval['score'],
                directlyAddressesSubject: $eval['directly_addresses_subject'],
                directlyAddressesAction: $eval['directly_addresses_action'],
                rejectReason: $eval['reject_reason'],
            );
            if ($eval['hard_reject']) {
                $hardGuardRejected[$candidate->sourceIndex] = $eval['reject_reason'] ?? 'deterministic_subject_mismatch';
            }
        }

        $llmEnabled = (bool) config('document_intelligence.rag.llm_rerank_enabled', true);
        $llmEvidenceStatus = null;
        $llmMissingInfo = null;
        $llmReasoning = null;
        $usedLlmJudge = false;
        $judgeInputTokens = 0;
        $judgeOutputTokens = 0;
        $judgeStatus = self::JUDGE_STATUS_SKIPPED;
        $judgeDiagnostics = ['reason' => $llmEnabled ? 'all_hard_rejected' : 'disabled'];

        // Layer B: Structured LLM Judge (skipped if disabled or if every candidate already failed a hard subject guard)
        $hasSurvivingCandidates = count($hardGuardRejected) < count($candidates);
        if ($llmEnabled && $hasSurvivingCandidates) {
            // Prioritize non-hard-rejected candidates sorted by Layer A score so the judge evaluates the best candidates first
            $judgePool = array_values(array_filter(
                $deterministic,
                static fn (RetrievedChunkDTO $c): bool => ! isset($hardGuardRejected[$c->sourceIndex])
            ));
            usort($judgePool, static fn (RetrievedChunkDTO $a, RetrievedChunkDTO $b): int => $b->effectiveScore() <=> $a->effectiveScore());

            $judgeOutcome = $this->evaluateWithLlmJudge($user, $analysis, $judgePool);
            $judgeStatus = $judgeOutcome['status'];
            $judgeDiagnostics = $judgeOutcome['diagnostics'];
            $judgeInputTokens = $judgeOutcome['input_tokens'];
            $judgeOutputTokens = $judgeOutcome['output_tokens'];

            if ($judgeStatus === self::JUDGE_STATUS_SUCCESS && is_array($judgeOutcome['parsed'])) {
                $llmResult = $judgeOutcome['parsed'];
                $usedLlmJudge = true;
                $llmEvidenceStatus = $llmResult['evidence_status'];
                $llmMissingInfo = $llmResult['missing_information'];
                $llmReasoning = $llmResult['reasoning'];

                foreach ($llmResult['candidates'] as $idx => $judgeItem) {
                    if (! isset($deterministic[$idx])) {
                        continue;
                    }

                    $detChunk = $deterministic[$idx];

                    // Hard deterministic anti-substitution guards cannot be overridden into a false positive
                    if (isset($hardGuardRejected[$idx])) {
                        continue;
                    }

                    $judgeScore = max(0.0, min(1.0, (float) $judgeItem['relevance_score']));
                    $detScore = $detChunk->rerankScore ?? $detChunk->score;
                    $blendedScore = round(($judgeScore * 0.75) + ($detScore * 0.25), 4);

                    if ($detChunk->matchedOnlyContactInfo) {
                        $penalty = (float) config('document_intelligence.rag.contact_match_penalty', 0.35);
                        $blendedScore = max(0.0, round($blendedScore - $penalty, 4));
                    }

                    $deterministic[$idx] = $detChunk->withRerankAssessment(
                        rerankScore: $blendedScore,
                        directlyAddressesSubject: (bool) $judgeItem['directly_addresses_subject'],
                        directlyAddressesAction: (bool) $judgeItem['directly_addresses_action'],
                        rejectReason: $judgeItem['reject_reason'],
                    );
                }
            }
        }

        $ranked = array_values($deterministic);
        usort($ranked, static fn (RetrievedChunkDTO $a, RetrievedChunkDTO $b): int => $b->effectiveScore() <=> $a->effectiveScore());

        return [
            'ranked' => $ranked,
            'llm_evidence_status' => $llmEvidenceStatus,
            'llm_missing_information' => $llmMissingInfo,
            'llm_reasoning' => $llmReasoning,
            'used_llm_judge' => $usedLlmJudge,
            'judge_input_tokens' => $judgeInputTokens,
            'judge_output_tokens' => $judgeOutputTokens,
            'judge_status' => $judgeStatus,
            'judge_diagnostics' => $judgeDiagnostics,
        ];
    }

    /**
     * Evaluate whether a single candidate chunk directly addresses a specific subject key.
     * Reused by both RerankingService and EvidenceAssessmentService (including comparison queries).
     */
    public function chunkCoversSubject(RetrievedChunkDTO $candidate, string $subject): bool
    {
        $title = mb_strtolower((string) ($candidate->document->title ?? '') . ' ' . ($candidate->chunk->section_title ?? ''), 'UTF-8');
        $body = mb_strtolower((string) $candidate->chunk->content, 'UTF-8');
        $combined = $title . "\n" . $body;

        return match ($subject) {
            'organizational_email_account' => $this->isEmailAccountCreationEvidence($title, $body),
            'cctv_access' => preg_match('/(\bcctv\b|ကင်မရာ)/u', $combined) === 1,
            'email_client_setup' => $this->isEmailClientSetupEvidence($title, $body),
            'email_sending' => $this->isEmailSendingGuideEvidence($title, $body),
            'it_ticket' => preg_match('/(\bticket\b|\bhelpdesk\b|\bit\s+task\b)/u', $combined) === 1,
            'leave_policy' => preg_match('/(\bleave\b|ခွင့်)/u', $combined) === 1,
            'working_hours' => preg_match('/(\bworking\s+hours?\b|\boffice\s+hours?\b|ရုံးချိန်|အလုပ်ချိန်)/u', $combined) === 1,
            default => $candidate->keywordScore >= 0.40 || $candidate->titleScore >= 0.40,
        };
    }

    /**
     * Layer A: Deterministic subject, action, and contact-noise relevance scoring.
     *
     * @return array{score: float, directly_addresses_subject: ?bool, directly_addresses_action: ?bool, reject_reason: ?string, hard_reject: bool}
     */
    protected function evaluateDeterministically(QueryAnalysisDTO $analysis, RetrievedChunkDTO $candidate): array
    {
        $title = mb_strtolower((string) ($candidate->document->title ?? '') . ' ' . ($candidate->chunk->section_title ?? ''), 'UTF-8');
        $body = mb_strtolower((string) $candidate->chunk->content, 'UTF-8');
        $combined = $title . "\n" . $body;

        $penalty = (float) config('document_intelligence.rag.contact_match_penalty', 0.35);
        $baseScore = $candidate->score;

        if ($candidate->matchedOnlyContactInfo) {
            return [
                'score' => max(0.0, round($baseScore - $penalty, 4)),
                'directly_addresses_subject' => false,
                'directly_addresses_action' => false,
                'reject_reason' => 'contact_info_match_only',
                'hard_reject' => true,
            ];
        }

        // Domain-specific hard anti-substitution checks
        if ($analysis->mainEntity === 'organizational_email_account') {
            if ($this->isEmailAccountCreationEvidence($title, $body)) {
                return [
                    'score' => min(1.0, round(max($baseScore, 0.72) + ($candidate->titleScore * 0.20), 4)),
                    'directly_addresses_subject' => true,
                    'directly_addresses_action' => true,
                    'reject_reason' => null,
                    'hard_reject' => false,
                ];
            }

            $reason = preg_match('/(\bcctv\b|ကင်မရာ)/u', $combined) === 1
                ? 'subject_mismatch_cctv_not_org_email_request'
                : ($this->isEmailClientSetupEvidence($title, $body)
                    ? 'subject_mismatch_email_setup_not_account_request'
                    : 'missing_org_email_account_creation_procedure');

            return [
                'score' => min(0.25, round($baseScore * 0.35, 4)),
                'directly_addresses_subject' => false,
                'directly_addresses_action' => false,
                'reject_reason' => $reason,
                'hard_reject' => true,
            ];
        }

        if ($analysis->mainEntity === 'email_sending') {
            $hasSendingGuide = $this->isEmailSendingGuideEvidence($title, $body);
            if ($hasSendingGuide) {
                return [
                    'score' => min(1.0, round(max($baseScore, 0.70) + ($candidate->titleScore * 0.15), 4)),
                    'directly_addresses_subject' => true,
                    'directly_addresses_action' => true,
                    'reject_reason' => null,
                    'hard_reject' => false,
                ];
            }

            // A CCTV procedure that merely lists `it@shwetatar.org` as its destination is NOT general email sending instructions
            return [
                'score' => min(0.28, round($baseScore * 0.40, 4)),
                'directly_addresses_subject' => false,
                'directly_addresses_action' => false,
                'reject_reason' => 'no_email_sending_instructions',
                'hard_reject' => true,
            ];
        }

        if ($analysis->mainEntity === 'cctv_access') {
            $isCctv = $this->chunkCoversSubject($candidate, 'cctv_access');
            if (! $isCctv) {
                return [
                    'score' => min(0.25, round($baseScore * 0.35, 4)),
                    'directly_addresses_subject' => false,
                    'directly_addresses_action' => false,
                    'reject_reason' => 'subject_mismatch_not_cctv',
                    'hard_reject' => true,
                ];
            }

            $hasProcedure = preg_match('/(\brequest\b|\baccess\b|\bsubmit\b|\bapprove\b|လျှောက်|တောင်းခံ|ကြည့်ရှုခွင့်|ပေးပို့)/u', $combined) === 1;

            return [
                'score' => min(1.0, round(max($baseScore, $hasProcedure ? 0.78 : 0.50) + ($candidate->titleScore * 0.15), 4)),
                'directly_addresses_subject' => true,
                'directly_addresses_action' => $hasProcedure,
                'reject_reason' => null,
                'hard_reject' => false,
            ];
        }

        if ($analysis->mainEntity === 'email_client_setup') {
            $isSetup = $this->isEmailClientSetupEvidence($title, $body);
            if (! $isSetup) {
                return [
                    'score' => min(0.25, round($baseScore * 0.35, 4)),
                    'directly_addresses_subject' => false,
                    'directly_addresses_action' => false,
                    'reject_reason' => 'subject_mismatch_not_email_setup',
                    'hard_reject' => true,
                ];
            }

            // Bonus if the specific client mentioned in the query (windows / outlook / thunderbird) matches
            $clientBonus = 0.0;
            $qLower = mb_strtolower($analysis->originalQuery, 'UTF-8');
            foreach (['windows', 'outlook', 'thunderbird'] as $client) {
                if (str_contains($qLower, $client) && str_contains($combined, $client)) {
                    $clientBonus = 0.15;
                }
            }

            return [
                'score' => min(1.0, round(max($baseScore, 0.72) + $clientBonus, 4)),
                'directly_addresses_subject' => true,
                'directly_addresses_action' => true,
                'reject_reason' => null,
                'hard_reject' => false,
            ];
        }

        if ($analysis->intent === QueryAnalysisDTO::INTENT_COMPARISON && $analysis->comparisonSubjects !== []) {
            foreach ($analysis->comparisonSubjects as $subject) {
                if ($this->chunkCoversSubject($candidate, $subject)) {
                    return [
                        'score' => min(1.0, round(max($baseScore, 0.68) + ($candidate->titleScore * 0.15), 4)),
                        'directly_addresses_subject' => true,
                        'directly_addresses_action' => true,
                        'reject_reason' => null,
                        'hard_reject' => false,
                    ];
                }
            }

            return [
                'score' => min(0.25, round($baseScore * 0.35, 4)),
                'directly_addresses_subject' => false,
                'directly_addresses_action' => false,
                'reject_reason' => 'comparison_subject_not_covered',
                'hard_reject' => true,
            ];
        }

        // Generic entity / policy lookup scoring
        $lexicalSignal = max($candidate->keywordScore, $candidate->titleScore);
        $strongMatch = $lexicalSignal >= 0.40
            || ($candidate->semanticScore >= 0.65 && $lexicalSignal > 0.0)
            || $candidate->titleScore >= 0.35;

        if ($strongMatch) {
            $boosted = min(1.0, round(max($baseScore, 0.56 + ($lexicalSignal * 0.30)), 4));

            return [
                'score' => $boosted,
                'directly_addresses_subject' => true,
                'directly_addresses_action' => true,
                'reject_reason' => null,
                'hard_reject' => false,
            ];
        }

        // Cross-domain procedural mismatch guard: when a generic query has zero lexical/title overlap
        // with a candidate that clearly belongs to a specific unrelated procedure (e.g. CCTV / Outlook setup / IT ticket)
        if ($lexicalSignal === 0.0 && $this->isCrossDomainProcedureMismatch($analysis, $candidate)) {
            return [
                'score' => min(0.25, round($baseScore * 0.40, 4)),
                'directly_addresses_subject' => false,
                'directly_addresses_action' => false,
                'reject_reason' => 'cross_domain_subject_mismatch',
                'hard_reject' => false,
            ];
        }

        // Calibrated semantic-only candidate retention (no subject mismatch):
        // Do NOT crush strong semantic matches (e.g. Burmese queries with broken CMap / zero keyword overlap)
        // before Layer B evidence review. Keep score < rerank_min_score (0.55) and subject/action NULL
        // so similarity alone can NEVER auto-accept as sufficient without LLM Judge verification.
        $semanticCandidateMin = (float) config('document_intelligence.rag.semantic_candidate_min_score', 0.58);
        if ($lexicalSignal === 0.0 && $candidate->semanticScore >= $semanticCandidateMin) {
            $retentionScore = min(0.54, round($candidate->semanticScore * 0.72, 4));

            return [
                'score' => $retentionScore,
                'directly_addresses_subject' => null,
                'directly_addresses_action' => null,
                'reject_reason' => null,
                'hard_reject' => false,
            ];
        }

        // Weak semantic-only fallback with zero lexical/title overlap
        $score = round($baseScore * 0.70, 4);

        return [
            'score' => $score,
            'directly_addresses_subject' => false,
            'directly_addresses_action' => false,
            'reject_reason' => 'weak_semantic_and_lexical_alignment',
            'hard_reject' => false,
        ];
    }

    /**
     * Detect when a candidate strongly belongs to a distinct procedural domain (e.g. CCTV, email setup, IT ticket)
     * that the user's question did not ask about, preventing cross-domain false positives on semantic similarity alone.
     */
    protected function isCrossDomainProcedureMismatch(QueryAnalysisDTO $analysis, RetrievedChunkDTO $candidate): bool
    {
        $qLower = mb_strtolower($analysis->originalQuery, 'UTF-8');
        $docSubject = mb_strtolower((string) ($candidate->document->ai_subject ?? ''), 'UTF-8');

        $domainChecks = [
            'cctv_access' => '/(\bcctv\b|ကင်မရာ)/u',
            'email_client_setup' => '/(\boutlook\b|\bthunderbird\b|\bimap\b|\bsmtp\b|\bpop3\b|\bsetup\b|\bconfigure\b|ချိတ်ဆက်)/u',
            'it_ticket' => '/(\bticket\b|\bhelpdesk\b|\bit\s+task\b)/u',
        ];

        foreach ($domainChecks as $subject => $queryPattern) {
            if ($analysis->mainEntity === $subject) {
                continue;
            }
            if (preg_match($queryPattern, $qLower) === 1) {
                continue;
            }
            if ($docSubject === $subject || $this->chunkCoversSubject($candidate, $subject)) {
                return true;
            }
        }

        return false;
    }

    protected function isEmailAccountCreationEvidence(string $title, string $body): bool
    {
        $combined = $title . "\n" . $body;

        $hasAccountCreationTerms = preg_match(
            '/(\bemail\s+account\s+(?:creation|request|provisioning|policy|application)\b|\borg(?:anization(?:al)?)?\s+email\s+(?:request|account|creation|policy)\b|\bcompany\s+email\s+(?:request|account|creation|policy)\b|\bcorporate\s+email\s+(?:request|account|creation|policy)\b|\bnew\s+(?:company|org|corporate|work|official)?\s*email\s+account\b|\bcreate\s+(?:a\s+)?(?:company|org|corporate|work|new)?\s*email\s+account\b|\bmail\s+account\s+request\b|email\s*account\s*အသစ်|အီးမေးလ်\s*အကောင့်\s*(?:အသစ်|လျှောက်|ဖွင့်)|မေးလ်\s*အကောင့်\s*(?:အသစ်|လျှောက်|ဖွင့်)|organization\s*email\s*လျှောက်)/iu',
            $combined
        ) === 1;

        return $hasAccountCreationTerms;
    }

    protected function isEmailClientSetupEvidence(string $title, string $body): bool
    {
        $combined = $title . "\n" . $body;
        $hasEmail = preg_match('/(\bemail\b|\bmail\b|အီးမေးလ်|မေးလ်)/u', $combined) === 1;
        $hasClientOrSetup = preg_match(
            '/(\boutlook\b|\bthunderbird\b|\bwindows\s+(?:mail|email)\b|\bimap\b|\bsmtp\b|\bpop3\b|\bmail\s+client\b|\bemail\s+setup\b|\bconfigure\s+email\b|\bset\s+up\s+email\b|email\s*setup|ချိတ်ဆက်|ထည့်သွင်း)/iu',
            $combined
        ) === 1;

        return $hasEmail && $hasClientOrSetup;
    }

    protected function isEmailSendingGuideEvidence(string $title, string $body): bool
    {
        $combined = $title . "\n" . $body;

        return preg_match(
            '/(\bhow\s+to\s+send\s+(?:an\s+)?email\b|\bemail\s+sending\s+(?:guide|instructions|procedure|policy)\b|\bcompose\s+(?:an\s+)?email\b|\bsending\s+emails?\s+to\b|\bemail\s+etiquette\b|\bemail\s+format\s+for\s+sending\b|email\s*ပို့နည်း|အီးမေးလ်\s*ပေးပို့နည်း|မေးလ်\s*ပို့နည်း|email\s*ပေးပို့ရမည့်\s*လမ်းညွှန်)/iu',
            $combined
        ) === 1;
    }

    /**
     * Layer B: Single structured LLM call using `simple_task_model` to score candidate relevance
     * and evaluate evidence sufficiency against the complete question.
     * Always returns explicit `status`, accumulated token counts, and sanitized `diagnostics`
     * (never logs confidential document text or silently discards token usage).
     *
     * @param  array<int, RetrievedChunkDTO>  $candidates
     * @return array{
     *   status: string,
     *   parsed: ?array{
     *     evidence_status: string,
     *     missing_information: ?string,
     *     reasoning: string,
     *     candidates: array<int, array<string, mixed>>
     *   },
     *   input_tokens: int,
     *   output_tokens: int,
     *   diagnostics: array<string, mixed>
     * }
     */
    protected function evaluateWithLlmJudge(User $user, QueryAnalysisDTO $analysis, array $candidates): array
    {
        $simpleModel = (string) $this->settingsService->get('simple_task_model', '');
        $judgeModel = $this->aiService->isAllowedModel($simpleModel)
            ? $simpleModel
            : $this->aiService->defaultModel();

        $maxCandidates = max(1, (int) config('document_intelligence.rag.judge_max_candidates', 6));
        $snippetChars = max(120, (int) config('document_intelligence.rag.judge_snippet_chars', 360));
        $maxOutputTokens = max(256, (int) config('document_intelligence.rag.judge_max_output_tokens', 1200));
        $maxTransientRetries = max(0, (int) config('document_intelligence.rag.judge_transient_retries', 1));
        $retrySleepMs = max(0, min(1000, (int) config('document_intelligence.rag.judge_retry_sleep_ms', 150)));

        $candidateBlocks = [];
        foreach (array_slice($candidates, 0, $maxCandidates) as $candidate) {
            $snippet = Str::limit(preg_replace('/\s+/u', ' ', trim((string) $candidate->chunk->content)) ?? '', $snippetChars, '...');
            $candidateBlocks[] = sprintf(
                "[SOURCE %d] Title: %s | Section: %s | RetrievalScore: %.2f\nExcerpt: %s",
                $candidate->sourceIndex,
                (string) ($candidate->document->title ?? 'Untitled'),
                (string) ($candidate->chunk->section_title ?? 'N/A'),
                $candidate->score,
                $snippet
            );
        }

        $systemPrompt = "You are a strict Enterprise RAG Relevance Reranker and Evidence Sufficiency Judge.\n"
            . "Evaluate whether each retrieved document excerpt DIRECTLY answers the employee's actual question (both the specific SUBJECT/ENTITY and the requested ACTION).\n"
            . "CRITICAL RULES:\n"
            . "1. Matching keywords, email addresses (e.g., it@shwetatar.org), department names, or generic words like 'Request' do NOT qualify as evidence.\n"
            . "2. Never mark a procedure for a different subject (e.g., CCTV Access Request or Outlook email setup) as relevant to requesting a new organizational email account.\n"
            . "3. Classify evidence_status as 'sufficient', 'partially_sufficient', or 'insufficient'.\n"
            . "4. Keep output concise: reasoning <= 1 short sentence; reject_reason <= 6 words or null.\n"
            . "Return ONLY valid minified JSON matching the schema.";

        $simplifiedSystemPrompt = "Strict RAG Judge. Return ONLY compact minified JSON matching schema. "
            . "Matching emails/keywords alone is NOT evidence. Never substitute a different procedure.";

        $userPrompt = "Employee Question: {$analysis->originalQuery}\n"
            . "Detected Intent: {$analysis->intent} | Main Entity: {$analysis->mainEntity} | Requested Action: {$analysis->requestedAction}\n\n"
            . "Candidate Document Chunks:\n" . implode("\n\n", $candidateBlocks);

        $totalIn = 0;
        $totalOut = 0;
        $retries = 0;
        $transientUsed = 0;
        $simplifiedUsed = false;
        $lastStatus = self::JUDGE_STATUS_PROVIDER_ERROR;
        $lastDiagnostics = [
            'http_status' => null,
            'provider_error_code' => null,
            'finish_reason' => null,
            'raw_length' => 0,
            'json_error' => null,
            'retries' => 0,
            'model' => $judgeModel,
            'used_simplified_schema' => false,
            'candidate_count' => count($candidateBlocks),
        ];

        $maxAttempts = 1 + $maxTransientRetries + 1;

        for ($attempt = 0; $attempt < $maxAttempts; $attempt++) {
            try {
                $request = new AIRequest(
                    model: $judgeModel,
                    messages: [['role' => 'user', 'content' => $userPrompt]],
                    systemPrompt: $simplifiedUsed ? $simplifiedSystemPrompt : $systemPrompt,
                    maxOutputTokens: $maxOutputTokens,
                    userIdentifier: 'user:' . $user->id,
                    temperature: 0.0,
                    responseFormat: 'json_schema',
                    responseSchema: $simplifiedUsed ? self::RERANK_SIMPLIFIED_SCHEMA : self::RERANK_EVALUATION_SCHEMA,
                    responseSchemaName: $simplifiedUsed ? 'rag_rerank_simplified' : 'rag_rerank_evidence_assessment',
                );

                $response = $this->aiService->generate($request);
                $totalIn += (int) ($response->inputTokens ?? 0);
                $totalOut += (int) ($response->outputTokens ?? 0);

                $raw = $this->stripJsonCodeFences((string) $response->content);
                $finishReason = is_string($response->finishReason) ? $response->finishReason : null;

                $lastDiagnostics = array_merge($lastDiagnostics, [
                    'http_status' => 200,
                    'provider_error_code' => null,
                    'finish_reason' => $finishReason,
                    'raw_length' => strlen($raw),
                    'json_error' => null,
                    'retries' => $retries,
                    'model' => $response->model ?: $judgeModel,
                    'used_simplified_schema' => $simplifiedUsed,
                ]);

                if ($raw === '') {
                    $lastStatus = self::JUDGE_STATUS_EMPTY_RESPONSE;
                } else {
                    $decoded = json_decode($raw, true);
                    $jsonErr = json_last_error();

                    if ($jsonErr !== JSON_ERROR_NONE || ! is_array($decoded)) {
                        $lastDiagnostics['json_error'] = json_last_error_msg();
                        $isTruncated = in_array(strtoupper((string) $finishReason), ['MAX_TOKENS', 'LENGTH'], true);
                        $lastStatus = $isTruncated ? self::JUDGE_STATUS_TRUNCATED : self::JUDGE_STATUS_INVALID_JSON;
                    } elseif (! in_array($decoded['evidence_status'] ?? null, ['sufficient', 'partially_sufficient', 'insufficient'], true)
                        || ! is_array($decoded['candidates'] ?? null)
                    ) {
                        $lastDiagnostics['json_error'] = 'missing_required_schema_fields';
                        $lastStatus = self::JUDGE_STATUS_INVALID_JSON;
                    } else {
                        $byIndex = [];
                        foreach ($decoded['candidates'] as $item) {
                            if (! is_array($item) || ! isset($item['source_index'])) {
                                continue;
                            }
                            $idx = (int) $item['source_index'];
                            $byIndex[$idx] = [
                                'relevance_score' => (float) ($item['relevance_score'] ?? 0.0),
                                'directly_addresses_subject' => (bool) ($item['directly_addresses_subject'] ?? false),
                                'directly_addresses_action' => (bool) ($item['directly_addresses_action'] ?? false),
                                'reject_reason' => isset($item['reject_reason']) && is_string($item['reject_reason']) && trim($item['reject_reason']) !== ''
                                    ? trim($item['reject_reason'])
                                    : null,
                            ];
                        }

                        return [
                            'status' => self::JUDGE_STATUS_SUCCESS,
                            'parsed' => [
                                'evidence_status' => (string) $decoded['evidence_status'],
                                'missing_information' => isset($decoded['missing_information']) && is_string($decoded['missing_information']) && trim($decoded['missing_information']) !== ''
                                    ? trim($decoded['missing_information'])
                                    : null,
                                'reasoning' => (string) ($decoded['reasoning'] ?? ''),
                                'candidates' => $byIndex,
                            ],
                            'input_tokens' => $totalIn,
                            'output_tokens' => $totalOut,
                            'diagnostics' => $lastDiagnostics,
                        ];
                    }
                }

                // Retry ONCE with simplified schema on truncation / invalid JSON / empty response
                if (! $simplifiedUsed && in_array($lastStatus, [
                    self::JUDGE_STATUS_TRUNCATED,
                    self::JUDGE_STATUS_INVALID_JSON,
                    self::JUDGE_STATUS_EMPTY_RESPONSE,
                ], true)) {
                    $simplifiedUsed = true;
                    $retries++;
                    continue;
                }

                break;
            } catch (AIProviderException $e) {
                $httpStatus = $e->httpStatus;
                $errorCode = $e->errorCode;
                $lastStatus = ($errorCode === AIProviderException::CODE_RATE_LIMITED || $httpStatus === 429)
                    ? self::JUDGE_STATUS_RATE_LIMITED
                    : self::JUDGE_STATUS_PROVIDER_ERROR;

                $lastDiagnostics = array_merge($lastDiagnostics, [
                    'http_status' => $httpStatus,
                    'provider_error_code' => $errorCode,
                    'retries' => $retries,
                    'used_simplified_schema' => $simplifiedUsed,
                ]);

                $isTransient = $lastStatus === self::JUDGE_STATUS_RATE_LIMITED
                    || $errorCode === AIProviderException::CODE_TIMEOUT
                    || in_array($httpStatus, [500, 502, 503, 504], true);

                if ($isTransient && $transientUsed < $maxTransientRetries) {
                    $transientUsed++;
                    $retries++;
                    if ($retrySleepMs > 0) {
                        usleep(($retrySleepMs + random_int(0, 50)) * 1000);
                    }
                    continue;
                }

                break;
            } catch (Throwable $e) {
                $lastStatus = self::JUDGE_STATUS_PROVIDER_ERROR;
                $lastDiagnostics = array_merge($lastDiagnostics, [
                    'provider_error_code' => $e::class,
                    'retries' => $retries,
                    'used_simplified_schema' => $simplifiedUsed,
                ]);

                break;
            }
        }

        Log::warning('RAG LLM reranker judge non-success', [
            'judge_status' => $lastStatus,
            'input_tokens' => $totalIn,
            'output_tokens' => $totalOut,
            'diagnostics' => $lastDiagnostics,
        ]);

        return [
            'status' => $lastStatus,
            'parsed' => null,
            'input_tokens' => $totalIn,
            'output_tokens' => $totalOut,
            'diagnostics' => $lastDiagnostics,
        ];
    }

    protected function stripJsonCodeFences(string $content): string
    {
        $trimmed = trim($content);
        if (str_starts_with($trimmed, '```')) {
            $trimmed = preg_replace('/^```(?:json)?\s*/i', '', $trimmed) ?? $trimmed;
            $trimmed = preg_replace('/\s*```$/', '', $trimmed) ?? $trimmed;
            $trimmed = trim($trimmed);
        }

        return $trimmed;
    }
}
