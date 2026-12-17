<?php

namespace App\Http\Requests\AI;

use App\AI\Services\AIService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreConversationRequest extends FormRequest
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
            'title' => ['nullable', 'string', 'max:255'],
            'model' => ['nullable', 'string', Rule::in($allowedModels)],
        ];
    }
}
