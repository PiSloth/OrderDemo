<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\DTOs\DocumentChunkDTO;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\Models\CompanyDocument;

class DocumentClassifierService
{
    public function __construct(
        protected ?MyanmarTextEncodingService $encodingService = null,
    ) {
        $this->encodingService ??= new MyanmarTextEncodingService;
    }

    /**
     * Deterministic-first document classification producing business subject, document type,
     * and primary language metadata used strictly as a SOFT ranking boost in HybridSearchService.
     *
     * @param  array<int, DocumentChunkDTO>  $chunks
     * @return array{
     *   ai_document_type: string,
     *   ai_subject: string,
     *   ai_primary_language: string
     * }
     */
    public function classify(CompanyDocument $document, ExtractedDocument $extracted, array $chunks): array
    {
        $title = mb_strtolower((string) $document->title, 'UTF-8');
        $headings = [];
        foreach ($chunks as $chunk) {
            if ($chunk->sectionTitle !== null && trim($chunk->sectionTitle) !== '') {
                $headings[] = $chunk->sectionTitle;
            }
            if (count($headings) >= 30) {
                break;
            }
        }
        $headingsText = mb_strtolower(implode(' ', array_unique($headings)), 'UTF-8');
        $contentSample = mb_strtolower(mb_substr($extracted->fullText(), 0, 8000, 'UTF-8'), 'UTF-8');
        $headerSignal = $title . ' ' . $headingsText;
        $combined = $headerSignal . ' ' . $contentSample;

        $encodingInfo = $this->encodingService->inspect($extracted->fullText());
        $language = $encodingInfo['language'];

        $documentType = $this->detectDocumentType($headerSignal, $combined);
        $subject = $this->detectSubject($headerSignal, $combined, $document);

        return [
            'ai_document_type' => $documentType,
            'ai_subject' => mb_substr($subject, 0, 120, 'UTF-8'),
            'ai_primary_language' => $language,
        ];
    }

    protected function detectDocumentType(string $headerSignal, string $combined): string
    {
        if (preg_match('/(\brequest\s+procedure\b|\baccess\s+request\b|\bapplication\s+procedure\b|\baccount\s+request\b|လျှောက်ထားခြင်း|တောင်းခံ)/u', $headerSignal) === 1) {
            return 'request_procedure';
        }

        if (preg_match('/(\bsetup\s+guide\b|\bconfiguration\b|\binstall(?:ation)?\s+guide\b|\buser\s+guide\b|\bhow\s+to\s+configure\b|\bimap\b|\bsmtp\b|\boutlook\b|\bthunderbird\b)/u', $headerSignal) === 1) {
            return 'technical_guide';
        }

        if (preg_match('/(\bhandbook\b|\bmanual\b)/u', $headerSignal) === 1) {
            return 'handbook';
        }

        if (preg_match('/(\bpolicy\b|\bpolicies\b|မူဝါဒ|စည်းကမ်း)/u', $headerSignal) === 1) {
            return 'policy';
        }

        if (preg_match('/(\bprocedure\b|\bsop\b|\bguideline\b|\bticket\b|\bworkflow\b|လုပ်ထုံးလုပ်နည်း)/u', $headerSignal) === 1) {
            return 'procedure';
        }

        if (preg_match('/(\bpolicy\b|\bpolicies\b|မူဝါဒ)/u', $combined) === 1) {
            return 'policy';
        }

        if (preg_match('/(\bprocedure\b|\bsop\b|လုပ်ထုံးလုပ်နည်း)/u', $combined) === 1) {
            return 'procedure';
        }

        return 'general';
    }

    protected function detectSubject(string $headerSignal, string $combined, CompanyDocument $document): string
    {
        if (preg_match('/(\bcctv\b|ကင်မရာ)/u', $headerSignal) === 1) {
            return 'cctv_access';
        }

        if (preg_match('/(\bemail\s+account\s+(?:creation|request|provisioning|policy)\b|\borg(?:anization(?:al)?)?\s+email\s+(?:request|account|creation)\b|\bcompany\s+email\s+(?:request|account|creation)\b|\bcorporate\s+email\s+(?:request|account|creation)\b)/u', $headerSignal) === 1) {
            return 'organizational_email_account';
        }

        if (preg_match('/(\bemail\s+(?:setup|config|configuration)\b|\bmail\s+setup\b|\boutlook\b|\bthunderbird\b|\bwindows\s+(?:email|mail)\b)/u', $headerSignal) === 1) {
            return 'email_client_setup';
        }

        if (preg_match('/(\bhow\s+to\s+send\s+(?:an\s+)?email\b|\bemail\s+sending\b|\bsend\s+email\b|email\s*ပို့နည်း|အီးမေးလ်\s*ပေးပို့နည်း)/u', $headerSignal) === 1) {
            return 'email_sending';
        }

        if (preg_match('/(\bticket\b|\bhelpdesk\b|\bit\s+task\b|\bissue\s+tracker\b)/u', $headerSignal) === 1) {
            return 'it_support';
        }

        if (preg_match('/(\bleave\b|\bmedical\s+leave\b|\bannual\s+leave\b|ခွင့်)/u', $headerSignal) === 1) {
            return 'hr_leave_policy';
        }

        if (preg_match('/(\battendance\b|\bovertime\b|\bworking\s+hours?\b|ရုံးချိန်|အချိန်ပို)/u', $headerSignal) === 1) {
            return 'hr_attendance_policy';
        }

        if (preg_match('/(\bhr\s+policy\b|\bhuman\s+resources?\b|\bemployee\s+handbook\b|ဝန်ထမ်း)/u', $headerSignal) === 1) {
            return 'hr_policy';
        }

        if (preg_match('/(\bfinance\b|\bexpense\b|\bpayment\b|\bbudget\b|\baccounting\b|ဘဏ္ဍာရေး)/u', $headerSignal) === 1) {
            return 'finance_policy';
        }

        if (preg_match('/(\bit\s+policy\b|\bcybersecurity\b|\binformation\s+security\b|\baccess\s+control\b)/u', $headerSignal) === 1) {
            return 'it_policy';
        }

        // Fall back to department-based subject
        $deptName = mb_strtolower(trim((string) ($document->department?->name ?? '')), 'UTF-8');
        if ($deptName !== '') {
            $slug = preg_replace('/[^a-z0-9]+/', '_', $deptName) ?? '';
            if (trim($slug, '_') !== '') {
                return trim($slug, '_') . '_general';
            }
        }

        return preg_match('/\bcctv\b/u', $combined) === 1 ? 'cctv_access' : 'general';
    }
}
