<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class OrderLine extends Model
{
    use HasFactory;

    protected $guarded = [];

    protected $casts = [
        'counter_stock' => 'integer',
        'sell_rate' => 'float',
        'weight_min' => 'decimal:3',
        'weight_max' => 'decimal:3',
        'requested_qty' => 'integer',
        'confirmed_qty' => 'integer',
        'approved_qty' => 'integer',
        'ordered_qty' => 'integer',
        'qty' => 'integer',
        'arrived_qty' => 'integer',
        'return_qty' => 'integer',
        'closed_qty' => 'integer',
        'ordered_at' => 'datetime',
    ];

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function parentLine(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_order_line_id');
    }

    public function childLines(): HasMany
    {
        return $this->hasMany(self::class, 'parent_order_line_id');
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function qtyHistories(): HasMany
    {
        return $this->hasMany(OrderLineQtyHistory::class)->orderBy('created_at');
    }

    public function movements(): HasMany
    {
        return $this->hasMany(ProductMovement::class);
    }

    public function requestedOrders(): HasMany
    {
        return $this->hasMany(RequestedOrder::class);
    }

    public function approvedOrder(): HasOne
    {
        return $this->hasOne(ApprovedOrder::class);
    }

    public function supplierPurchaseOrder(): BelongsTo
    {
        return $this->belongsTo(SupplierPurchaseOrder::class, 'supplier_purchase_order_id');
    }

    public function arrivalMappings(): HasMany
    {
        return $this->hasMany(ProductArrivalOrderMapping::class, 'order_line_id');
    }

    /**
     * Effective active quantity across stages.
     */
    public function effectiveQty(): int
    {
        return (int) ($this->approved_qty ?? $this->confirmed_qty ?? $this->requested_qty ?? $this->qty ?? 0);
    }

    /**
     * Arrival shortfall quantity (effective - arrived).
     */
    public function shortfallQty(): int
    {
        return max(0, $this->effectiveQty() - (int) $this->arrived_qty);
    }

    /**
     * Demand vs supply chain diff (confirmed - closed).
     */
    public function demandSupplyDiff(): int
    {
        $demand = (int) ($this->confirmed_qty ?? $this->requested_qty ?? 0);
        return $demand - (int) $this->closed_qty;
    }

    /**
     * Estimated total grams using midpoint of weight range * effective qty.
     */
    public function estimatedGrams(): float
    {
        $avgWeight = ((float) $this->weight_min + (float) $this->weight_max) / 2.0;
        return round($avgWeight * $this->effectiveQty(), 3);
    }

    /**
     * Sync the effective `qty` column from stage columns.
     */
    public function syncEffectiveQty(): void
    {
        $this->qty = $this->effectiveQty();
    }
}
