<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('supplier_purchase_orders')) {
            Schema::create('supplier_purchase_orders', function (Blueprint $table) {
                $table->id();
                $table->string('spo_number', 64)->unique();
                $table->unsignedBigInteger('supplier_id')->index();
                $table->unsignedBigInteger('created_by_user_id')->nullable()->index();
                $table->string('status', 32)->default('ordered')->index();
                $table->timestamp('ordered_at')->nullable();
                $table->date('expected_arrival_date')->nullable();
                $table->unsignedInteger('total_qty')->default(0);
                $table->decimal('total_grams', 12, 3)->default(0);
                $table->text('note')->nullable();
                $table->timestamps();
            });
        }

        Schema::table('order_lines', function (Blueprint $table) {
            if (!Schema::hasColumn('order_lines', 'line_status')) {
                $table->string('line_status', 32)->default('pending')->after('closed_qty')->index();
            }
            if (!Schema::hasColumn('order_lines', 'ordered_qty')) {
                $table->unsignedInteger('ordered_qty')->nullable()->after('approved_qty');
            }
            if (!Schema::hasColumn('order_lines', 'ordered_at')) {
                $table->timestamp('ordered_at')->nullable()->after('line_status');
            }
            if (!Schema::hasColumn('order_lines', 'supplier_purchase_order_id')) {
                $table->unsignedBigInteger('supplier_purchase_order_id')->nullable()->after('ordered_at')->index();
            }
        });

        // Backfill line_status from existing parent orders.status_id
        DB::statement("
            UPDATE order_lines ol
            INNER JOIN orders o ON o.id = ol.order_id
            SET ol.line_status = CASE
                WHEN o.status_id = 4 THEN 'approved'
                WHEN o.status_id = 5 THEN 'ordered'
                WHEN o.status_id = 6 THEN 'arrived'
                WHEN o.status_id = 7 THEN 'closed'
                WHEN o.status_id = 8 THEN 'canceled'
                ELSE 'pending'
            END
        ");
    }

    public function down(): void
    {
        Schema::table('order_lines', function (Blueprint $table) {
            foreach (['supplier_purchase_order_id', 'ordered_at', 'ordered_qty', 'line_status'] as $col) {
                if (Schema::hasColumn('order_lines', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::dropIfExists('supplier_purchase_orders');
    }
};
