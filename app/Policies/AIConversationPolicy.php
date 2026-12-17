<?php

namespace App\Policies;

use App\Models\AI\AIConversation;
use App\Models\User;

class AIConversationPolicy
{
    public function view(User $user, AIConversation $conversation): bool
    {
        return (int) $conversation->user_id === (int) $user->id;
    }

    public function update(User $user, AIConversation $conversation): bool
    {
        return (int) $conversation->user_id === (int) $user->id;
    }

    public function delete(User $user, AIConversation $conversation): bool
    {
        return (int) $conversation->user_id === (int) $user->id;
    }
}
