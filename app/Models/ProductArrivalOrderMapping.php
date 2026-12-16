<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductArrivalOrderMapping extends Model
{
    use HasFactory;

    protected $guarded = [];

    protected $casts = [
        'mapped_qty' => 'integer',
        'transferred_qty' => 'integer',
        'transferred_at' => 'datetime',
    ];

    public function arrivalLine(): BelongsTo
    {
        return $this->belongsTo(ProductArrivalLine::class, 'product_arrival_line_id');
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function orderLine(): BelongsTo
    {
        return $this->belongsTo(OrderLine::class);
    }

    public function transferredToBranch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'transferred_to_branch_id');
    }

    public function transferredToLocation(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'transferred_to_location_id');
    }

    public function mappedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'mapped_by_user_id');
    }
}
