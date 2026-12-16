<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('approved_orders', function (Blueprint $table) {
            if (!Schema::hasColumn('approved_orders', 'product_id')) {
                $table->unsignedBigInteger('product_id')->nullable()->after('order_line_id');
                $table->foreign('product_id', 'ao_product_fk')->references('id')->on('products')->nullOnDelete();
                $table->index('product_id', 'ao_product_idx');
            }
        });

        Schema::create('product_supplier_order_histories', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('product_id');
            $table->unsignedBigInteger('supplier_id');
            $table->unsignedBigInteger('supplier_product_id')->nullable();
            $table->unsignedBigInteger('order_id');
            $table->unsignedBigInteger('order_line_id');
            $table->unsignedBigInteger('approved_order_id')->nullable();
            $table->unsignedInteger('qty')->default(0);
            $table->decimal('youktwat', 10, 3)->default(0);
            $table->string('youktwat_in_kpy', 100)->nullable();
            $table->decimal('laukkha', 14, 2)->default(0);
            $table->decimal('total_laukkha', 16, 2)->default(0);
            $table->decimal('weight_min', 10, 3)->nullable();
            $table->decimal('weight_max', 10, 3)->nullable();
            $table->decimal('total_grams', 12, 3)->default(0);
            $table->string('supplier_detail', 255)->nullable();
            $table->text('remark')->nullable();
            $table->unsignedBigInteger('approved_by_user_id')->nullable();
            $table->timestamp('approved_at')->index();
            $table->timestamps();

            $table->foreign('product_id', 'psoh_product_fk')->references('id')->on('products')->cascadeOnDelete();
            $table->foreign('supplier_id', 'psoh_supplier_fk')->references('id')->on('suppliers')->cascadeOnDelete();
            $table->foreign('supplier_product_id', 'psoh_sp_fk')->references('id')->on('supplier_products')->nullOnDelete();
            $table->foreign('order_id', 'psoh_order_fk')->references('id')->on('orders')->cascadeOnDelete();
            $table->foreign('order_line_id', 'psoh_order_line_fk')->references('id')->on('order_lines')->cascadeOnDelete();
            $table->foreign('approved_order_id', 'psoh_ao_fk')->references('id')->on('approved_orders')->nullOnDelete();
            $table->foreign('approved_by_user_id', 'psoh_user_fk')->references('id')->on('users')->nullOnDelete();

            $table->index(['product_id', 'approved_at'], 'psoh_prod_approved_idx');
            $table->index(['supplier_id', 'approved_at'], 'psoh_sup_approved_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_supplier_order_histories');

        Schema::table('approved_orders', function (Blueprint $table) {
            if (Schema::hasColumn('approved_orders', 'product_id')) {
                $table->dropForeign('ao_product_fk');
                $table->dropIndex('ao_product_idx');
                $table->dropColumn('product_id');
            }
        });
    }
};
