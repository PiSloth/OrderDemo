<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductSupplierOrderHistory extends Model
{
    use HasFactory;

    protected $guarded = [];

    protected $casts = [
        'qty' => 'integer',
        'youktwat' => 'decimal:3',
        'laukkha' => 'decimal:2',
        'total_laukkha' => 'decimal:2',
        'weight_min' => 'decimal:3',
        'weight_max' => 'decimal:3',
        'total_grams' => 'decimal:3',
        'approved_at' => 'datetime',
    ];

    /**
     * Record a permanent trace of which product was approved to be ordered from which supplier,
     * at what time, and at what qty & price snapshot.
     */
    public static function recordForApproval(
        OrderLine $line,
        SupplierProduct $sp,
        ApprovedOrder $approvedOrder,
        ?User $actor = null,
        ?int $qtyOverride = null,
        ?string $remark = null
    ): ?self {
        $productId = $line->product_id ?? $sp->product_id;
        if (!$productId || !$sp->supplier_id) {
            return null;
        }

        $qty = $qtyOverride !== null ? max(0, $qtyOverride) : max(0, (int) $line->effectiveQty());
        $youktwat = (float) ($approvedOrder->youktwat ?? $sp->youktwat ?? 0);
        $laukkha = (float) ($approvedOrder->laukkha ?? $sp->laukkha ?? 0);
        $weightMin = $line->weight_min !== null ? (float) $line->weight_min : null;
        $weightMax = $line->weight_max !== null ? (float) $line->weight_max : null;
        $avgWeight = (($weightMin ?? 0) + ($weightMax ?? $weightMin ?? 0)) / 2.0;

        return static::create([
            'product_id' => (int) $productId,
            'supplier_id' => (int) $sp->supplier_id,
            'supplier_product_id' => (int) $sp->id,
            'order_id' => (int) $line->order_id,
            'order_line_id' => (int) $line->id,
            'approved_order_id' => (int) $approvedOrder->id,
            'qty' => $qty,
            'youktwat' => $youktwat,
            'youktwat_in_kpy' => (string) ($approvedOrder->youktwat_in_kpy ?? $sp->youktwat_in_kpy ?? ''),
            'laukkha' => $laukkha,
            'total_laukkha' => round($laukkha * $qty, 2),
            'weight_min' => $weightMin,
            'weight_max' => $weightMax,
            'total_grams' => round($avgWeight * $qty, 3),
            'supplier_detail' => $sp->detail,
            'remark' => trim((string) ($remark ?? $approvedOrder->approve_note ?? '')) ?: null,
            'approved_by_user_id' => $actor?->id,
            'approved_at' => now(),
        ]);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function supplierProduct(): BelongsTo
    {
        return $this->belongsTo(SupplierProduct::class);
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function orderLine(): BelongsTo
    {
        return $this->belongsTo(OrderLine::class);
    }

    public function approvedOrder(): BelongsTo
    {
        return $this->belongsTo(ApprovedOrder::class);
    }

    public function approvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by_user_id');
    }
}
