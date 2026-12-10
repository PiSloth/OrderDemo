<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('branches', function (Blueprint $table) {
            if (!Schema::hasColumn('branches', 'prefix')) {
                $table->string('prefix', 20)->nullable()->after('name');
            }
        });

        Schema::table('orders', function (Blueprint $table) {
            if (!Schema::hasColumn('orders', 'order_number')) {
                $table->string('order_number', 50)->nullable()->unique()->after('id');
            }
        });

        // Populate default prefixes for existing branches
        $branches = DB::table('branches')->get(['id', 'name', 'prefix']);
        $prefixByBranchId = [];
        foreach ($branches as $branch) {
            $prefix = trim((string) ($branch->prefix ?? ''));
            if ($prefix === '') {
                $name = trim((string) $branch->name);
                if (preg_match('/^branch\s*(\d+)/i', $name, $m)) {
                    $prefix = 'BR' . $m[1];
                } elseif (strlen(preg_replace('/[^A-Za-z0-9]/', '', $name)) <= 4) {
                    $prefix = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $name));
                } else {
                    $words = preg_split('/\s+/', $name) ?: [];
                    $initials = '';
                    foreach ($words as $w) {
                        $clean = preg_replace('/[^A-Za-z0-9]/', '', $w);
                        if ($clean !== '') {
                            $initials .= strtoupper($clean[0]);
                        }
                    }
                    $prefix = $initials !== '' ? substr($initials, 0, 4) : ('BR' . $branch->id);
                }
                // Ensure unique prefix among branches if needed
                if (in_array($prefix, $prefixByBranchId, true)) {
                    $prefix = $prefix . $branch->id;
                }
                DB::table('branches')->where('id', $branch->id)->update(['prefix' => $prefix]);
            }
            $prefixByBranchId[$branch->id] = $prefix;
        }

        // Backfill order_number for existing orders: PO/{BranchPrefix}-{yy}{mm}{seq}
        $orders = DB::table('orders')->whereNull('order_number')->orderBy('created_at')->orderBy('id')->get(['id', 'branch_id', 'created_at']);
        $counters = [];
        foreach ($orders as $order) {
            $prefix = $prefixByBranchId[$order->branch_id] ?? ('BR' . ($order->branch_id ?? '0'));
            $dt = $order->created_at ? \Carbon\Carbon::parse($order->created_at) : now();
            $ym = $dt->format('ym');
            $key = "{$prefix}-{$ym}";
            $counters[$key] = ($counters[$key] ?? 0) + 1;
            $seq = str_pad((string) $counters[$key], 2, '0', STR_PAD_LEFT);
            $orderNumber = "PO/{$prefix}-{$ym}{$seq}";

            DB::table('orders')->where('id', $order->id)->update(['order_number' => $orderNumber]);
        }
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            if (Schema::hasColumn('orders', 'order_number')) {
                $table->dropUnique(['order_number']);
                $table->dropColumn('order_number');
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            if (Schema::hasColumn('branches', 'prefix')) {
                $table->dropColumn('prefix');
            }
        });
    }
};
