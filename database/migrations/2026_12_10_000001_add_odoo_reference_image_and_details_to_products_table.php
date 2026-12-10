<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            if (!Schema::hasColumn('products', 'odoo_reference')) {
                $table->string('odoo_reference', 100)->nullable()->index()->after('source_product_key');
            }
            if (!Schema::hasColumn('products', 'image_path')) {
                $table->string('image_path', 500)->nullable()->after('length');
            }
            if (!Schema::hasColumn('products', 'details')) {
                $table->json('details')->nullable()->after('image_path');
            }
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $columns = array_filter(
                ['odoo_reference', 'image_path', 'details'],
                fn (string $col) => Schema::hasColumn('products', $col)
            );
            if (!empty($columns)) {
                $table->dropColumn($columns);
            }
        });
    }
};
