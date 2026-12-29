<?php

namespace App\Models\Training;

use App\Models\Branch;
use App\Models\Location;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class TrainingPlace extends Model
{
    use HasFactory;

    protected $fillable = [
        'branch_id',
        'location_id',
        'name',
        'is_active',
        'created_by',
    ];

    protected $casts = [
        'branch_id' => 'integer',
        'location_id' => 'integer',
        'is_active' => 'boolean',
        'created_by' => 'integer',
    ];

    protected $appends = [
        'full_label',
    ];

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function sessions(): HasMany
    {
        return $this->hasMany(TrainingSession::class, 'training_place_id');
    }

    public function getFullLabelAttribute(): string
    {
        $parts = [];
        if ($this->relationLoaded('branch') && $this->branch?->name) {
            $parts[] = $this->branch->name;
        }
        if ($this->relationLoaded('location') && $this->location?->name) {
            $parts[] = $this->location->name;
        }

        if (!empty($parts)) {
            return $this->name . ' (' . implode(' · ', $parts) . ')';
        }

        return (string) $this->name;
    }
}
