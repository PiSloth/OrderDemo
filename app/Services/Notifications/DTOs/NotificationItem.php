<?php

namespace App\Services\Notifications\DTOs;

final readonly class NotificationItem
{
    /**
     * @param  array{id: int, name: string}|null  $actor
     * @param  array<string, mixed>  $subject
     */
    public function __construct(
        public string $id,
        public string $module,
        public string $category,
        public string $event,
        public string $title,
        public string $message,
        public string $priority,
        public ?array $actor,
        public array $subject,
        public string $actionUrl,
        public string $createdAt,
        public bool $isActionable = true,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'module' => $this->module,
            'category' => $this->category,
            'event' => $this->event,
            'title' => $this->title,
            'message' => $this->message,
            'priority' => $this->priority,
            'actor' => $this->actor,
            'subject' => $this->subject,
            'action_url' => $this->actionUrl,
            'created_at' => $this->createdAt,
            'is_actionable' => $this->isActionable,
        ];
    }
}
