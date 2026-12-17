<?php

namespace App\AI\Analysis\DTOs;

final readonly class AnalysisDefinition
{
    /**
     * @param  array<int, string>  $requiredParameters
     * @param  array<int, string>  $allowedDimensions
     * @param  array<int, string>  $allowedMetrics
     * @param  array<int, string>  $requiredPermissions
     */
    public function __construct(
        public string $id,
        public string $datasetId,
        public string $name,
        public string $description,
        public array $requiredParameters,
        public array $allowedDimensions,
        public array $allowedMetrics,
        public int $defaultDateRangeDays,
        public int $maxResultSize,
        public array $requiredPermissions,
        public string $executorClass,
        public ?string $defaultChartType = 'bar', // 'bar' | 'line' | null
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'dataset_id' => $this->datasetId,
            'name' => $this->name,
            'description' => $this->description,
            'required_parameters' => $this->requiredParameters,
            'allowed_dimensions' => $this->allowedDimensions,
            'allowed_metrics' => $this->allowedMetrics,
            'default_date_range_days' => $this->defaultDateRangeDays,
            'max_result_size' => $this->maxResultSize,
            'required_permissions' => $this->requiredPermissions,
            'default_chart_type' => $this->defaultChartType,
        ];
    }
}
