<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('supplier_products', function (Blueprint $table) {
            if (!Schema::hasColumn('supplier_products', 'product_id')) {
                $table->foreignId('product_id')->nullable()->after('supplier_id')->constrained('products')->nullOnDelete();
            }
        });

        Schema::table('requested_orders', function (Blueprint $table) {
            if (!Schema::hasColumn('requested_orders', 'order_line_id')) {
                $table->foreignId('order_line_id')->nullable()->after('order_id')->constrained('order_lines')->nullOnDelete();
            }
        });

        Schema::table('approved_orders', function (Blueprint $table) {
            if (!Schema::hasColumn('approved_orders', 'order_line_id')) {
                $table->foreignId('order_line_id')->nullable()->after('order_id')->constrained('order_lines')->nullOnDelete();
            }
            if (!Schema::hasColumn('approved_orders', 'expected_arrival_date')) {
                $table->date('expected_arrival_date')->nullable()->index()->after('to_order_date');
            }
        });
    }

    public function down(): void
    {
        Schema::table('approved_orders', function (Blueprint $table) {
            if (Schema::hasColumn('approved_orders', 'order_line_id')) {
                $table->dropConstrainedForeignId('order_line_id');
            }
            if (Schema::hasColumn('approved_orders', 'expected_arrival_date')) {
                $table->dropColumn('expected_arrival_date');
            }
        });

        Schema::table('requested_orders', function (Blueprint $table) {
            if (Schema::hasColumn('requested_orders', 'order_line_id')) {
                $table->dropConstrainedForeignId('order_line_id');
            }
        });

        Schema::table('supplier_products', function (Blueprint $table) {
            if (Schema::hasColumn('supplier_products', 'product_id')) {
                $table->dropConstrainedForeignId('product_id');
            }
        });
    }
};
