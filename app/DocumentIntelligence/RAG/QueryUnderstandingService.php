<?php

namespace App\DocumentIntelligence\RAG;

use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;

class QueryUnderstandingService
{
    /**
     * Common English stopwords stripped during query normalization (originalQuery is never mutated).
     *
     * @var array<int, string>
     */
    protected const ENGLISH_STOPWORDS = [
        'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
        'a', 'an', 'of', 'to', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
        'and', 'or', 'but', 'if', 'as', 'that', 'this', 'these', 'those',
        'what', 'how', 'when', 'where', 'who', 'which', 'why',
        'can', 'could', 'should', 'would', 'will', 'may', 'might',
        'do', 'does', 'did', 'have', 'has', 'had', 'make', 'get',
        'i', 'me', 'my', 'our', 'we', 'you', 'your', 'they', 'their',
        'please', 'tell', 'explain', 'about', 'there', 'any',
    ];

    /**
     * Burmese conversational / interrogative boilerplate stripped when extracting search terms.
     *
     * @var array<int, string>
     */
    protected const MYANMAR_INTERROGATIVE_PHRASES = [
        'ဘယ်လိုလုပ်ရမလဲ',
        'ဘယ်လိုလျှောက်ရမလဲ',
        'ဘယ်လိုလျှောက်ထားရမလဲ',
        'ဘယ်လိုပို့ရမလဲ',
        'ဘယ်လိုပေးပို့ရမလဲ',
        'ဘယ်လိုတောင်းရမလဲ',
        'ဘယ်လိုတောင်းခံရမလဲ',
        'ဘယ်လိုဖွင့်ရမလဲ',
        'ဘယ်လိုသုံးရမလဲ',
        'ဘယ်လိုချိတ်ရမလဲ',
        'ဘယ်လိုလဲ',
        'ဘယ်လို',
        'လုပ်ရမလဲ',
        'လျှောက်ရမလဲ',
        'ပို့ရမလဲ',
        'ဘာကွာလဲ',
        'ဘာကွာခြားလဲ',
        'ဘာတွေလဲ',
        'သိချင်ပါတယ်',
        'သိချင်တယ်',
        'ပြောပြပေးပါ',
        'ပြောပြပါ',
        'ရှင်းပြပေးပါ',
        'ရှင်းပြပါ',
        'ဖြေပေးပါ',
        'ဖြေပါ',
        'ရမလဲ',
        'ပါသလဲ',
        'ရှိလား',
        'လုပ်ချင်တယ်',
        'လုပ်ချင်ပါတယ်',
    ];

    /**
     * Short Burmese particle tokens stripped during normalization.
     *
     * @var array<int, string>
     */
    protected const MYANMAR_STOPWORDS = [
        'ကို', 'က', 'မှာ', 'တွင်', '၏', 'နှင့်', 'နဲ့', 'အတွက်', 'သို့', 'မှ',
        'တွေ', 'များ', 'တစ်ခု', 'ဒီ', 'အဲဒီ', 'လား', 'လဲ', 'ပါ', 'တယ်',
    ];

    public function __construct(
        protected LanguagePolicyService $languagePolicy,
    ) {}

    public function analyze(string $query): QueryAnalysisDTO
    {
        $originalQuery = trim($query);
        $explicitOverride = $this->languagePolicy->detectExplicitOverride($originalQuery);
        $detectedLanguage = $this->languagePolicy->detectLanguage($originalQuery);
        $responseLanguage = $this->languagePolicy->resolveResponseLanguage($detectedLanguage, $explicitOverride);

        $semanticQuery = $this->languagePolicy->stripLanguageOverrideDirectives($originalQuery);
        $explicitEmails = $this->extractExplicitEmails($semanticQuery);

        $lower = mb_strtolower($semanticQuery, 'UTF-8');

        $intent = $this->detectIntent($lower, $explicitEmails);
        $requestedAction = $this->detectRequestedAction($lower, $intent, $explicitEmails);
        $comparisonSubjects = $intent === QueryAnalysisDTO::INTENT_COMPARISON
            ? $this->detectComparisonSubjects($lower)
            : [];
        $mainEntity = $this->detectMainEntity($lower, $intent, $requestedAction, $explicitEmails, $comparisonSubjects);

        $contextualTerms = $this->extractContextualTerms($semanticQuery, $explicitEmails);
        $normalizedQuery = $this->buildNormalizedQuery($semanticQuery, $contextualTerms, $explicitEmails);

        if ($mainEntity === 'general_topic' && $contextualTerms !== []) {
            $mainEntity = implode('_', array_slice($contextualTerms, 0, 3));
        }

        $isCompanyProcedureQuery = $this->isCompanyProcedureQuery($lower, $intent, $mainEntity, $explicitEmails);

        return new QueryAnalysisDTO(
            originalQuery: $originalQuery,
            normalizedQuery: $normalizedQuery,
            detectedLanguage: $detectedLanguage,
            responseLanguage: $responseLanguage,
            explicitLanguageOverride: $explicitOverride,
            intent: $intent,
            mainEntity: $mainEntity,
            requestedAction: $requestedAction,
            contextualTerms: $contextualTerms,
            explicitEmails: $explicitEmails,
            isCompanyProcedureQuery: $isCompanyProcedureQuery,
            comparisonSubjects: $comparisonSubjects,
        );
    }

    /**
     * @return array<int, string>
     */
    protected function extractExplicitEmails(string $text): array
    {
        if (! preg_match_all('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/iu', $text, $matches)) {
            return [];
        }

        return array_values(array_unique(array_map(
            static fn (string $email): string => mb_strtolower($email, 'UTF-8'),
            $matches[0]
        )));
    }

    /**
     * @param  array<int, string>  $explicitEmails
     */
    protected function detectIntent(string $lower, array $explicitEmails): string
    {
        if (preg_match('/(ဘာကွာ|ကွာခြား|\bcompare\b|\bcomparison\b|\bdifference\b|\bdifferent\b|\bvs\.?\b|\bversus\b)/u', $lower) === 1) {
            return QueryAnalysisDTO::INTENT_COMPARISON;
        }

        if (preg_match('/(\bsetup\b|\bset up\b|\bconfigure\b|\bconfiguration\b|\bconfig\b|\binstall\b|\boutlook\b|\bthunderbird\b|\bimap\b|\bsmtp\b|\bpop3\b|ချိတ်ဆက်|ထည့်သွင်း|တပ်ဆင်)/u', $lower) === 1) {
            return QueryAnalysisDTO::INTENT_SETUP;
        }

        $hasSendVerb = preg_match('/(\bsend\b|\bsending\b|\bemail\s+to\b|\bmail\s+to\b|ပို့|ပေးပို့)/u', $lower) === 1;
        if ($hasSendVerb && ($explicitEmails !== [] || preg_match('/(\bemail\b|\bmail\b|မေးလ်|အီးမေးလ်)/u', $lower) === 1)) {
            return QueryAnalysisDTO::INTENT_COMMUNICATION;
        }

        if (preg_match('/(\brequest\b|\bapply\b|\bcreate\b|\bopen\b|\bobtain\b|\bprocedure\b|\bprocess\b|\bhow to\b|\bsteps?\b|ဘယ်လို|လျှောက်|တောင်းခံ|လုပ်ထုံးလုပ်နည်း|လုပ်ရမလဲ)/u', $lower) === 1) {
            return QueryAnalysisDTO::INTENT_PROCEDURE;
        }

        if (preg_match('/(\bpolicy\b|\bguideline\b|\brule\b|\bleave\b|\bworking hours\b|\bhandbook\b|\bsop\b|စည်းကမ်း|ခွင့်|မူဝါဒ)/u', $lower) === 1) {
            return QueryAnalysisDTO::INTENT_POLICY;
        }

        return QueryAnalysisDTO::INTENT_GENERAL;
    }

    /**
     * @param  array<int, string>  $explicitEmails
     */
    protected function detectRequestedAction(string $lower, string $intent, array $explicitEmails): string
    {
        if ($intent === QueryAnalysisDTO::INTENT_COMPARISON) {
            return 'compare';
        }

        if ($intent === QueryAnalysisDTO::INTENT_COMMUNICATION) {
            return 'send_email';
        }

        if ($intent === QueryAnalysisDTO::INTENT_SETUP) {
            return 'setup_configure';
        }

        $mentionsEmail = preg_match('/(\bemail\b|\bmail\b|\be-mail\b|အီးမေးလ်|မေးလ်)/u', $lower) === 1;
        $mentionsCctv = preg_match('/(\bcctv\b|ကင်မရာ)/u', $lower) === 1;
        $mentionsRequestOrCreate = preg_match('/(\brequest\b|\bcreate\b|\bapply\b|\bnew\b|\bopen\b|\bobtain\b|\bregister\b|လျှောက်|တောင်းခံ|ဖွင့်|လုပ်)/u', $lower) === 1;

        if ($mentionsEmail && ! $mentionsCctv && $explicitEmails === [] && $mentionsRequestOrCreate) {
            return 'request_account';
        }

        if ($mentionsCctv && $mentionsRequestOrCreate) {
            return 'request_access';
        }

        if (preg_match('/(\brequest\b|\bapply\b|လျှောက်|တောင်းခံ)/u', $lower) === 1) {
            return 'request_procedure';
        }

        if (preg_match('/(\bcreate\b|\bopen\b|\bnew\b|ဖွင့်|ဖန်တီး)/u', $lower) === 1) {
            return 'create_or_open';
        }

        return 'lookup_information';
    }

    /**
     * @param  array<int, string>  $explicitEmails
     * @param  array<int, string>  $comparisonSubjects
     */
    protected function detectMainEntity(
        string $lower,
        string $intent,
        string $requestedAction,
        array $explicitEmails,
        array $comparisonSubjects
    ): string {
        if ($intent === QueryAnalysisDTO::INTENT_COMPARISON && count($comparisonSubjects) >= 2) {
            return 'comparison:' . implode('_vs_', $comparisonSubjects);
        }

        if ($intent === QueryAnalysisDTO::INTENT_COMMUNICATION) {
            return 'email_sending';
        }

        $mentionsCctv = preg_match('/(\bcctv\b|ကင်မရာ)/u', $lower) === 1;
        $mentionsEmail = preg_match('/(\bemail\b|\bmail\b|\be-mail\b|အီးမေးလ်|မေးလ်)/u', $lower) === 1;
        $mentionsSetupClient = preg_match('/(\bwindows\b|\boutlook\b|\bthunderbird\b|\bimap\b|\bsmtp\b|\bpop3\b|\bsetup\b|\bconfigure\b|ချိတ်ဆက်)/u', $lower) === 1;

        if ($mentionsEmail && $mentionsSetupClient) {
            return 'email_client_setup';
        }

        if ($mentionsCctv && ! $mentionsEmail) {
            return 'cctv_access';
        }

        if ($mentionsEmail && $explicitEmails === [] && in_array($requestedAction, ['request_account', 'request_procedure', 'create_or_open'], true)) {
            return 'organizational_email_account';
        }

        if (preg_match('/(\bticket\b|\bit\s+task\b|\bhelpdesk\b|\bissue\s+report\b)/u', $lower) === 1) {
            return 'it_ticket';
        }

        if (preg_match('/(\bleave\b|\bmedical\s+leave\b|\bannual\s+leave\b|ခွင့်)/u', $lower) === 1) {
            return 'leave_policy';
        }

        if (preg_match('/(\bworking\s+hours?\b|\boffice\s+hours?\b|ရုံးချိန်|အလုပ်ချိန်)/u', $lower) === 1) {
            return 'working_hours';
        }

        if ($mentionsCctv) {
            return 'cctv_access';
        }

        return 'general_topic';
    }

    /**
     * @return array<int, string>
     */
    protected function detectComparisonSubjects(string $lower): array
    {
        $subjects = [];

        if (preg_match('/(\bemail\s+request\b|\bmail\s+request\b|\borg\s+email\b|\bcompany\s+email\b|အီးမေးလ်\s*လျှောက်|မေးလ်\s*လျှောက်)/u', $lower) === 1) {
            $subjects[] = 'organizational_email_account';
        }
        if (preg_match('/(\bcctv\b|ကင်မရာ)/u', $lower) === 1) {
            $subjects[] = 'cctv_access';
        }
        if (preg_match('/(\bticket\b|\bhelpdesk\b)/u', $lower) === 1) {
            $subjects[] = 'it_ticket';
        }
        if (preg_match('/(\boutlook\b|\bthunderbird\b|\bwindows\s+email\b)/u', $lower) === 1) {
            $subjects[] = 'email_client_setup';
        }

        return array_values(array_unique($subjects));
    }

    /**
     * Extract meaningful contextual terms (preserving English technical words & Burmese domain nouns,
     * excluding interrogative boilerplate and raw email addresses).
     *
     * @param  array<int, string>  $explicitEmails
     * @return array<int, string>
     */
    protected function extractContextualTerms(string $semanticQuery, array $explicitEmails): array
    {
        $working = mb_strtolower($semanticQuery, 'UTF-8');

        // Remove explicit email literals before tokenizing so domain suffixes aren't split into noisy tokens
        foreach ($explicitEmails as $email) {
            $working = str_replace($email, ' ', $working);
        }

        foreach (self::MYANMAR_INTERROGATIVE_PHRASES as $phrase) {
            $working = str_replace($phrase, ' ', $working);
        }

        $rawTokens = preg_split('/[\s,.;:?!()\[\]"\'\/|]+/u', $working) ?: [];
        $terms = [];

        foreach ($rawTokens as $token) {
            $token = trim($token, "-_\u{200B}\u{FEFF}");
            if ($token === '' || mb_strlen($token, 'UTF-8') < 2) {
                continue;
            }
            if (in_array($token, self::ENGLISH_STOPWORDS, true) || in_array($token, self::MYANMAR_STOPWORDS, true)) {
                continue;
            }
            $terms[] = $token;
        }

        return array_values(array_unique($terms));
    }

    /**
     * Build a clean normalized query string for retrieval without losing intent or key terms.
     *
     * @param  array<int, string>  $contextualTerms
     * @param  array<int, string>  $explicitEmails
     */
    protected function buildNormalizedQuery(string $semanticQuery, array $contextualTerms, array $explicitEmails): string
    {
        $parts = array_merge($contextualTerms, $explicitEmails);
        $normalized = trim(implode(' ', array_values(array_unique($parts))));

        return $normalized !== '' ? $normalized : trim($semanticQuery);
    }

    /**
     * Determine whether the query is asking about an internal company policy, SOP, or IT/HR procedure
     * (used by Workspace AI Chat to avoid hallucinating internal procedures when RAG evidence is insufficient).
     *
     * @param  array<int, string>  $explicitEmails
     */
    protected function isCompanyProcedureQuery(
        string $lower,
        string $intent,
        string $mainEntity,
        array $explicitEmails
    ): bool {
        if (in_array($mainEntity, [
            'organizational_email_account',
            'cctv_access',
            'email_client_setup',
            'email_sending',
            'it_ticket',
            'leave_policy',
            'working_hours',
        ], true)) {
            return true;
        }

        if (str_starts_with($mainEntity, 'comparison:')) {
            return true;
        }

        if ($explicitEmails !== []) {
            return true;
        }

        if (in_array($intent, [
            QueryAnalysisDTO::INTENT_PROCEDURE,
            QueryAnalysisDTO::INTENT_SETUP,
            QueryAnalysisDTO::INTENT_COMMUNICATION,
            QueryAnalysisDTO::INTENT_POLICY,
        ], true)) {
            return preg_match('/(\bcompany\b|\borg\b|\borganization\b|\bcorporate\b|\binternal\b|\bpolicy\b|\bguideline\b|\bsop\b|\brequest\b|\bcctv\b|\bemail\b|\bmail\b|\boutlook\b|\bthunderbird\b|\bit\b|\bhr\b|\bleave\b|\bticket\b|\bhandbook\b|ကုမ္ပဏီ|ဌာန|လုပ်ထုံးလုပ်နည်း|စည်းကမ်း|လျှောက်|ခွင့်)/u', $lower) === 1;
        }

        return false;
    }
}
