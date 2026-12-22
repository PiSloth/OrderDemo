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

class ItTodoAiReportService
{
    public function __construct(
        protected ItTodoReportService $todoReportService,
        protected AIService $aiService,
        protected AISettingsService $settingsService,
        protected AIUsageService $usageService,
    ) {}

    /**
     * Analyze informal human-written Todo ticket titles and descriptions using AI.
     * Strictly ignores user-input priority and pre-assigned categories; designs new
     * AI-generated categories and returns a list-based Management Decision Request Report.
     */
    public function generateReport(
        User $user,
        Carbon $startDate,
        Carbon $endDate,
        string $scope = 'it',
        ?int $locationId = null,
        string $language = 'my',
        int $limit = 150
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $resolvedScope = $scope === 'all' ? 'all' : 'it';
        $resolvedLanguage = in_array($language, ['en', 'my', 'bilingual'], true) ? $language : 'my';

        $extracted = $this->todoReportService->getFilteredTasksForAi(
            startDate: $startDate,
            endDate: $endDate,
            scope: $resolvedScope,
            locationId: $locationId,
            limit: $limit,
        );

        $meta = [
            'start_date' => $startDate->copy()->timezone($tz)->toDateString(),
            'end_date' => $endDate->copy()->timezone($tz)->toDateString(),
            'scope' => $resolvedScope,
            'location_id' => $locationId,
            'language' => $resolvedLanguage,
            'total_matching_tickets' => $extracted['total_matching'],
            'analyzed_ticket_count' => $extracted['analyzed_count'],
            'truncated' => $extracted['truncated'],
        ];

        if ($extracted['analyzed_count'] === 0) {
            return [
                'empty' => true,
                'message' => 'No tickets found in the selected date range and filter to analyze.',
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
            'You are a Senior IT Management Analyst preparing a formal **Management Decision Request Report** for an IT Manager.',
            'Employees submit support tickets using informal, human-written titles and descriptions (English, Myanmar, or mixed text with typos/shorthand).',
            'STRICT ANALYSIS RULES:',
            '1. Do NOT consider user-input priority or any pre-existing ticket categories. They are intentionally omitted.',
            '2. Trace ONLY the raw user-written task title and description to identify what actually went wrong.',
            '3. Design and create your own clean, mutually exclusive AI-generated categories (ai_categories) purely from the recurring issue patterns in user descriptions.',
            '4. NEVER write long plain paragraphs. Every finding, error, fix, and decision justification MUST be a short, scannable list item written in suggestive, constructive management style (e.g., "We suggest...", "Recommend...", "Consider...", "Approve...").',
            '5. Clearly identify which errors occur most frequently and how the team should fix or prevent them.',
            '6. Frame the final section as explicit decision_requests for management approval (equipment, policy, training, workflow, or staffing decisions backed by ticket counts).',
            $languageInstruction,
            '',
            'Return STRICTLY valid JSON (no markdown fences, no extra prose) with this exact structure:',
            '{',
            '  "report_title": "IT Management Decision Request Report — <period>",',
            '  "key_findings": [',
            '    "Short suggestive bullet naming the #1 most frequent error type and ticket count/share",',
            '    "Short bullet highlighting recurring patterns or hotspot departments/branches"',
            '  ],',
            '  "ai_categories": [',
            '    {',
            '      "category_name": "AI-created category name based on user descriptions",',
            '      "ticket_count": 5,',
            '      "share_pct": 50.0,',
            '      "frequent_errors": [',
            '        "Concise bullet describing recurring error #1 found in user text",',
            '        "Concise bullet describing recurring error #2 found in user text"',
            '      ],',
            '      "how_to_fix": [',
            '        "Suggestive fix #1 (e.g., Recommend auditing router firmware...)",',
            '        "Suggestive fix #2 (e.g., Consider creating a quick user guide...)"',
            '      ],',
            '      "user_evidence": [',
            '        { "ticket_id": 123, "excerpt": "Short faithful quote from user task/description" }',
            '      ],',
            '      "affected_departments": ["Sales Department"]',
            '    }',
            '  ],',
            '  "decision_requests": [',
            '    {',
            '      "decision_title": "Clear approval request (e.g., Approve replacement of Branch 1 counter AP)",',
            '      "reason": "One short line backed by frequent error count from user descriptions",',
            '      "suggested_fix_steps": [',
            '        "Suggestive step 1 after approval",',
            '        "Suggestive step 2 after approval"',
            '      ],',
            '      "recommended_owner": "IT Infrastructure Team",',
            '      "expected_outcome": "One short line stating expected improvement"',
            '    }',
            '  ]',
            '}',
            '',
            'Validation Rules:',
            '- Sort ai_categories descending by ticket_count.',
            '- Sum of ticket_count across ai_categories should equal analyzed_ticket_count.',
            '- Do NOT include priority or severity ratings derived from user input.',
            '- Provide 2 to 5 concise list items in key_findings, frequent_errors, how_to_fix, and decision_requests.',
            '- Include up to 3 faithful user_evidence excerpts per ai_category referencing real ticket IDs from the input.',
        ]);

        $userPayload = [
            'report_period' => $meta['start_date'] . ' to ' . $meta['end_date'],
            'scope' => $resolvedScope === 'it' ? 'IT Department Tickets' : 'All Departments Tickets',
            'analyzed_ticket_count' => $extracted['analyzed_count'],
            'tickets' => $extracted['tickets'],
        ];

        $model = $this->aiService->defaultModel();

        $request = new AIRequest(
            model: $model,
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
                'feature' => 'excellent_it_todo_ai_decision_report',
                'start_date' => $meta['start_date'],
                'end_date' => $meta['end_date'],
                'scope' => $resolvedScope,
                'language' => $resolvedLanguage,
            ],
            temperature: 0.2,
            responseFormat: 'json_object',
        );

        $response = $this->aiService->generate($request);
        $parsed = $this->parseJsonContent((string) $response->content);
        $normalized = $this->normalizeReport($parsed, $extracted['analyzed_count'], $meta);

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

        // Strip optional markdown ```json ... ``` fences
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

    protected function normalizeReport(array $raw, int $analyzedCount, array $meta): array
    {
        $defaultTitle = "IT Management Decision Request Report ({$meta['start_date']} to {$meta['end_date']})";
        $reportTitle = trim((string) ($raw['report_title'] ?? ''));
        if ($reportTitle === '') {
            $reportTitle = $defaultTitle;
        }

        $keyFindings = $this->normalizeStringList($raw['key_findings'] ?? []);

        $aiCategories = [];
        if (is_array($raw['ai_categories'] ?? null)) {
            foreach ($raw['ai_categories'] as $item) {
                if (!is_array($item)) {
                    continue;
                }

                $count = max(0, (int) ($item['ticket_count'] ?? 0));
                $share = isset($item['share_pct']) && is_numeric($item['share_pct'])
                    ? (float) $item['share_pct']
                    : ($analyzedCount > 0 ? ($count / $analyzedCount) * 100 : 0.0);
                $share = round(max(0.0, min(100.0, $share)), 1);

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

                $aiCategories[] = [
                    'category_name' => trim((string) ($item['category_name'] ?? 'Uncategorized Pattern')),
                    'ticket_count' => $count,
                    'share_pct' => $share,
                    'frequent_errors' => $this->normalizeStringList($item['frequent_errors'] ?? []),
                    'how_to_fix' => $this->normalizeStringList($item['how_to_fix'] ?? []),
                    'user_evidence' => $evidence,
                    'affected_departments' => array_values(array_unique($this->normalizeStringList($item['affected_departments'] ?? []))),
                ];
            }
        }

        usort($aiCategories, function (array $a, array $b) {
            return $b['ticket_count'] <=> $a['ticket_count']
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
                    'recommended_owner' => trim((string) ($item['recommended_owner'] ?? 'IT Team')),
                    'expected_outcome' => trim((string) ($item['expected_outcome'] ?? '')),
                ];
            }
        }

        return [
            'report_title' => $reportTitle,
            'key_findings' => $keyFindings,
            'ai_categories' => $aiCategories,
            'decision_requests' => $decisionRequests,
        ];
    }
}
