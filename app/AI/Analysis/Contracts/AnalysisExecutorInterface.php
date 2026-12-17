<?php

namespace App\AI\Analysis\Contracts;

use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\Models\User;

interface AnalysisExecutorInterface
{
    /**
     * Execute a validated, authorized analysis capability and return a traceable AnalysisResult.
     *
     * @param  array<string, mixed>  $parameters  Validated parameters (date_from, date_to, limit, etc.)
     * @param  array{level: string, branch_id: int|null, user_id: int|null, department_id: int|null}  $scope
     */
    public function execute(
        AnalysisDefinition $analysis,
        User $user,
        array $parameters,
        array $scope
    ): AnalysisResult;
}
