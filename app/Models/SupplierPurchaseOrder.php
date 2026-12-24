<?php

namespace App\Models;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SupplierPurchaseOrder extends Model
{
    use HasFactory;

    protected $fillable = [
        'spo_number',
        'supplier_id',
        'created_by_user_id',
        'status',
        'ordered_at',
        'expected_arrival_date',
        'total_qty',
        'total_grams',
        'note',
    ];

    protected $casts = [
        'ordered_at' => 'datetime',
        'expected_arrival_date' => 'date',
        'total_qty' => 'integer',
        'total_grams' => 'float',
    ];

    protected static function booted(): void
    {
        static::creating(function (SupplierPurchaseOrder $spo) {
            if (empty($spo->spo_number)) {
                $spo->spo_number = self::generateSpoNumber((int) $spo->supplier_id, $spo->ordered_at);
            }
        });
    }

    /**
     * Format: SPO/{SUP_PREFIX}-{yy}{mm}{seq}
     */
    public static function generateSpoNumber(int $supplierId, $date = null): string
    {
        $now = $date ? Carbon::parse($date) : Carbon::now();
        $supplier = Supplier::find($supplierId);
        $rawName = preg_replace('/[^A-Za-z0-9]/', '', (string) ($supplier?->name ?? 'SUP'));
        $prefix = strtoupper(substr($rawName !== '' ? $rawName : 'SUP', 0, 4));
        $yymm = $now->format('ym');
        $base = "SPO/{$prefix}-{$yymm}";

        $todayCount = self::query()
            ->where('supplier_id', $supplierId)
            ->whereDate('created_at', $now->toDateString())
            ->count();

        $seq = $todayCount + 1;
        do {
            $candidate = $base . str_pad((string) $seq, 2, '0', STR_PAD_LEFT);
            $exists = self::where('spo_number', $candidate)->exists();
            if (!$exists) {
                return $candidate;
            }
            $seq++;
        } while (true);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(OrderLine::class, 'supplier_purchase_order_id');
    }

    public function arrivals(): BelongsToMany
    {
        return $this->belongsToMany(
            ProductArrival::class,
            'product_arrival_supplier_purchase_order',
            'supplier_purchase_order_id',
            'product_arrival_id'
        )->withPivot('is_fully_closed')->withTimestamps();
    }
}
