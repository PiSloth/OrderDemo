<?php

namespace App\DocumentIntelligence\RAG;

use App\DocumentIntelligence\Assistant\CitationBuilder;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\RAG\DTOs\EvidenceAssessmentDTO;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\DocumentIntelligence\RAG\DTOs\RagValidationResultDTO;

class ResponseValidatorService
{
    public function __construct(
        protected CitationBuilder $citationBuilder,
        protected LanguagePolicyService $languagePolicy,
    ) {}

    /**
     * Stage 6 Response Validation:
     * - Detects model-level abstentions and enforces zero unrelated citations + correct response language.
     * - Strips hallucinated [SOURCE N] references.
     * - Validates citations strictly against supplied evidence chunks.
     * - Checks language compliance against QueryAnalysisDTO::$responseLanguage.
     *
     * @param  array<int, RetrievedChunkDTO>  $usedChunks
     */
    public function validate(
        string $rawAnswer,
        QueryAnalysisDTO $analysis,
        EvidenceAssessmentDTO $evidence,
        array $usedChunks
    ): RagValidationResultDTO {
        $issues = [];
        $answer = trim($rawAnswer);
        $abstentionDetected = $this->looksLikeAbstention($answer);

        // If evidence is insufficient OR the LLM itself concluded there is not enough information:
        // force insufficient_evidence = true, attach ZERO citations, and ensure localized clean abstention.
        if ($evidence->isInsufficient() || $abstentionDetected) {
            $languageCompliant = $this->languagePolicy->isResponseLanguageCompliant($answer, $analysis->responseLanguage);

            if ($evidence->isInsufficient() || ! $languageCompliant || $this->containsSourceMarkers($answer)) {
                if (! $languageCompliant) {
                    $issues[] = 'abstention_language_corrected';
                }
                if ($this->containsSourceMarkers($answer)) {
                    $issues[] = 'stripped_citations_from_abstention';
                }

                $answer = $this->languagePolicy->insufficientEvidenceMessage(
                    $analysis->responseLanguage,
                    $analysis->mainEntity
                );
                $languageCompliant = true;
            }

            return new RagValidationResultDTO(
                passed: true,
                answer: $answer,
                insufficientEvidence: true,
                citations: [],
                languageCompliant: $languageCompliant,
                abstentionDetected: true,
                strippedInvalidCitations: [],
                issues: $issues,
            );
        }

        // Detect and strip hallucinated [SOURCE N] markers not present in $usedChunks
        $invalidIndices = $this->citationBuilder->findInvalidIndices($answer, $usedChunks);
        if ($invalidIndices !== []) {
            $issues[] = 'stripped_invalid_source_markers';
            $answer = $this->citationBuilder->stripInvalidSourceMarkers($answer, $usedChunks);
        }

        // Strictly validate citations — never attach uncited documents as fallback
        $citations = $this->citationBuilder->buildValidatedCitations(
            answerText: $answer,
            retrievedChunks: $usedChunks,
            allowFallbackWhenUncited: false,
        );

        // If the model answered directly from verified chunks without adding explicit [SOURCE N] tags,
        // still avoid citing unrelated chunks — only attach the top verified chunk if evidence is sufficient.
        if ($citations === [] && $evidence->isSufficient() && $usedChunks !== []) {
            $issues[] = 'missing_inline_source_markers';
            $citations = $this->citationBuilder->buildValidatedCitations(
                answerText: '[SOURCE ' . $usedChunks[0]->sourceIndex . ']',
                retrievedChunks: [$usedChunks[0]],
                allowFallbackWhenUncited: false,
            );
        }

        $languageCompliant = $this->languagePolicy->isResponseLanguageCompliant($answer, $analysis->responseLanguage);
        if (! $languageCompliant) {
            $issues[] = 'response_language_mismatch';
        }

        return new RagValidationResultDTO(
            passed: $languageCompliant && $invalidIndices === [],
            answer: $answer,
            insufficientEvidence: false,
            citations: $citations,
            languageCompliant: $languageCompliant,
            abstentionDetected: false,
            strippedInvalidCitations: $invalidIndices,
            issues: $issues,
        );
    }

    /**
     * Detect whether the generated text is an abstention/refusal due to missing documentation.
     */
    public function looksLikeAbstention(string $answer): bool
    {
        $lower = mb_strtolower($answer, 'UTF-8');

        $patterns = [
            '/not enough (?:authorized )?information to answer/u',
            '/do(?:es)? not contain (?:a |any )?(?:specific |documented )?(?:procedure|guideline|policy|information|instructions)/u',
            '/insufficient (?:information|evidence|documentation)/u',
            '/cannot (?:confirm|answer|find) .*?(?:provided (?:sources|documents)|knowledge base)/u',
            '/မတွေ့ရှိရသေးပါ/u',
            '/မတွေ့ရှိပါ/u',
            '/အချက်အလက်\s*(?:မလုံလောက်|မရှိသေး)/u',
            '/အတည်ပြု(?:ပြောကြား|ဖြေကြား)နိုင်ခြင်း\s*မရှိ/u',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $lower) === 1) {
                // Distinguish full abstention from partial answers that also provide documented steps
                if ($this->looksLikePartialAnswerWithContent($answer)) {
                    return false;
                }

                return true;
            }
        }

        return false;
    }

    protected function looksLikePartialAnswerWithContent(string $answer): bool
    {
        // Partial answers typically contain numbered/bulleted documented steps AND a note about the missing part
        $hasStructuredSteps = preg_match('/(?:^|\n)\s*(?:1\.|[-*•])\s+/u', $answer) === 1;
        $hasPartialPhrase = preg_match('/(however|သို့သော်|တစ်ဖက်တွင်|partial|only covers|အပိုင်းအတွက်)/iu', $answer) === 1;

        return $hasStructuredSteps && $hasPartialPhrase && mb_strlen($answer, 'UTF-8') >= 160;
    }

    protected function containsSourceMarkers(string $text): bool
    {
        return preg_match('/\[SOURCE\s*\d+/iu', $text) === 1;
    }
}
