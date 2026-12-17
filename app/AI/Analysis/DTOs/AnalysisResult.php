<?php

namespace App\AI\Analysis\DTOs;

final readonly class AnalysisResult
{
    /**
     * @param  array<string, mixed>  $summaryMetrics
     * @param  array<int, array<string, mixed>>  $rows
     * @param  array<string, mixed>  $period
     * @param  array<string, mixed>  $scopeApplied
     * @param  array<string, mixed>|null  $chart
     * @param  array<string, mixed>  $metadata
     */
    public function __construct(
        public string $datasetId,
        public string $analysisId,
        public string $title,
        public array $summaryMetrics,
        public array $rows,
        public array $period,
        public array $scopeApplied,
        public ?array $chart = null,
        public array $metadata = [],
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'source_dataset' => $this->datasetId,
            'source_analysis' => $this->analysisId,
            'title' => $this->title,
            'period' => $this->period,
            'scope_applied' => $this->scopeApplied,
            'summary_metrics' => $this->summaryMetrics,
            'row_count' => count($this->rows),
            'rows' => $this->rows,
            'chart' => $this->chart,
            'metadata' => $this->metadata,
        ];
    }
}
