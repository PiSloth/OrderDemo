<?php

namespace App\AI\Analysis\Services;

use App\AI\Analysis\Contracts\AnalysisExecutorInterface;
use App\AI\Analysis\DTOs\AnalysisDefinition;
use App\AI\Analysis\DTOs\AnalysisResult;
use App\AI\Analysis\Exceptions\AnalysisException;
use App\AI\Analysis\Registry\AnalysisRegistry;
use App\AI\Analysis\Registry\DatasetRegistry;
use App\AI\Analysis\Security\AnalysisAuthorizationService;
use App\Models\AI\AIAnalysisLog;
use App\Models\AI\AIConversation;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\Validator;
use Throwable;

class AnalysisRunnerService
{
    public function __construct(
        protected DatasetRegistry $datasetRegistry,
        protected AnalysisRegistry $analysisRegistry,
        protected AnalysisAuthorizationService $authService,
    ) {}

    /**
     * Validate, authorize, execute, cap rows, and audit-log a predefined analysis.
     *
     * @param  array<string, mixed>  $rawParameters
     */
    public function run(
        User $user,
        string $analysisId,
        array $rawParameters = [],
        ?AIConversation $conversation = null
    ): AnalysisResult {
        $startedAt = microtime(true);
        $analysis = $this->analysisRegistry->get($analysisId);

        if (! $analysis) {
            $this->logExecution($user, $conversation, 'unknown', $analysisId, $rawParameters, [], 0, AIAnalysisLog::STATUS_INVALID, AnalysisException::CODE_NOT_FOUND, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_NOT_FOUND, "Analysis [{$analysisId}] is not registered.", 404);
        }

        if (! $this->analysisRegistry->isEnabled($analysis->id)) {
            $this->logExecution($user, $conversation, $analysis->datasetId, $analysis->id, $rawParameters, [], 0, AIAnalysisLog::STATUS_DENIED, AnalysisException::CODE_DISABLED, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_DISABLED, "Analysis [{$analysis->name}] is currently disabled by administrator.", 403);
        }

        $dataset = $this->datasetRegistry->get($analysis->datasetId);
        if (! $dataset || ! $this->authService->canRunAnalysis($user, $analysis)) {
            $this->logExecution($user, $conversation, $analysis->datasetId, $analysis->id, $rawParameters, [], 0, AIAnalysisLog::STATUS_DENIED, AnalysisException::CODE_UNAUTHORIZED, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_UNAUTHORIZED, "You are not authorized to run [{$analysis->name}].", 403);
        }

        $validated = $this->validateParameters($analysis, $rawParameters);
        $scope = $this->authService->resolveScope($user, $dataset, $validated);

        try {
            /** @var AnalysisExecutorInterface $executor */
            $executor = app($analysis->executorClass);
            $result = $executor->execute($analysis, $user, $validated, $scope);

            // Hard safety cap on result size
            if (count($result->rows) > $analysis->maxResultSize) {
                $result = new AnalysisResult(
                    datasetId: $result->datasetId,
                    analysisId: $result->analysisId,
                    title: $result->title,
                    summaryMetrics: $result->summaryMetrics,
                    rows: array_slice($result->rows, 0, $analysis->maxResultSize),
                    period: $result->period,
                    scopeApplied: $result->scopeApplied,
                    chart: $result->chart,
                    metadata: array_merge($result->metadata, ['capped_to' => $analysis->maxResultSize]),
                );
            }
        } catch (AnalysisException $e) {
            $this->logExecution($user, $conversation, $analysis->datasetId, $analysis->id, $validated, $scope, 0, AIAnalysisLog::STATUS_FAILED, $e->errorCode, $startedAt);
            throw $e;
        } catch (Throwable $e) {
            $this->logExecution($user, $conversation, $analysis->datasetId, $analysis->id, $validated, $scope, 0, AIAnalysisLog::STATUS_FAILED, AnalysisException::CODE_EXECUTION_FAILED, $startedAt);
            throw new AnalysisException(AnalysisException::CODE_EXECUTION_FAILED, 'Failed to execute analysis safely.', 500);
        }

        $this->logExecution(
            $user,
            $conversation,
            $analysis->datasetId,
            $analysis->id,
            $validated,
            $scope,
            count($result->rows),
            AIAnalysisLog::STATUS_SUCCEEDED,
            null,
            $startedAt
        );

        return $result;
    }

    /**
     * @param  array<string, mixed>  $raw
     * @return array<string, mixed>
     */
    protected function validateParameters(AnalysisDefinition $analysis, array $raw): array
    {
        $validator = Validator::make($raw, [
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer', 'min:1'],
            'department_id' => ['nullable', 'integer', 'min:1'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:' . $analysis->maxResultSize],
            'only_low_stock' => ['nullable', 'boolean'],
        ]);

        if ($validator->fails()) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                $validator->errors()->first(),
                422
            );
        }

        $data = $validator->validated();

        $to = isset($data['date_to']) ? Carbon::parse((string) $data['date_to'])->toDateString() : now()->toDateString();
        $from = isset($data['date_from'])
            ? Carbon::parse((string) $data['date_from'])->toDateString()
            : Carbon::parse($to)->subDays(max(1, $analysis->defaultDateRangeDays - 1))->toDateString();

        if (Carbon::parse($from)->gt(Carbon::parse($to))) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                'date_from cannot be after date_to.',
                422
            );
        }

        // Prevent excessively wide date ranges (> 366 days)
        if (Carbon::parse($from)->diffInDays(Carbon::parse($to)) > 366) {
            throw new AnalysisException(
                AnalysisException::CODE_INVALID_PARAMETERS,
                'Date range cannot exceed 366 days.',
                422
            );
        }

        $data['date_from'] = $from;
        $data['date_to'] = $to;
        $data['limit'] = min((int) ($data['limit'] ?? $analysis->maxResultSize), $analysis->maxResultSize);

        return $data;
    }

    /**
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $scope
     */
    protected function logExecution(
        User $user,
        ?AIConversation $conversation,
        string $datasetId,
        string $analysisId,
        array $parameters,
        array $scope,
        int $rowCount,
        string $status,
        ?string $errorCode,
        float $startedAt
    ): void {
        AIAnalysisLog::create([
            'user_id' => $user->id,
            'conversation_id' => $conversation?->id,
            'dataset_id' => $datasetId,
            'analysis_id' => $analysisId,
            'parameters' => $parameters,
            'scope_applied' => $scope,
            'row_count' => $rowCount,
            'status' => $status,
            'error_code' => $errorCode,
            'duration_ms' => (int) round((microtime(true) - $startedAt) * 1000),
            'created_at' => now(),
        ]);
    }
}
