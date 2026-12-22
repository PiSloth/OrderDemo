<?php

namespace App\Services\Excellent;

use App\AI\DTOs\AIRequest;
use App\AI\Services\AIService;
use App\AI\Services\AISettingsService;
use App\AI\Services\AIUsageService;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

class ItErpIssueAiReportService
{
    public function __construct(
        protected ItErpIssueReportService $erpIssueReportService,
        protected AIService $aiService,
        protected AISettingsService $settingsService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * Analyze ERP issue titles and descriptions using AI (ignoring priority & existing category).
     * AI designs new mutually exclusive categories and assigns every ticket ID; server enriches each
     * AI category with exact DB metrics: New Created, Finished (This Period), Finished (Past Period),
     * Total Finished, and Root Causes from closed issues.
     */
    public function generateReport(
        User $user,
        Carbon $startDate,
        Carbon $endDate,
        ?int $locationId = null,
        string $language = 'my',
        int $limit = 150
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $resolvedLanguage = in_array($language, ['en', 'my', 'bilingual'], true) ? $language : 'my';

        $extracted = $this->erpIssueReportService->getFilteredIssuesForAi(
            startDate: $startDate,
            endDate: $endDate,
            locationId: $locationId,
            limit: $limit,
        );

        $meta = [
            'start_date' => $startDate->copy()->timezone($tz)->toDateString(),
            'end_date' => $endDate->copy()->timezone($tz)->toDateString(),
            'location_id' => $locationId,
            'language' => $resolvedLanguage,
            'total_matching_issues' => $extracted['total_matching'],
            'analyzed_issue_count' => $extracted['analyzed_count'],
            'truncated' => $extracted['truncated'],
        ];

        if ($extracted['analyzed_count'] === 0) {
            return [
                'empty' => true,
                'message' => 'No ERP issues created or closed in the selected date range and location to analyze.',
                'meta' => $meta,
                'report_title' => null,
                'key_findings' => [],
                'ai_categories' => [],
                'decision_requests' => [],
            ];
        }

        if (Schema::hasTable('ai_usage_logs')) {
            $this->usageService->assertWithinUserLimits($user, $this->settingsService);
        }

        $languageInstruction = match ($resolvedLanguage) {
            'my' => 'Write all report text (report_title, key_findings, category_name, frequent_errors, how_to_fix, decision_title, reason, suggested_fix_steps, recommended_owner, expected_outcome) in clear, professional Myanmar Unicode (Burmese). Keep ticket excerpts faithful to the user\'s original words.',
            'bilingual' => 'Write all report fields in concise English followed by a brief Myanmar Unicode explanation in parentheses or after " / ". Keep ticket excerpts faithful to the user\'s original words.',
            default => 'Write all report text in clear, concise, executive English. Keep ticket excerpts faithful to the user\'s original words (including Myanmar words if written by the user).',
        };

        $systemPrompt = implode("\n", [
            'You are a Senior ERP & IT Management Analyst preparing a formal **Management Decision Request Report** for an IT Manager.',
            'Users submit ERP issues using informal, human-written titles and descriptions (English, Myanmar, or mixed text).',
            'STRICT ANALYSIS RULES:',
            '1. Do NOT consider user-input priority or any pre-existing issue category/module. They are intentionally omitted.',
            '2. Trace ONLY the raw user-written title and description to group recurring problems.',
            '3. Design and create your own clean, mutually exclusive AI-generated categories (ai_categories) purely from the issue descriptions.',
            '4. Assign EVERY input issue ID to EXACTLY ONE category via ticket_ids so the server can compute exact New Created, Finished (This/Past Period), and Root Cause counts.',
            '5. NEVER write plain paragraphs. Every finding, error, fix, and decision justification MUST be a short, scannable, suggestive list item (e.g., "We suggest...", "Recommend...", "Consider...", "Approve...").',
            '6. Clearly highlight which errors occur most frequently and how to fix or prevent them.',
            '7. Include explicit decision_requests for management approval.',
            $languageInstruction,
            '',
            'Return STRICTLY valid JSON (no markdown fences, no extra prose) with this exact structure:',
            '{',
            '  "report_title": "ERP Issues Management Decision Request Report — <period>",',
            '  "key_findings": [',
            '    "Short suggestive bullet naming the #1 most frequent AI category and issue count",',
            '    "Short bullet highlighting recurring ERP errors or department hotspots"',
            '  ],',
            '  "ai_categories": [',
            '    {',
            '      "category_name": "AI-created category name based on issue descriptions",',
            '      "ticket_ids": [1, 2],',
            '      "frequent_errors": [',
            '        "Concise bullet describing recurring error #1 found in user text"',
            '      ],',
            '      "how_to_fix": [',
            '        "Suggestive fix #1 (e.g., Recommend reviewing sync retry job...)"',
            '      ],',
            '      "user_evidence": [',
            '        { "ticket_id": 1, "excerpt": "Short faithful quote from user title/description" }',
            '      ]',
            '    }',
            '  ],',
            '  "decision_requests": [',
            '    {',
            '      "decision_title": "Clear approval request (e.g., Approve Odoo sync monitoring upgrade)",',
            '      "reason": "One short line backed by frequent issue count",',
            '      "suggested_fix_steps": [',
            '        "Suggestive step 1 after approval"',
            '      ],',
            '      "recommended_owner": "ERP Engineering Team",',
            '      "expected_outcome": "One short line stating expected improvement"',
            '    }',
            '  ]',
            '}',
            '',
            'Validation Rules:',
            '- Every input ticket id must appear in exactly one ai_categories[].ticket_ids array.',
            '- Do NOT include priority or severity ratings.',
            '- Include up to 3 faithful user_evidence excerpts per ai_category referencing real ticket IDs.',
        ]);

        $userPayload = [
            'report_period' => $meta['start_date'] . ' to ' . $meta['end_date'],
            'analyzed_issue_count' => $extracted['analyzed_count'],
            'issues' => $extracted['ai_tickets'],
        ];

        $request = new AIRequest(
            model: $this->aiService->defaultModel(),
            messages: [
                [
                    'role' => 'user',
                    'content' => json_encode($userPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                ],
            ],
            systemPrompt: $systemPrompt,
            maxOutputTokens: 3200,
            userIdentifier: (string) $user->id,
            contextMetadata: [
                'feature' => 'excellent_it_erp_issue_ai_report',
                'start_date' => $meta['start_date'],
                'end_date' => $meta['end_date'],
                'language' => $resolvedLanguage,
            ],
            temperature: 0.2,
            responseFormat: 'json_object',
        );

        $response = $this->aiService->generate($request);
        $parsed = $this->parseJsonContent((string) $response->content);
        $normalized = $this->normalizeAndEnrichReport(
            $parsed,
            $extracted['issue_stats_map'],
            $meta
        );

        return [
            'empty' => false,
            'meta' => [
                ...$meta,
                'model' => $response->model,
                'provider' => $response->provider,
                'generated_at' => now()->timezone($tz)->format('Y-m-d H:i'),
            ],
            'report_title' => $normalized['report_title'],
            'key_findings' => $normalized['key_findings'],
            'ai_categories' => $normalized['ai_categories'],
            'decision_requests' => $normalized['decision_requests'],
        ];
    }

    protected function parseJsonContent(string $content): array
    {
        $trimmed = trim($content);
        if (preg_match('/^```(?:json)?\s*(.*?)\s*```$/is', $trimmed, $m)) {
            $trimmed = trim($m[1]);
        }

        $decoded = json_decode($trimmed, true);
        if (!is_array($decoded)) {
            $firstBrace = strpos($trimmed, '{');
            $lastBrace = strrpos($trimmed, '}');
            if ($firstBrace !== false && $lastBrace !== false && $lastBrace > $firstBrace) {
                $slice = substr($trimmed, $firstBrace, $lastBrace - $firstBrace + 1);
                $decoded = json_decode($slice, true);
            }
        }

        if (!is_array($decoded)) {
            throw new RuntimeException('AI response could not be parsed as valid JSON.');
        }

        return $decoded;
    }

    protected function normalizeStringList(mixed $items): array
    {
        if (!is_array($items)) {
            return [];
        }
        $result = [];
        foreach ($items as $item) {
            $text = trim((string) $item);
            if ($text !== '') {
                $result[] = $text;
            }
        }
        return $result;
    }

    /**
     * Enrich each AI-generated category with exact DB counts (New Created, Finished This/Past Period,
     * Total Finished, Root Causes, Affected Departments) from issue_stats_map.
     */
    protected function normalizeAndEnrichReport(array $raw, array $issueStatsMap, array $meta): array
    {
        $defaultTitle = "ERP Issues Management Decision Request Report ({$meta['start_date']} to {$meta['end_date']})";
        $reportTitle = trim((string) ($raw['report_title'] ?? '')) ?: $defaultTitle;
        $keyFindings = $this->normalizeStringList($raw['key_findings'] ?? []);

        $assignedIds = [];
        $enrichedCategories = [];
        $totalNewCreatedInAnalyzed = 0;
        foreach ($issueStatsMap as $stats) {
            if ($stats['is_new_created']) {
                $totalNewCreatedInAnalyzed++;
            }
        }
        $totalAnalyzed = max(1, count($issueStatsMap));

        $buildStats = function (array $validIds) use ($issueStatsMap, $totalNewCreatedInAnalyzed, $totalAnalyzed): array {
            $newCreated = 0;
            $finishedThis = 0;
            $finishedPast = 0;
            $rcCounts = [];
            $deptSet = [];

            foreach ($validIds as $id) {
                $s = $issueStatsMap[$id];
                if ($s['is_new_created']) {
                    $newCreated++;
                }
                if ($s['is_finished_this_period']) {
                    $finishedThis++;
                }
                if ($s['is_finished_past_period']) {
                    $finishedPast++;
                }
                foreach ($s['root_causes'] as $rc) {
                    $rcCounts[$rc] = ($rcCounts[$rc] ?? 0) + 1;
                }
                if ($s['department'] !== '') {
                    $deptSet[$s['department']] = true;
                }
            }

            arsort($rcCounts);
            $rootCauses = [];
            foreach ($rcCounts as $rcName => $rcCnt) {
                $rootCauses[] = ['name' => (string) $rcName, 'count' => (int) $rcCnt];
            }

            $ticketCount = count($validIds);
            $sharePct = $totalNewCreatedInAnalyzed > 0
                ? round(($newCreated / $totalNewCreatedInAnalyzed) * 100, 1)
                : round(($ticketCount / $totalAnalyzed) * 100, 1);

            return [
                'ticket_count' => $ticketCount,
                'new_created' => $newCreated,
                'share_pct' => $sharePct,
                'finished_this_period' => $finishedThis,
                'finished_past_period' => $finishedPast,
                'total_finished' => $finishedThis + $finishedPast,
                'root_causes' => $rootCauses,
                'affected_departments' => array_keys($deptSet),
            ];
        };

        if (is_array($raw['ai_categories'] ?? null)) {
            foreach ($raw['ai_categories'] as $item) {
                if (!is_array($item)) {
                    continue;
                }

                $validIds = [];
                if (is_array($item['ticket_ids'] ?? null)) {
                    foreach ($item['ticket_ids'] as $rawId) {
                        if (!is_numeric($rawId)) {
                            continue;
                        }
                        $id = (int) $rawId;
                        if (isset($issueStatsMap[$id]) && !isset($assignedIds[$id])) {
                            $assignedIds[$id] = true;
                            $validIds[] = $id;
                        }
                    }
                }

                $evidence = [];
                if (is_array($item['user_evidence'] ?? null)) {
                    foreach (array_slice($item['user_evidence'], 0, 5) as $ev) {
                        if (!is_array($ev)) {
                            continue;
                        }
                        $excerpt = trim((string) ($ev['excerpt'] ?? ''));
                        if ($excerpt === '') {
                            continue;
                        }
                        $evidence[] = [
                            'ticket_id' => isset($ev['ticket_id']) && is_numeric($ev['ticket_id'])
                                ? (int) $ev['ticket_id']
                                : null,
                            'excerpt' => $excerpt,
                        ];
                    }
                }

                $stats = $buildStats($validIds);
                $enrichedCategories[] = [
                    'category_name' => trim((string) ($item['category_name'] ?? 'Uncategorized Pattern')),
                    ...$stats,
                    'frequent_errors' => $this->normalizeStringList($item['frequent_errors'] ?? []),
                    'how_to_fix' => $this->normalizeStringList($item['how_to_fix'] ?? []),
                    'user_evidence' => $evidence,
                ];
            }
        }

        // Capture any input IDs omitted by the AI so totals always reconcile 100%
        $unassignedIds = [];
        foreach (array_keys($issueStatsMap) as $id) {
            if (!isset($assignedIds[$id])) {
                $unassignedIds[] = $id;
            }
        }
        if (!empty($unassignedIds)) {
            $stats = $buildStats($unassignedIds);
            $enrichedCategories[] = [
                'category_name' => 'Other User-Reported Issues',
                ...$stats,
                'frequent_errors' => ['Issues not grouped under a primary AI category in this run.'],
                'how_to_fix' => ['Consider reviewing these tickets individually during the IT weekly review.'],
                'user_evidence' => [],
            ];
        }

        usort($enrichedCategories, function (array $a, array $b) {
            return $b['new_created'] <=> $a['new_created']
                ?: $b['total_finished'] <=> $a['total_finished']
                ?: $b['ticket_count'] <=> $a['ticket_count']
                ?: strcmp($a['category_name'], $b['category_name']);
        });

        $decisionRequests = [];
        if (is_array($raw['decision_requests'] ?? null)) {
            foreach ($raw['decision_requests'] as $item) {
                if (!is_array($item)) {
                    continue;
                }
                $title = trim((string) ($item['decision_title'] ?? ''));
                if ($title === '') {
                    continue;
                }
                $decisionRequests[] = [
                    'decision_title' => $title,
                    'reason' => trim((string) ($item['reason'] ?? '')),
                    'suggested_fix_steps' => $this->normalizeStringList($item['suggested_fix_steps'] ?? []),
                    'recommended_owner' => trim((string) ($item['recommended_owner'] ?? 'ERP / IT Team')),
                    'expected_outcome' => trim((string) ($item['expected_outcome'] ?? '')),
                ];
            }
        }

        return [
            'report_title' => $reportTitle,
            'key_findings' => $keyFindings,
            'ai_categories' => $enrichedCategories,
            'decision_requests' => $decisionRequests,
        ];
    }
}
