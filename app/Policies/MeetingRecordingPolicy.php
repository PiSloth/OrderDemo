<?php

namespace App\Policies;

use App\Models\AI\MeetingRecording;
use App\Models\User;

class MeetingRecordingPolicy
{
    public function view(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }

    public function update(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }

    public function delete(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }

    public function uploadChunk(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }

    public function finalize(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }

    public function retryTranscription(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }

    public function editTranscript(User $user, MeetingRecording $recording): bool
    {
        return (int) $recording->created_by === (int) $user->id;
    }
}
