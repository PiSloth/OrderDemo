<?php

namespace App\AI\SqlIntelligence\Tools;

class SqlIntelligenceToolRegistry
{
    /**
     * Return the 5 OpenAI Responses API function tool definitions for Business SQL Intelligence.
     *
     * @return array<int, array<string, mixed>>
     */
    public function definitions(): array
    {
        return [
            [
                'type' => 'function',
                'name' => 'get_available_metrics',
                'description' => 'List verified business metrics the authenticated employee is authorized to inspect, optionally filtered by domain.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'domain' => [
                            'type' => 'string',
                            'description' => 'Optional domain filter (e.g. sales, sale_kpi, order, kpi, todo, erp_issue).',
                        ],
                    ],
                    'required' => [],
                    'additionalProperties' => false,
                ],
            ],
            [
                'type' => 'function',
                'name' => 'get_metric_definition',
                'description' => 'Retrieve the official business definition, formula, allowed dimensions, and filters for a specific metric key.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'metric_key' => [
                            'type' => 'string',
                            'description' => 'Unique metric key from get_available_metrics.',
                        ],
                    ],
                    'required' => ['metric_key'],
                    'additionalProperties' => false,
                ],
            ],
            [
                'type' => 'function',
                'name' => 'find_approved_query',
                'description' => 'Search approved, parameterized business queries available to the authenticated user.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'search' => [
                            'type' => 'string',
                            'description' => 'Optional keyword to match query key, title, or description.',
                        ],
                        'domain' => [
                            'type' => 'string',
                            'description' => 'Optional domain filter.',
                        ],
                    ],
                    'required' => [],
                    'additionalProperties' => false,
                ],
            ],
            [
                'type' => 'function',
                'name' => 'execute_approved_analysis',
                'description' => 'Execute an approved query definition with validated parameters. Laravel enforces permissions, branch/department scope, caching, and row limits.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'query_key' => [
                            'type' => 'string',
                            'description' => 'Unique approved query key from find_approved_query.',
                        ],
                        'parameters' => [
                            'type' => 'object',
                            'description' => 'Optional query parameters (date_from, date_to, branch_id, department_id, limit).',
                            'properties' => [
                                'date_from' => ['type' => 'string'],
                                'date_to' => ['type' => 'string'],
                                'branch_id' => ['type' => 'integer'],
                                'department_id' => ['type' => 'integer'],
                                'limit' => ['type' => 'integer'],
                            ],
                        ],
                    ],
                    'required' => ['query_key'],
                    'additionalProperties' => false,
                ],
            ],
            [
                'type' => 'function',
                'name' => 'compare_periods',
                'description' => 'Run an approved query across two date periods (current vs previous) and return verified numeric deltas and percentage changes.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'query_key' => [
                            'type' => 'string',
                            'description' => 'Unique approved query key from find_approved_query.',
                        ],
                        'current_from' => ['type' => 'string', 'description' => 'Current period start date (YYYY-MM-DD).'],
                        'current_to' => ['type' => 'string', 'description' => 'Current period end date (YYYY-MM-DD).'],
                        'previous_from' => ['type' => 'string', 'description' => 'Previous period start date (YYYY-MM-DD).'],
                        'previous_to' => ['type' => 'string', 'description' => 'Previous period end date (YYYY-MM-DD).'],
                        'parameters' => [
                            'type' => 'object',
                            'description' => 'Optional extra filter parameters (branch_id, department_id, limit).',
                        ],
                    ],
                    'required' => ['query_key', 'current_from', 'current_to', 'previous_from', 'previous_to'],
                    'additionalProperties' => false,
                ],
            ],
        ];
    }

    /**
     * @return array<int, string>
     */
    public function toolNames(): array
    {
        return array_map(static fn (array $t): string => (string) $t['name'], $this->definitions());
    }
}
