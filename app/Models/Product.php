<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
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
     * Deduplicate products for pickup lists, keeping only the first row (MIN(id)) per group:
     * - If gold_type contains "18K" (case-insensitive): group by (product_name, length) only.
     * - Otherwise: group by (product_name, length, category, gold_type).
     */
    public function scopeUniqueForPickup(Builder $query): Builder
    {
        return $query->whereIn('products.id', function ($sub) {
            $sub->selectRaw('MIN(id)')
                ->from('products')
                ->groupByRaw(
                    "CASE WHEN LOWER(COALESCE(gold_type, '')) LIKE '%18k%' THEN 1 ELSE 0 END, "
                    . "LOWER(TRIM(COALESCE(product_name, ''))), "
                    . "LOWER(TRIM(COALESCE(length, ''))), "
                    . "CASE WHEN LOWER(COALESCE(gold_type, '')) LIKE '%18k%' THEN '' ELSE LOWER(TRIM(COALESCE(category, ''))) END, "
                    . "CASE WHEN LOWER(COALESCE(gold_type, '')) LIKE '%18k%' THEN '' ELSE LOWER(TRIM(COALESCE(gold_type, ''))) END"
                );
        });
    }

    /**
     * Standard deduplicated product list for ProductSelect pickers.
     */
    public static function pickupList(int $limit = 250)
    {
        return static::query()
            ->uniqueForPickup()
            ->orderBy('product_name')
            ->limit($limit)
            ->get(['id', 'odoo_reference', 'product_name', 'item_name', 'length', 'image_path', 'details', 'category', 'gold_type']);
    }

    /**
     * Distinct Gold Type, Item Name, and Length options for the ProductSelect picker,
     * dynamically scoped to the current search query and active sibling filters.
     */
    public static function filterOptions(
        string $goldType = '',
        string $itemName = '',
        string $length = '',
        string $search = ''
    ): array {
        $search = trim($search);

        $distinctValues = function (string $column, array $constraints, string $selectedValue) use ($search): array {
            $values = static::query()
                ->uniqueForPickup()
                ->whereNotNull($column)
                ->where($column, '!=', '')
                ->when($search !== '', function ($query) use ($search) {
                    $query->where(function ($sub) use ($search) {
                        $sub->where('odoo_reference', 'like', "%{$search}%")
                            ->orWhere('product_name', 'like', "%{$search}%")
                            ->orWhere('item_name', 'like', "%{$search}%")
                            ->orWhere('length', 'like', "%{$search}%")
                            ->orWhere('gold_type', 'like', "%{$search}%");
                    });
                })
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

    public function supplierOrderHistories(): HasMany
    {
        return $this->hasMany(ProductSupplierOrderHistory::class);
    }
}
