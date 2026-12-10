<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class TaskComment extends Model
{
    use HasFactory;

    protected $fillable = [
        'todo_list_id',
        'user_id',
        'comment',
        'comment_type',
        'parent_id',
        'action_data',
        'action_status',
    ];

    protected $casts = [
        'action_data' => 'array',
    ];

    public function todoList(): BelongsTo
    {
        return $this->belongsTo(TodoList::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(TaskComment::class, 'parent_id');
    }

    public function replies(): HasMany
    {
        return $this->hasMany(TaskComment::class, 'parent_id');
    }

    public function isActionStep(): bool
    {
        return $this->comment_type === 'action_step';
    }

    public function isPendingAction(): bool
    {
        return $this->isActionStep() && $this->action_status === 'pending';
    }

    public function isAcceptedAction(): bool
    {
        return $this->isActionStep() && $this->action_status === 'accepted';
    }

    public function isRejectedAction(): bool
    {
        return $this->isActionStep() && $this->action_status === 'rejected';
    }

    public function isDueDateChangeRequest(): bool
    {
        return $this->isActionStep() &&
            isset($this->action_data['type']) &&
            $this->action_data['type'] === 'due_date_change';
    }

    public function isStatusChangeRequest(): bool
    {
        return $this->isActionStep() &&
            isset($this->action_data['type']) &&
            $this->action_data['type'] === 'status_change';
    }

    public function isResolverChangeRequest(): bool
    {
        return $this->isActionStep() &&
            isset($this->action_data['type']) &&
            $this->action_data['type'] === 'resolver_change';
    }

    public function isInNegotiation(): bool
    {
        return $this->isDueDateChangeRequest() &&
            isset($this->action_data['negotiation_status']) &&
            $this->action_data['negotiation_status'] === 'negotiating';
    }

    public function getCurrentProposedDate(): ?string
    {
        if (!$this->isDueDateChangeRequest()) {
            return null;
        }

        // Return the latest proposed date in the negotiation
        if (isset($this->action_data['proposed_dates'])) {
            $dates = $this->action_data['proposed_dates'];
            return end($dates)['date'] ?? null;
        }

        return $this->action_data['new_due_date'] ?? null;
    }

    public function getNegotiatorUserId(): ?int
    {
        if (!$this->isInNegotiation()) {
            return null;
        }

        if (isset($this->action_data['proposed_dates'])) {
            $dates = $this->action_data['proposed_dates'];
            $lastProposal = end($dates);
            return $lastProposal['proposed_by'] ?? null;
        }

        return null;
    }

    public function canUserRespond(int $userId): bool
    {
        if (!$this->isDueDateChangeRequest() && !$this->isStatusChangeRequest() && !$this->isResolverChangeRequest()) {
            return false;
        }

        $user = User::find($userId);
        if (!$user) {
            return false;
        }

        // Super User / Admin can accept or reject any action step request
        if (method_exists($user, 'isSuperUser') && $user->isSuperUser()) {
            return true;
        }

        $task = $this->todoList;
        if (!$task) {
            return false;
        }

        // The user who created the action step request cannot approve their own request (unless negotiating counter-offer)
        if (!$this->isInNegotiation() && (int) $this->user_id === (int) $userId) {
            return false;
        }

        if ($this->isDueDateChangeRequest() || $this->isStatusChangeRequest()) {
            // If an explicit approver was selected when submitting the status change request, allow them to respond
            $explicitApproverId = $this->action_data['approver_user_id'] ?? null;
            if ($this->isStatusChangeRequest() && $explicitApproverId) {
                if ((int) $explicitApproverId === (int) $userId) {
                    return true;
                }
            }

            // If linked to a TodoCreationRule with an explicit approver scope, check live rule approvers first
            $rule = $task->creationRule;
            if ($this->isStatusChangeRequest() && $rule && $rule->approver_scope_type && !empty($rule->approver_scope_ids)) {
                return app(\App\Services\Todo\TodoScopeResolver::class)->userMatchesScope(
                    $user,
                    $rule->approver_scope_type,
                    $rule->approver_scope_ids
                );
            }

            // Task creator / requester or requester's department (including requested_by_department_id) can approve
            if ($task->isRequester($user)) {
                return true;
            }

            // For due date changes requested by a requester (not resolver), allow the resolver / resolver's department to accept/reject
            if ($this->isDueDateChangeRequest()) {
                $commentAuthor = $this->user;
                if ($commentAuthor && $task->isRequester($commentAuthor) && !$task->isResolver($commentAuthor) && $task->isResolver($user)) {
                    return true;
                }
            }

            // If in counter-offer negotiation, allow the other party (resolver or requester) who did not make the last proposal to respond
            if ($this->isInNegotiation()) {
                $lastNegotiatorId = $this->getNegotiatorUserId();
                if ($lastNegotiatorId && (int) $lastNegotiatorId !== (int) $userId && ($task->isRequester($user) || $task->isResolver($user))) {
                    return true;
                }
            }

            return false;
        }

        if ($this->isResolverChangeRequest()) {
            $targetUserId = $this->action_data['new_assigned_user_id'] ?? null;
            if ($targetUserId) {
                if ((int) $targetUserId === (int) $userId) {
                    return true;
                }
                $targetUser = User::find($targetUserId);
                if ($targetUser && $targetUser->department_id && $user->department_id && (int) $user->department_id === (int) $targetUser->department_id) {
                    return true;
                }
            }
            return $task->isRequester($user);
        }

        return false;
    }

    public function addNegotiationProposal(int $userId, string $proposedDate, string $reason = null): void
    {
        $actionData = $this->action_data ?? [];

        if (!isset($actionData['proposed_dates'])) {
            $actionData['proposed_dates'] = [];
        }

        $actionData['proposed_dates'][] = [
            'date' => $proposedDate,
            'proposed_by' => $userId,
            'proposed_at' => now()->toISOString(),
            'reason' => $reason,
        ];

        $actionData['negotiation_status'] = 'negotiating';
        $actionData['current_proposed_date'] = $proposedDate;

        $this->update(['action_data' => $actionData]);
    }

    public function finalizeNegotiation(string $finalDate): void
    {
        $actionData = $this->action_data ?? [];
        $actionData['negotiation_status'] = 'finalized';
        $actionData['final_date'] = $finalDate;
        $actionData['finalized_at'] = now()->toISOString();

        $this->update(['action_data' => $actionData]);
    }
}
