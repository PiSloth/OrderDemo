<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('product_arrivals')) {
            Schema::create('product_arrivals', function (Blueprint $table) {
                $table->id();
                $table->string('arrival_number', 50)->unique();
                $table->foreignId('supplier_id')->constrained('suppliers')->cascadeOnDelete();
                $table->date('arrival_date')->index();
                $table->foreignId('received_branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->foreignId('received_location_id')->nullable()->constrained('locations')->nullOnDelete();
                $table->text('remark')->nullable();
                $table->foreignId('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }

        if (!Schema::hasTable('product_arrival_lines')) {
            Schema::create('product_arrival_lines', function (Blueprint $table) {
                $table->id();
                $table->foreignId('product_arrival_id')->constrained('product_arrivals')->cascadeOnDelete();
                $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
                $table->decimal('weight_min', 10, 3)->nullable();
                $table->decimal('weight_max', 10, 3)->nullable();
                $table->unsignedInteger('arrived_qty');
                $table->unsignedInteger('return_qty')->default(0);
                $table->unsignedInteger('mapped_qty')->default(0);
                $table->string('note', 500)->nullable();
                $table->timestamps();

                $table->index(['product_id', 'arrived_qty']);
            });
        }

        Schema::dropIfExists('product_arrival_order_mappings');
        Schema::create('product_arrival_order_mappings', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('product_arrival_line_id');
            $table->unsignedBigInteger('order_id');
            $table->unsignedBigInteger('order_line_id');
            $table->unsignedInteger('mapped_qty');
            $table->unsignedInteger('transferred_qty')->default(0);
            $table->timestamp('transferred_at')->nullable();
            $table->unsignedBigInteger('transferred_to_branch_id')->nullable();
            $table->unsignedBigInteger('transferred_to_location_id')->nullable();
            $table->unsignedBigInteger('mapped_by_user_id')->nullable();
            $table->text('remark')->nullable();
            $table->timestamps();

            $table->foreign('product_arrival_line_id', 'paom_arrival_line_fk')->references('id')->on('product_arrival_lines')->cascadeOnDelete();
            $table->foreign('order_id', 'paom_order_fk')->references('id')->on('orders')->cascadeOnDelete();
            $table->foreign('order_line_id', 'paom_order_line_fk')->references('id')->on('order_lines')->cascadeOnDelete();
            $table->foreign('transferred_to_branch_id', 'paom_to_branch_fk')->references('id')->on('branches')->nullOnDelete();
            $table->foreign('transferred_to_location_id', 'paom_to_loc_fk')->references('id')->on('locations')->nullOnDelete();
            $table->foreign('mapped_by_user_id', 'paom_mapped_by_fk')->references('id')->on('users')->nullOnDelete();

            $table->index(['order_id', 'transferred_at'], 'paom_order_transferred_idx');
            $table->index(['order_line_id'], 'paom_order_line_idx');
        });

        Schema::table('product_movements', function (Blueprint $table) {
            if (!Schema::hasColumn('product_movements', 'location_id')) {
                $table->foreignId('location_id')->nullable()->after('department_id')->constrained('locations')->nullOnDelete();
            }
            if (!Schema::hasColumn('product_movements', 'from_location_id')) {
                $table->foreignId('from_location_id')->nullable()->after('location_id')->constrained('locations')->nullOnDelete();
            }
            if (!Schema::hasColumn('product_movements', 'to_location_id')) {
                $table->foreignId('to_location_id')->nullable()->after('from_location_id')->constrained('locations')->nullOnDelete();
            }
            if (!Schema::hasColumn('product_movements', 'product_arrival_line_id')) {
                $table->foreignId('product_arrival_line_id')->nullable()->after('order_line_id')->constrained('product_arrival_lines')->nullOnDelete();
            }
        });
    }

    public function down(): void
    {
        Schema::table('product_movements', function (Blueprint $table) {
            foreach (['product_arrival_line_id', 'to_location_id', 'from_location_id', 'location_id'] as $col) {
                if (Schema::hasColumn('product_movements', $col)) {
                    $table->dropConstrainedForeignId($col);
                }
            }
        });

        Schema::dropIfExists('product_arrival_order_mappings');
        Schema::dropIfExists('product_arrival_lines');
        Schema::dropIfExists('product_arrivals');
    }
};
