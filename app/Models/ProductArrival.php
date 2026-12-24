<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ProductArrival extends Model
{
    use HasFactory;

    protected $guarded = [];

    protected $casts = [
        'arrival_date' => 'date:Y-m-d',
    ];

    public static function generateArrivalNumber(): string
    {
        $prefix = 'ARR-' . now()->format('Ymd') . '-';
        $latest = static::where('arrival_number', 'like', "{$prefix}%")
            ->orderByDesc('id')
            ->value('arrival_number');

        $seq = 1;
        if ($latest && preg_match('/(\d+)$/', $latest, $m)) {
            $seq = ((int) $m[1]) + 1;
        }

        return $prefix . str_pad((string) $seq, 4, '0', STR_PAD_LEFT);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function receivedBranch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'received_branch_id');
    }

    public function receivedLocation(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'received_location_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(ProductArrivalLine::class, 'product_arrival_id');
    }

    public function supplierPurchaseOrders(): BelongsToMany
    {
        return $this->belongsToMany(
            SupplierPurchaseOrder::class,
            'product_arrival_supplier_purchase_order',
            'product_arrival_id',
            'supplier_purchase_order_id'
        )->withPivot('is_fully_closed')->withTimestamps();
    }
}
