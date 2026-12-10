<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class TodoCreationRule extends Model
{
    use HasFactory, SoftDeletes;

    public const TRIGGER_CREATED = 'created';
    public const TRIGGER_STATE_CHANGE = 'state_change';
    public const TRIGGER_MANUAL = 'manual';
    public const TRIGGER_QTY_VARIANCE = 'qty_variance';

    public const LOGIC_AND = 'and';
    public const LOGIC_OR = 'or';

    public const SCOPE_DEPARTMENT = 'department';
    public const SCOPE_OFFICE_POSITION = 'office_position';
    public const SCOPE_ROLE = 'role';
    public const SCOPE_SPECIFIC = 'specific';

    protected $guarded = [];

    protected $casts = [
        'trigger_pointer' => 'array',
        'assignee_scope_ids' => 'array',
        'approver_scope_ids' => 'array',
        'editable_fields' => 'array',
        'allow_skip_approval' => 'boolean',
        'is_active' => 'boolean',
        'target_status_id' => 'integer',
    ];

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(TodoCategory::class, 'todo_category_id');
    }

    public function dueTime(): BelongsTo
    {
        return $this->belongsTo(TodoDueTime::class, 'todo_due_time_id');
    }

    public function targetStatus(): BelongsTo
    {
        return $this->belongsTo(Status::class, 'target_status_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function todoLists(): HasMany
    {
        return $this->hasMany(TodoList::class, 'todo_creation_rule_id');
    }

    /**
     * Check whether this rule matches a given trigger context.
     */
    public function matchesTrigger(string $triggerType, array $context = []): bool
    {
        if ($this->trigger_type !== $triggerType) {
            return false;
        }

        $pointer = $this->trigger_pointer ?? [];

        if ($triggerType === self::TRIGGER_QTY_VARIANCE) {
            $orderQty = isset($context['order_qty']) ? (int) $context['order_qty'] : null;
            $compareField = $pointer['compare_field'] ?? 'approved_qty';
            $compareQty = isset($context[$compareField])
                ? (int) $context[$compareField]
                : (isset($context['approved_qty']) ? (int) $context['approved_qty'] : null);

            if ($orderQty === null || $compareQty === null) {
                return false;
            }

            $operator = $pointer['operator'] ?? 'neq';
            return match ($operator) {
                'lt' => $orderQty < $compareQty,
                'gt' => $orderQty > $compareQty,
                default => $orderQty !== $compareQty,
            };
        }

        if (empty($pointer)) {
            return true;
        }

        if (isset($pointer['status_id']) && $pointer['status_id'] !== '' && $pointer['status_id'] !== null) {
            $actual = $context['status_id'] ?? $context['to_status_id'] ?? null;
            if ((int) $actual !== (int) $pointer['status_id']) {
                return false;
            }
        }

        if (isset($pointer['from_status_id']) && $pointer['from_status_id'] !== '' && $pointer['from_status_id'] !== null) {
            $actualFrom = $context['from_status_id'] ?? null;
            if ((int) $actualFrom !== (int) $pointer['from_status_id']) {
                return false;
            }
        }

        if (isset($pointer['to_status_id']) && $pointer['to_status_id'] !== '' && $pointer['to_status_id'] !== null) {
            $actualTo = $context['to_status_id'] ?? $context['status_id'] ?? null;
            if ((int) $actualTo !== (int) $pointer['to_status_id']) {
                return false;
            }
        }

        return true;
    }
}
