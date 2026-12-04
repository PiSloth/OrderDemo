<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('users', 'expo_push_token')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('expo_push_token', 255)->nullable()->after('remember_token');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('users', 'expo_push_token')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('expo_push_token');
            });
        }
    }
};
