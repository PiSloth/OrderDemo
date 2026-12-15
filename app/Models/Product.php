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

    /**
     * Distinct Gold Type, Item Name, and Length options for the ProductSelect picker.
     */
    public static function filterOptions(
        string $goldType = '',
        string $itemName = '',
        string $length = ''
    ): array {
        $distinctValues = function (string $column, array $constraints, string $selectedValue): array {
            $values = static::query()
                ->whereNotNull($column)
                ->where($column, '!=', '')
                ->when(isset($constraints['gold_type']) && $constraints['gold_type'] !== '', fn ($q) => $q->where('gold_type', $constraints['gold_type']))
                ->when(isset($constraints['item_name']) && $constraints['item_name'] !== '', fn ($q) => $q->where('item_name', $constraints['item_name']))
                ->when(isset($constraints['length']) && $constraints['length'] !== '', fn ($q) => $q->where('length', $constraints['length']))
                ->distinct()
                ->orderBy($column)
                ->pluck($column)
                ->map(fn ($v) => (string) $v)
                ->values()
                ->all();

            if ($selectedValue !== '' && ! in_array($selectedValue, $values, true)) {
                $values[] = $selectedValue;
                sort($values, SORT_NATURAL | SORT_FLAG_CASE);
            }

            return $values;
        };

        return [
            'gold_types' => $distinctValues('gold_type', ['item_name' => $itemName, 'length' => $length], $goldType),
            'item_names' => $distinctValues('item_name', ['gold_type' => $goldType, 'length' => $length], $itemName),
            'lengths' => $distinctValues('length', ['gold_type' => $goldType, 'item_name' => $itemName], $length),
        ];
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
