<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('product_arrival_supplier_purchase_order')) {
            Schema::create('product_arrival_supplier_purchase_order', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('product_arrival_id');
                $table->unsignedBigInteger('supplier_purchase_order_id');
                $table->boolean('is_fully_closed')->default(false);
                $table->timestamps();

                $table->foreign('product_arrival_id', 'paspo_arrival_fk')
                    ->references('id')
                    ->on('product_arrivals')
                    ->cascadeOnDelete();

                $table->foreign('supplier_purchase_order_id', 'paspo_spo_fk')
                    ->references('id')
                    ->on('supplier_purchase_orders')
                    ->cascadeOnDelete();

                $table->unique(
                    ['product_arrival_id', 'supplier_purchase_order_id'],
                    'paspo_arrival_spo_unique'
                );
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('product_arrival_supplier_purchase_order');
    }
};
