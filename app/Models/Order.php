<?php

namespace App\Models;

use App\Models\Traits\HasTodoReferences;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Order extends Model
{
    use HasFactory, HasTodoReferences;

    protected $guarded = [];

    protected $casts = [
        'is_scheduled' => 'boolean',
        'scheduled_for' => 'datetime',
        'validated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (Order $order) {
            if (empty($order->order_number) && $order->branch_id) {
                $order->order_number = static::generateOrderNumber(
                    (int) $order->branch_id,
                    $order->created_at ? \Carbon\Carbon::parse($order->created_at) : now()
                );
            }
        });
    }

    /**
     * Generate Order Number in format: PO/{BranchPrefix}-{yy}{mm}{seq}
     * Example: PO/BR1-261201
     */
    public static function generateOrderNumber(int $branchId, ?\Carbon\Carbon $date = null): string
    {
        $dt = $date ?: now();
        $branch = Branch::find($branchId);
        $branchPrefix = $branch ? $branch->resolvePrefix() : ('BR' . $branchId);
        $ym = $dt->format('ym');
        $basePrefix = "PO/{$branchPrefix}-{$ym}";

        $todayCount = static::query()
            ->where('branch_id', $branchId)
            ->whereDate('created_at', $dt->toDateString())
            ->count();

        $maxMonthSeq = static::query()
            ->where('order_number', 'like', "{$basePrefix}%")
            ->pluck('order_number')
            ->map(function ($num) use ($basePrefix) {
                $suffix = substr((string) $num, strlen($basePrefix));
                return is_numeric($suffix) ? (int) $suffix : 0;
            })
            ->max() ?? 0;

        $seq = max($todayCount + 1, $maxMonthSeq + 1);

        do {
            $candidate = $basePrefix . str_pad((string) $seq, 2, '0', STR_PAD_LEFT);
            $exists = static::where('order_number', $candidate)->exists();
            if ($exists) {
                $seq++;
            }
        } while ($exists);

        return $candidate;
    }

    public function requestedOrder()
    {
        return $this->hasMany(RequestedOrder::class);
    }

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }

    public function category()
    {
        return $this->belongsTo('App\Models\Category');
    }
    public function grade()
    {
        return $this->belongsTo('App\Models\Grade');
    }
    public function priority()
    {
        return $this->belongsTo('App\Models\Priority');
    }
    public function design()
    {
        return $this->belongsTo('App\Models\Design');
    }
    public function quality()
    {
        return $this->belongsTo('App\Models\Quality');
    }
    public function status()
    {
        return $this->belongsTo('App\Models\Status');
    }
    public function user()
    {
        return $this->belongsTo('App\Models\User');
    }
    public function comments()
    {
        return $this->hasMany('App\Models\Comment');
    }
    public function images()
    {
        return $this->hasMany(Images::class);
    }
    public function histories()
    {
        return $this->hasMany(OrderHistory::class);
    }
    public function approvedOrder()
    {
        return $this->hasOne(ApprovedOrder::class);
    }

    public function approvedOrders()
    {
        return $this->hasMany(ApprovedOrder::class);
    }

    public function lines()
    {
        return $this->hasMany(OrderLine::class);
    }

    public function movements()
    {
        return $this->hasMany(ProductMovement::class);
    }

    public function department()
    {
        return $this->belongsTo(Department::class);
    }

    public function validatedBy()
    {
        return $this->belongsTo(User::class, 'validated_by_user_id');
    }

    public function parentOrder()
    {
        return $this->belongsTo(self::class, 'parent_order_id');
    }

    public function childOrders()
    {
        return $this->hasMany(self::class, 'parent_order_id');
    }

    public function scopeActiveOrders($query)
    {
        return $query->where(function ($q) {
            $q->where('is_scheduled', false)->orWhereNull('is_scheduled');
        });
    }

    public function scopeScheduledOrders($query)
    {
        return $query->where('is_scheduled', true);
    }

    public function totalEstimatedGrams(): float
    {
        if ($this->relationLoaded('lines') ? $this->lines->isNotEmpty() : $this->lines()->exists()) {
            $lines = $this->relationLoaded('lines') ? $this->lines : $this->lines()->get();
            return round((float) $lines->sum(fn (OrderLine $line) => $line->estimatedGrams()), 3);
        }

        return round((float) ($this->weight ?? 0) * (int) ($this->qty ?? 0), 3);
    }

    public function orderHistories()
    {
        return $this->hasMany(OrderHistory::class, 'order_id');
    }

    public function fetchRemarkByStatus($statusId)
    {
        $remark = $this->orderHistories()
            ->where('status_id', $statusId)
            ->first();

        return $remark ? $remark->content : null;
    }

    public function fetchArrivalDate($statusId)
    {
        $data = $this->orderHistories()
            ->where('status_id', $statusId)
            ->first();

        if ($data) {
            $date = date_format($data->created_at, 'F j, Y');
        }


        return $data ? $date : null;
    }

    // public function fetchCancleRemark($statusId)
    // {
    //     $data = $this->orderHistories()
    //         ->where('status_id', $statusId)
    //         ->first();

    //     return $data ? $data->created_at : null;
    // }
}
