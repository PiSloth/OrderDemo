<?php

namespace App\Http\Resources\AI;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin \App\Models\AI\AIConversation
 */
class AIConversationResource extends JsonResource
{
    /** @var array<string, mixed>|null */
    protected ?array $usageSummary = null;

    /**
     * @param  array<string, mixed>|null  $usageSummary
     */
    public function withUsage(?array $usageSummary): self
    {
        $this->usageSummary = $usageSummary;

        return $this;
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->uuid,
            'title' => $this->title,
            'provider' => $this->provider,
            'model' => $this->model,
            'status' => $this->status,
            'messages_count' => $this->whenCounted('messages'),
            'last_message_at' => $this->last_message_at?->toISOString(),
            'created_at' => $this->created_at?->toISOString(),
            'updated_at' => $this->updated_at?->toISOString(),
            'messages' => AIMessageResource::collection($this->whenLoaded('messages')),
            'usage' => $this->when($this->usageSummary !== null, $this->usageSummary),
        ];
    }
}
