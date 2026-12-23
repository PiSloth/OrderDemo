<?php

namespace App\DocumentIntelligence\RAG;

use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;

class LanguagePolicyService
{
    /**
     * Detect the language of the user's original query: 'my', 'en', or 'mixed'.
     */
    public function detectLanguage(string $query): string
    {
        $stripped = $this->stripLanguageOverrideDirectives($query);
        $sample = trim($stripped) !== '' ? $stripped : $query;

        // Remove email addresses and URLs so technical tokens don't skew pure-Burmese detection
        $sample = preg_replace('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/iu', ' ', $sample) ?? $sample;
        $sample = preg_replace('/https?:\/\/\S+/iu', ' ', $sample) ?? $sample;

        preg_match_all('/[\x{1000}-\x{109F}\x{AA60}-\x{AA7F}]/u', $sample, $myMatches);
        preg_match_all('/[A-Za-z]/u', $sample, $enMatches);

        $myCount = count($myMatches[0]);
        $enCount = count($enMatches[0]);

        if ($myCount > 0 && $enCount > 0) {
            return QueryAnalysisDTO::LANG_MIXED;
        }

        if ($myCount > 0) {
            return QueryAnalysisDTO::LANG_MYANMAR;
        }

        return QueryAnalysisDTO::LANG_ENGLISH;
    }

    /**
     * Detect explicit user language instructions that override automatic query language detection.
     * Returns 'en', 'my', or null.
     */
    public function detectExplicitOverride(string $query): ?string
    {
        $englishPatterns = [
            '/\b(?:answer|reply|respond|explain|write|translate)\s+(?:me\s+)?in\s+english\b/iu',
            '/\bin\s+english(?:\s+please)?[\s.!?]*$/iu',
            '/\benglish\s+(?:only|language)\b/iu',
            '/english\s*(?:လို|ဘာသာဖြင့်|ဘာသာနဲ့)/iu',
            '/အင်္ဂလိပ်\s*(?:လို|ဘာသာ)/iu',
        ];

        foreach ($englishPatterns as $pattern) {
            if (preg_match($pattern, $query) === 1) {
                return QueryAnalysisDTO::LANG_ENGLISH;
            }
        }

        $myanmarPatterns = [
            '/\b(?:answer|reply|respond|explain|write|translate)\s+(?:me\s+)?in\s+(?:burmese|myanmar)\b/iu',
            '/\bin\s+(?:burmese|myanmar)(?:\s+please)?[\s.!?]*$/iu',
            '/မြန်မာ\s*(?:လို|ဘာသာ)/iu',
        ];

        foreach ($myanmarPatterns as $pattern) {
            if (preg_match($pattern, $query) === 1) {
                return QueryAnalysisDTO::LANG_MYANMAR;
            }
        }

        return null;
    }

    /**
     * Strip explicit language override phrases so they do not pollute retrieval terms.
     */
    public function stripLanguageOverrideDirectives(string $query): string
    {
        $patterns = [
            '/\b(?:please\s+)?(?:answer|reply|respond|explain|write)\s+(?:me\s+)?in\s+(?:english|burmese|myanmar)\b[.!?]*/iu',
            '/\bin\s+(?:english|burmese|myanmar)(?:\s+please)?[\s.!?]*$/iu',
            '/(?:english|အင်္ဂလိပ်|မြန်မာ)\s*(?:လို|ဘာသာဖြင့်|ဘာသာနဲ့|ဘာသာ)\s*(?:ဖြေပေးပါ|ဖြေပါ|ပြောပြပါ|ရှင်းပြပါ)?/iu',
        ];

        $cleaned = preg_replace($patterns, ' ', $query) ?? $query;

        return trim(preg_replace('/\s+/u', ' ', $cleaned) ?? $cleaned);
    }

    /**
     * Resolve the target response language ('my' or 'en') from detected language and explicit override.
     */
    public function resolveResponseLanguage(string $detectedLanguage, ?string $explicitOverride): string
    {
        if ($explicitOverride === QueryAnalysisDTO::LANG_ENGLISH || $explicitOverride === QueryAnalysisDTO::LANG_MYANMAR) {
            return $explicitOverride;
        }

        if ($detectedLanguage === QueryAnalysisDTO::LANG_MYANMAR || $detectedLanguage === QueryAnalysisDTO::LANG_MIXED) {
            return QueryAnalysisDTO::LANG_MYANMAR;
        }

        return QueryAnalysisDTO::LANG_ENGLISH;
    }

    /**
     * Shared system-prompt language policy applied uniformly across all AI response paths.
     */
    public function systemPromptInstruction(
        string $responseLanguage,
        string $detectedLanguage = QueryAnalysisDTO::LANG_ENGLISH,
        ?string $explicitOverride = null
    ): string {
        $targetDirective = $responseLanguage === QueryAnalysisDTO::LANG_MYANMAR
            ? 'REQUIRED RESPONSE LANGUAGE FOR THIS TURN: Burmese (Myanmar Unicode). You may keep common English technical terms (such as Email, CCTV, Outlook, Windows, IT Department) naturally where appropriate.'
            : 'REQUIRED RESPONSE LANGUAGE FOR THIS TURN: English. Respond entirely in clear English even if the retrieved company documents are written in Burmese.';

        $overrideNote = $explicitOverride !== null
            ? ' (Explicitly requested by the user — this overrides automatic detection.)'
            : '';

        return "LANGUAGE POLICY:\n"
            . "1. Always respond in the language of the user's original question unless the user explicitly requested another language.\n"
            . "2. For mixed Burmese-English questions, use Burmese as the primary response language while preserving common English technical terms.\n"
            . "3. Retrieved document language MUST NEVER override the required response language.\n"
            . "4. This policy applies to ALL outputs: successful answers, partial answers, insufficient-evidence responses, clarification questions, and error notices.\n"
            . $targetDirective . $overrideNote;
    }

    /**
     * Standardized localized insufficient-evidence message.
     * Never references unrelated retrieved documents.
     */
    public function insufficientEvidenceMessage(string $responseLanguage, ?string $entityKey = null): string
    {
        if ($responseLanguage === QueryAnalysisDTO::LANG_MYANMAR) {
            $subjectMy = $this->humanSubjectLabel($entityKey, QueryAnalysisDTO::LANG_MYANMAR);

            if ($subjectMy !== null) {
                return "လက်ရှိ Company Knowledge Base ထဲတွင် {$subjectMy} အတွက် သီးခြားသတ်မှတ်ထားသော လုပ်ထုံးလုပ်နည်း သို့မဟုတ် Guideline ကို မတွေ့ရှိရသေးပါ။\n\n"
                    . "ထို့ကြောင့် လက်ရှိရရှိထားသော အချက်အလက်များအပေါ် အခြေခံ၍ ဤမေးခွန်းအတွက် တိကျစွာ အတည်ပြုဖြေကြားနိုင်ခြင်း မရှိသေးပါ။ "
                    . 'သက်ဆိုင်ရာ ဌာန (ဥပမာ - IT Department သို့မဟုတ် တာဝန်ခံဌာန) ထံတွင် တိုက်ရိုက်အတည်ပြုမေးမြန်းရန် အကြံပြုပါသည်။';
            }

            return "လက်ရှိ Company Knowledge Base ထဲတွင် သင်မေးမြန်းထားသော အကြောင်းအရာအတွက် လုံလောက်သော သက်ဆိုင်ရာ လုပ်ထုံးလုပ်နည်း သို့မဟုတ် အချက်အလက်ကို မတွေ့ရှိရသေးပါ။\n\n"
                . 'သက်ဆိုင်ရာ ဌာနထံတွင် တိုက်ရိုက်အတည်ပြုမေးမြန်းရန် သို့မဟုတ် သက်ဆိုင်ရာ စာရွက်စာတမ်းကို Approve လုပ်ပြီး Index သွင်းထားခြင်း ရှိ/မရှိ စစ်ဆေးရန် အကြံပြုပါသည်။';
        }

        $subjectEn = $this->humanSubjectLabel($entityKey, QueryAnalysisDTO::LANG_ENGLISH);

        if ($subjectEn !== null) {
            return "The company knowledge base does not contain a documented procedure or guideline for {$subjectEn}. "
                . 'Therefore, there is not enough authorized information to answer this question accurately. Please confirm the procedure directly with the responsible department (e.g., IT Department).';
        }

        return 'The authorized company documents do not contain enough relevant information to answer this question accurately. '
            . 'Please confirm with the relevant department or verify that the document is approved and indexed.';
    }

    /**
     * Verify whether a generated answer complies with the expected response language ('my' or 'en').
     */
    public function isResponseLanguageCompliant(string $answer, string $expectedLanguage): bool
    {
        // Strip [SOURCE ...], code blocks, URLs, and emails before script inspection
        $clean = preg_replace('/```[\s\S]*?```/u', ' ', $answer) ?? $answer;
        $clean = preg_replace('/\[SOURCE\s+[\d,\s]+\]/iu', ' ', $clean) ?? $clean;
        $clean = preg_replace('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/iu', ' ', $clean) ?? $clean;
        $clean = preg_replace('/https?:\/\/\S+/iu', ' ', $clean) ?? $clean;

        preg_match_all('/[\x{1000}-\x{109F}\x{AA60}-\x{AA7F}]/u', $clean, $myMatches);
        preg_match_all('/[A-Za-z]/u', $clean, $enMatches);

        $myCount = count($myMatches[0]);
        $enCount = count($enMatches[0]);
        $total = $myCount + $enCount;

        if ($total === 0) {
            return true;
        }

        $myRatio = $myCount / $total;

        if ($expectedLanguage === QueryAnalysisDTO::LANG_MYANMAR) {
            return $myCount >= 6 || $myRatio >= 0.15;
        }

        // English expected: should not be predominantly Burmese
        return $myRatio < 0.20;
    }

    protected function humanSubjectLabel(?string $entityKey, string $language): ?string
    {
        return match ($entityKey) {
            'organizational_email_account' => $language === QueryAnalysisDTO::LANG_MYANMAR
                ? 'Organization Email Account အသစ်လျှောက်ထားခြင်း (Email Request)'
                : 'requesting an organizational email account',
            'email_sending' => $language === QueryAnalysisDTO::LANG_MYANMAR
                ? 'Email ပေးပို့ပုံ လုပ်ထုံးလုပ်နည်း'
                : 'sending an email to the specified address',
            'cctv_access' => $language === QueryAnalysisDTO::LANG_MYANMAR
                ? 'CCTV ကြည့်ရှုခွင့် လျှောက်ထားခြင်း'
                : 'requesting CCTV access',
            'email_client_setup' => $language === QueryAnalysisDTO::LANG_MYANMAR
                ? 'Email Setup ပြုလုပ်ပုံ'
                : 'email client setup',
            default => null,
        };
    }
}
