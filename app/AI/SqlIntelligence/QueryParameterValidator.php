<?php

namespace App\AI\SqlIntelligence;

use App\AI\Analysis\Exceptions\AnalysisException;
use App\Models\AI\AIQueryDefinition;
use Carbon\Carbon;

class QueryParameterValidator
{
    /**
     * Validate and normalize runtime parameters against the query definition's parameter_schema.
     *
     * @param  array<string, mixed>  $rawParameters
     * @return array<string, mixed>
     */
    public function validateAndNormalize(AIQueryDefinition $query, array $rawParameters): array
    {
        $schema = is_array($query->parameter_schema) ? $query->parameter_schema : [];
        $hardMaxRows = min(
            (int) $query->max_rows,
            (int) config('ai.sql_intelligence.max_rows', 200)
        );

        $normalized = [];

        // Reject unknown parameters not defined in schema or standard control keys
        $allowedKeys = array_unique(array_merge(
            array_keys($schema),
            ['date_from', 'date_to', 'branch_id', 'department_id', 'limit']
        ));

        foreach (array_keys($rawParameters) as $key) {
            if (! in_array((string) $key, $allowedKeys, true)) {
                throw new AnalysisException(
                    AnalysisException::CODE_INVALID_PARAMETERS,
                    "Parameter [{$key}] is not allowed for query [{$query->key}].",
                    422
                );
            }
        }

        // Validate schema-declared parameters
        foreach ($schema as $paramName => $rules) {
            if (! is_array($rules)) {
                continue;
            }

            $provided = array_key_exists($paramName, $rawParameters) && $rawParameters[$paramName] !== null && $rawParameters[$paramName] !== '';
            $required = (bool) ($rules['required'] ?? false);

            if (! $provided) {
                if (array_key_exists('default', $rules)) {
                    $normalized[$paramName] = $rules['default'];
                } elseif ($required) {
                    throw new AnalysisException(
                        AnalysisException::CODE_INVALID_PARAMETERS,
                        "Required parameter [{$paramName}] is missing.",
                        422
                    );
                }
                continue;
            }

            $normalized[$paramName] = $this->coerceValue($paramName, $rawParameters[$paramName], $rules);
        }

        // Standard date range normalization
        $defaultDays = (int) ($query->query_config['default_date_range_days'] ?? 30);
        $hasDateColumn = ! empty($query->query_config['date_column']) || $query->query_type === AIQueryDefinition::TYPE_EXECUTOR;

        if ($hasDateColumn || isset($rawParameters['date_from']) || isset($rawParameters['date_to'])) {
            $toRaw = $rawParameters['date_to'] ?? ($normalized['date_to'] ?? null);
            $fromRaw = $rawParameters['date_from'] ?? ($normalized['date_from'] ?? null);

            $to = $toRaw !== null && $toRaw !== ''
                ? $this->parseDate('date_to', $toRaw)
                : now()->toDateString();

            $from = $fromRaw !== null && $fromRaw !== ''
                ? $this->parseDate('date_from', $fromRaw)
                : Carbon::parse($to)->subDays(max(1, $defaultDays - 1))->toDateString();

            if (Carbon::parse($from)->gt(Carbon::parse($to))) {
                throw new AnalysisException(
                    AnalysisException::CODE_INVALID_PARAMETERS,
                    'date_from cannot be after date_to.',
                    422
                );
            }

            if (Carbon::parse($from)->diffInDays(Carbon::parse($to)) > 366) {
                throw new AnalysisException(
                    AnalysisException::CODE_INVALID_PARAMETERS,
                    'Date range cannot exceed 366 days.',
                    422
                );
            }

            $normalized['date_from'] = $from;
            $normalized['date_to'] = $to;
        }

        // Standard scope filter hints (re-validated against user scope in QueryExecutionService)
        foreach (['branch_id', 'department_id'] as $idKey) {
            if (isset($rawParameters[$idKey]) && $rawParameters[$idKey] !== '') {
                if (! is_numeric($rawParameters[$idKey]) || (int) $rawParameters[$idKey] < 1) {
                    throw new AnalysisException(
                        AnalysisException::CODE_INVALID_PARAMETERS,
                        "Parameter [{$idKey}] must be a positive integer.",
                        422
                    );
                }
                $normalized[$idKey] = (int) $rawParameters[$idKey];
            }
        }

        // Limit enforcement
        $requestedLimit = $rawParameters['limit'] ?? ($normalized['limit'] ?? $hardMaxRows);
        if (! is_numeric($requestedLimit) || (int) $requestedLimit < 1) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                'Parameter [limit] must be a positive integer.',
                422
            );
        }
        $normalized['limit'] = min((int) $requestedLimit, $hardMaxRows);

        ksort($normalized);

        return $normalized;
    }

    /**
     * @param  array<string, mixed>  $rules
     */
    protected function coerceValue(string $name, mixed $value, array $rules): mixed
    {
        $type = strtolower((string) ($rules['type'] ?? 'string'));

        $coerced = match ($type) {
            'integer', 'int' => $this->coerceInt($name, $value, $rules),
            'boolean', 'bool' => filter_var($value, FILTER_VALIDATE_BOOL, FILTER_NULL_ON_FAILURE)
                ?? throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Parameter [{$name}] must be a boolean.", 422),
            'date' => $this->parseDate($name, $value),
            'string' => is_scalar($value) ? trim((string) $value)
                : throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Parameter [{$name}] must be a string.", 422),
            default => throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Unsupported schema type [{$type}] for [{$name}].", 422),
        };

        if (isset($rules['enum']) && is_array($rules['enum']) && ! in_array($coerced, $rules['enum'], true)) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                "Parameter [{$name}] must be one of: " . implode(', ', $rules['enum']) . '.',
                422
            );
        }

        return $coerced;
    }

    /**
     * @param  array<string, mixed>  $rules
     */
    protected function coerceInt(string $name, mixed $value, array $rules): int
    {
        if (! is_numeric($value) || (string) (int) $value !== trim((string) $value)) {
            throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Parameter [{$name}] must be an integer.", 422);
        }

        $intVal = (int) $value;
        if (isset($rules['min']) && $intVal < (int) $rules['min']) {
            throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Parameter [{$name}] must be at least {$rules['min']}.", 422);
        }
        if (isset($rules['max']) && $intVal > (int) $rules['max']) {
            throw new AnalysisException(AnalysisException::CODE_INVALID_PARAMETERS, "Parameter [{$name}] must not exceed {$rules['max']}.", 422);
        }

        return $intVal;
    }

    protected function parseDate(string $name, mixed $value): string
    {
        if (! is_string($value) || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', trim($value))) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                "Parameter [{$name}] must be a valid YYYY-MM-DD date.",
                422
            );
        }

        try {
            return Carbon::createFromFormat('Y-m-d', trim($value))->toDateString();
        } catch (\Throwable) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                "Parameter [{$name}] is not a valid calendar date.",
                422
            );
        }
    }
}
