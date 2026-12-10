<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            // Make legacy single-item columns nullable for multi-line product orders
            $table->unsignedBigInteger('category_id')->nullable()->change();
            $table->unsignedBigInteger('grade_id')->nullable()->change();
            $table->unsignedBigInteger('design_id')->nullable()->change();
            $table->unsignedBigInteger('quality_id')->nullable()->change();
            $table->string('detail')->nullable()->change();
            $table->string('weight')->nullable()->change();
            $table->string('size')->nullable()->change();
            $table->integer('qty')->default(0)->change();
            $table->integer('counterstock')->default(0)->change();
            $table->text('note')->nullable()->change();

            if (!Schema::hasColumn('orders', 'department_id')) {
                $table->foreignId('department_id')->nullable()->after('branch_id')->constrained('departments')->nullOnDelete();
            }
            if (!Schema::hasColumn('orders', 'parent_order_id')) {
                $table->foreignId('parent_order_id')->nullable()->after('department_id')->constrained('orders')->nullOnDelete();
            }
            if (!Schema::hasColumn('orders', 'is_scheduled')) {
                $table->boolean('is_scheduled')->default(false)->index()->after('parent_order_id');
            }
            if (!Schema::hasColumn('orders', 'scheduled_for')) {
                $table->timestamp('scheduled_for')->nullable()->index()->after('is_scheduled');
            }
            if (!Schema::hasColumn('orders', 'backorder_reason')) {
                $table->string('backorder_reason', 50)->nullable()->after('scheduled_for');
            }
            if (!Schema::hasColumn('orders', 'shortfall_action')) {
                $table->string('shortfall_action', 50)->nullable()->after('backorder_reason');
            }
            if (!Schema::hasColumn('orders', 'validator_remark')) {
                $table->text('validator_remark')->nullable()->after('note');
            }
            if (!Schema::hasColumn('orders', 'validated_by_user_id')) {
                $table->foreignId('validated_by_user_id')->nullable()->after('validator_remark')->constrained('users')->nullOnDelete();
            }
            if (!Schema::hasColumn('orders', 'validated_at')) {
                $table->timestamp('validated_at')->nullable()->after('validated_by_user_id');
            }
        });

        Schema::table('order_histories', function (Blueprint $table) {
            if (!Schema::hasColumn('order_histories', 'validator_remark')) {
                $table->text('validator_remark')->nullable()->after('content');
            }
            if (!Schema::hasColumn('order_histories', 'todo_list_id')) {
                $table->foreignId('todo_list_id')->nullable()->after('validator_remark')->constrained('todo_lists')->nullOnDelete();
            }
        });

        Schema::create('order_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('parent_order_line_id')->nullable()->constrained('order_lines')->nullOnDelete();
            $table->foreignId('product_id')->nullable()->constrained('products')->nullOnDelete();
            $table->string('odoo_reference_snapshot', 100)->nullable();
            $table->string('product_name_snapshot', 255)->nullable();
            $table->string('product_detail', 255)->nullable();
            $table->integer('counter_stock')->default(0);
            $table->decimal('weight_min', 10, 3);
            $table->decimal('weight_max', 10, 3);
            $table->string('size_min', 50)->nullable();
            $table->string('size_max', 50)->nullable();
            $table->integer('requested_qty')->default(1);
            $table->integer('confirmed_qty')->nullable();
            $table->integer('approved_qty')->nullable();
            $table->integer('qty')->default(1);
            $table->integer('arrived_qty')->default(0);
            $table->integer('return_qty')->default(0);
            $table->integer('closed_qty')->default(0);
            $table->text('note')->nullable();
            $table->timestamps();
        });

        Schema::create('order_line_qty_histories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_line_id')->constrained('order_lines')->cascadeOnDelete();
            $table->string('stage', 30)->index(); // requested, confirmed, approved, arrived, returned, closed
            $table->integer('old_qty')->nullable();
            $table->integer('new_qty');
            $table->integer('diff_qty')->default(0);
            $table->foreignId('changed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('todo_list_id')->nullable()->constrained('todo_lists')->nullOnDelete();
            $table->text('remark')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_line_qty_histories');
        Schema::dropIfExists('order_lines');

        Schema::table('order_histories', function (Blueprint $table) {
            if (Schema::hasColumn('order_histories', 'todo_list_id')) {
                $table->dropConstrainedForeignId('todo_list_id');
            }
            if (Schema::hasColumn('order_histories', 'validator_remark')) {
                $table->dropColumn('validator_remark');
            }
        });

        Schema::table('orders', function (Blueprint $table) {
            foreach (['department_id', 'parent_order_id', 'validated_by_user_id'] as $fk) {
                if (Schema::hasColumn('orders', $fk)) {
                    $table->dropConstrainedForeignId($fk);
                }
            }
            $cols = array_filter(
                ['is_scheduled', 'scheduled_for', 'backorder_reason', 'shortfall_action', 'validator_remark', 'validated_at'],
                fn (string $col) => Schema::hasColumn('orders', $col)
            );
            if (!empty($cols)) {
                $table->dropColumn($cols);
            }
        });
    }
};
