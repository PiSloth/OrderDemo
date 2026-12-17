<?php

namespace App\AI\Services;

class ModelRouterService
{
    /**
     * Keywords indicating higher-complexity analytical, coding, or multi-step tasks.
     *
     * @var array<int, string>
     */
    protected const COMPLEX_KEYWORDS = [
        'analyze', 'analysis', 'compare', 'comparison', 'architecture', 'design',
        'refactor', 'debug', 'sql', 'query', 'algorithm', 'forecast', 'budget',
        'financial', 'audit', 'strategy', 'proposal', 'contract', 'policy',
        'step-by-step', 'comprehensive', 'detailed report', 'root cause',
    ];

    public function __construct(
        protected AIService $aiService,
        protected AISettingsService $settingsService,
    ) {}

    /**
     * Resolve the optimal model for a turn.
     * - If the user explicitly selected a specific model (not null / not 'auto'), honor it.
     * - If auto_model_routing_enabled is true, classify complexity and pick simple vs complex model.
     * - Otherwise fall back to the conversation model (if valid) or provider default.
     *
     * @return array{model: string, complexity: string, routed_automatically: bool}
     */
    public function selectModel(
        ?string $requestedModel,
        string $conversationModel,
        string $promptText,
        int $historyCount = 0
    ): array {
        $requested = $requestedModel !== null ? trim($requestedModel) : null;

        if ($requested !== null && $requested !== '' && strtolower($requested) !== 'auto') {
            return [
                'model' => $this->aiService->resolveModel($requested),
                'complexity' => 'manual',
                'routed_automatically' => false,
            ];
        }

        $autoEnabled = (bool) $this->settingsService->get('auto_model_routing_enabled', true);
        if (! $autoEnabled) {
            $fallback = $this->aiService->isAllowedModel($conversationModel)
                ? $conversationModel
                : $this->aiService->defaultModel();

            return [
                'model' => $fallback,
                'complexity' => 'default',
                'routed_automatically' => false,
            ];
        }

        $complexity = $this->classifyComplexity($promptText, $historyCount);
        $targetKey = $complexity === 'complex' ? 'complex_task_model' : 'simple_task_model';
        $configuredModel = (string) $this->settingsService->get($targetKey, '');

        $resolved = $this->aiService->isAllowedModel($configuredModel)
            ? $configuredModel
            : ($this->aiService->isAllowedModel($conversationModel) ? $conversationModel : $this->aiService->defaultModel());

        return [
            'model' => $resolved,
            'complexity' => $complexity,
            'routed_automatically' => true,
        ];
    }

    public function classifyComplexity(string $promptText, int $historyCount = 0): string
    {
        $length = mb_strlen(trim($promptText));
        if ($length >= 500 || str_contains($promptText, '```')) {
            return 'complex';
        }

        $lower = mb_strtolower($promptText);
        $score = 0;

        foreach (self::COMPLEX_KEYWORDS as $keyword) {
            if (str_contains($lower, $keyword)) {
                $score++;
            }
        }

        if ($score >= 2 || ($score >= 1 && $length >= 200) || ($historyCount >= 12 && $length >= 250)) {
            return 'complex';
        }

        return 'simple';
    }
}
