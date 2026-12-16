<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductMovement extends Model
{
    use HasFactory;

    public const TYPE_ORDERED = 'ordered';
    public const TYPE_ARRIVED = 'arrived';
    public const TYPE_DIRECT_ARRIVAL = 'direct_arrival';
    public const TYPE_CLOSED = 'closed';
    public const TYPE_RETURNED = 'returned';
    public const TYPE_TRANSFER = 'transfer';
    public const TYPE_ADJUSTMENT = 'adjustment';

    protected $guarded = [];

    protected $casts = [
        'qty' => 'integer',
        'weight_min' => 'decimal:3',
        'weight_max' => 'decimal:3',
        'actual_weight_g' => 'decimal:3',
        'occurred_at' => 'datetime',
        'metadata' => 'array',
    ];

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function orderLine(): BelongsTo
    {
        return $this->belongsTo(OrderLine::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class);
    }

    public function fromLocation(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'from_location_id');
    }

    public function toLocation(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'to_location_id');
    }

    public function arrivalLine(): BelongsTo
    {
        return $this->belongsTo(ProductArrivalLine::class, 'product_arrival_line_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
