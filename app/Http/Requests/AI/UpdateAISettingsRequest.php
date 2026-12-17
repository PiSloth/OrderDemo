<?php

namespace App\Http\Requests\AI;

use App\AI\Services\AIService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateAISettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null && ! (bool) ($this->user()->suspended ?? false);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $allowedModels = array_column(app(AIService::class)->availableModels(), 'id');

        return [
            'max_input_tokens' => ['sometimes', 'integer', 'min:500', 'max:128000'],
            'max_output_tokens' => ['sometimes', 'integer', 'min:128', 'max:16384'],
            'recent_message_window' => ['sometimes', 'integer', 'min:2', 'max:40'],
            'summary_trigger_messages' => ['sometimes', 'integer', 'min:4', 'max:60'],
            'concise_response_enabled' => ['sometimes', 'boolean'],
            'concise_response_instruction' => ['sometimes', 'string', 'max:1000'],
            'prompt_caching_enabled' => ['sometimes', 'boolean'],
            'auto_model_routing_enabled' => ['sometimes', 'boolean'],
            'simple_task_model' => ['sometimes', 'string', Rule::in($allowedModels)],
            'complex_task_model' => ['sometimes', 'string', Rule::in($allowedModels)],
            'daily_token_limit_per_user' => ['sometimes', 'integer', 'min:0', 'max:50000000'],
            'monthly_token_limit_per_user' => ['sometimes', 'integer', 'min:0', 'max:500000000'],
            'enabled_datasets' => ['sometimes', 'array'],
            'enabled_datasets.*' => ['string', 'max:80'],
            'enabled_analyses' => ['sometimes', 'array'],
            'enabled_analyses.*' => ['string', 'max:100'],
        ];
    }
}
