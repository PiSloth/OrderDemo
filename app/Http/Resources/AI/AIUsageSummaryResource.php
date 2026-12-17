<?php

namespace App\Http\Resources\AI;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AIUsageSummaryResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'period_days' => (int) ($this->resource['period_days'] ?? 30),
            'total_requests' => (int) ($this->resource['total_requests'] ?? 0),
            'succeeded_requests' => (int) ($this->resource['succeeded_requests'] ?? 0),
            'failed_requests' => (int) ($this->resource['failed_requests'] ?? 0),
            'input_tokens' => (int) ($this->resource['input_tokens'] ?? 0),
            'output_tokens' => (int) ($this->resource['output_tokens'] ?? 0),
            'total_tokens' => (int) ($this->resource['total_tokens'] ?? 0),
            'estimated_cost' => $this->resource['estimated_cost'] ?? null,
            'currency' => (string) ($this->resource['currency'] ?? 'USD'),
            'pricing_available' => (bool) ($this->resource['pricing_available'] ?? false),
            'by_model' => $this->resource['by_model'] ?? [],
        ];
    }
}
