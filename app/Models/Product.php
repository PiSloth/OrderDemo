<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Product extends Model
{
    use HasFactory;

    protected $guarded = [];

    protected $casts = [
        'details' => 'array',
    ];

    protected $appends = [
        'display_label',
    ];

    public function getDisplayLabelAttribute(): string
    {
        $ref = trim((string) ($this->odoo_reference ?? ''));
        $name = trim((string) ($this->product_name ?? ''));
        return $ref !== '' ? "[{$ref}] {$name}" : $name;
    }

    public function appendDetailOption(string $detail): void
    {
        $normalized = trim($detail);
        if ($normalized === '') {
            return;
        }

        $existing = is_array($this->details) ? $this->details : [];
        foreach ($existing as $item) {
            if (mb_strtolower(trim((string) $item)) === mb_strtolower($normalized)) {
                return;
            }
        }

        $existing[] = $normalized;
        $this->details = array_values($existing);
        $this->save();
    }

    public function productCategory(): BelongsTo
    {
        return $this->belongsTo(ProductCategory::class);
    }

    public function saleItems(): HasMany
    {
        return $this->hasMany(SaleItem::class);
    }

    public function orderLines(): HasMany
    {
        return $this->hasMany(OrderLine::class);
    }

    public function movements(): HasMany
    {
        return $this->hasMany(ProductMovement::class);
    }

    public function supplierProducts(): HasMany
    {
        return $this->hasMany(SupplierProduct::class);
    }
}
