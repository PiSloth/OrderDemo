<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('supplier_products', function (Blueprint $table) {
            if (!Schema::hasColumn('supplier_products', 'lead_time_days')) {
                $table->unsignedInteger('lead_time_days')->nullable()->after('max_ar_date');
            }
        });
    }

    public function down(): void
    {
        Schema::table('supplier_products', function (Blueprint $table) {
            if (Schema::hasColumn('supplier_products', 'lead_time_days')) {
                $table->dropColumn('lead_time_days');
            }
        });
    }
};
