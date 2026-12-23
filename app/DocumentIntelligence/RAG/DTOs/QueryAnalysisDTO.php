<?php

namespace App\DocumentIntelligence\RAG\DTOs;

final readonly class QueryAnalysisDTO
{
    public const LANG_MYANMAR = 'my';
    public const LANG_ENGLISH = 'en';
    public const LANG_MIXED = 'mixed';

    public const INTENT_PROCEDURE = 'procedure_inquiry';
    public const INTENT_SETUP = 'setup_guide';
    public const INTENT_COMMUNICATION = 'communication_inquiry';
    public const INTENT_COMPARISON = 'comparison';
    public const INTENT_POLICY = 'policy_lookup';
    public const INTENT_GENERAL = 'general';

    /**
     * @param  array<int, string>  $contextualTerms
     * @param  array<int, string>  $explicitEmails
     * @param  array<int, string>  $comparisonSubjects
     */
    public function __construct(
        public string $originalQuery,
        public string $normalizedQuery,
        public string $detectedLanguage,       // 'my' | 'en' | 'mixed'
        public string $responseLanguage,       // 'my' | 'en'
        public ?string $explicitLanguageOverride, // 'my' | 'en' | null
        public string $intent,
        public string $mainEntity,
        public string $requestedAction,
        public array $contextualTerms = [],
        public array $explicitEmails = [],
        public bool $isCompanyProcedureQuery = false,
        public array $comparisonSubjects = [],
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'original_query' => $this->originalQuery,
            'normalized_query' => $this->normalizedQuery,
            'detected_language' => $this->detectedLanguage,
            'response_language' => $this->responseLanguage,
            'explicit_language_override' => $this->explicitLanguageOverride,
            'intent' => $this->intent,
            'main_entity' => $this->mainEntity,
            'requested_action' => $this->requestedAction,
            'contextual_terms' => $this->contextualTerms,
            'explicit_emails' => $this->explicitEmails,
            'is_company_procedure_query' => $this->isCompanyProcedureQuery,
            'comparison_subjects' => $this->comparisonSubjects,
        ];
    }
}
