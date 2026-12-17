<?php

namespace App\AI\Analysis\DTOs;

final readonly class DatasetDefinition
{
    /**
     * @param  array<int, string>  $sourceTables
     * @param  array<int, string>  $dimensions
     * @param  array<int, string>  $metrics
     * @param  array<int, string>  $allowedFilters
     * @param  array<int, string>  $requiredPermissions
     * @param  array<int, string>  $analysisIds
     */
    public function __construct(
        public string $id,
        public string $name,
        public string $description,
        public array $sourceTables,
        public array $dimensions,
        public array $metrics,
        public array $allowedFilters,
        public array $requiredPermissions,
        public array $analysisIds,
        public string $scopeMode = 'branch', // 'branch' | 'self_or_global' | 'global'
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'source_tables' => $this->sourceTables,
            'dimensions' => $this->dimensions,
            'metrics' => $this->metrics,
            'allowed_filters' => $this->allowedFilters,
            'required_permissions' => $this->requiredPermissions,
            'analysis_ids' => $this->analysisIds,
            'scope_mode' => $this->scopeMode,
        ];
    }
}
