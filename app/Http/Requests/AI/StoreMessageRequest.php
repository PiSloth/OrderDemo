<?php

namespace App\Http\Requests\AI;

use App\AI\Services\AIService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreMessageRequest extends FormRequest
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
        $allowedModels = array_merge(['auto'], array_column(app(AIService::class)->availableModels(), 'id'));
        $maxLength = max(100, (int) config('ai.max_message_length', 12000));
        $isRegenerate = $this->boolean('regenerate');

        return [
            'regenerate' => ['sometimes', 'boolean'],
            'content' => $isRegenerate
                ? ['nullable', 'string', "max:{$maxLength}"]
                : ['required', 'string', 'min:1', "max:{$maxLength}"],
            'model' => ['nullable', 'string', Rule::in($allowedModels)],
        ];
    }
}
