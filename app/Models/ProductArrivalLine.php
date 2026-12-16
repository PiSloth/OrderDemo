<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ProductArrivalLine extends Model
{
    use HasFactory;

    protected $guarded = [];

    protected $casts = [
        'weight_min' => 'decimal:3',
        'weight_max' => 'decimal:3',
        'arrived_qty' => 'integer',
        'return_qty' => 'integer',
        'mapped_qty' => 'integer',
    ];

    protected $appends = ['remaining_qty'];

    public function getRemainingQtyAttribute(): int
    {
        return max(0, (int) $this->arrived_qty - (int) $this->mapped_qty);
    }

    public function arrival(): BelongsTo
    {
        return $this->belongsTo(ProductArrival::class, 'product_arrival_id');
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function mappings(): HasMany
    {
        return $this->hasMany(ProductArrivalOrderMapping::class, 'product_arrival_line_id');
    }
}
