<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('training_sessions', function (Blueprint $table) {
            $table->string('invite_token', 64)->nullable()->unique()->after('session_code');
        });

        // Backfill existing sessions with unique alphanumeric invite tokens
        $existingIds = DB::table('training_sessions')
            ->whereNull('invite_token')
            ->pluck('id');

        foreach ($existingIds as $id) {
            do {
                $token = Str::random(32);
                $exists = DB::table('training_sessions')
                    ->where('invite_token', $token)
                    ->exists();
            } while ($exists);

            DB::table('training_sessions')
                ->where('id', $id)
                ->update(['invite_token' => $token]);
        }
    }

    public function down(): void
    {
        Schema::table('training_sessions', function (Blueprint $table) {
            $table->dropUnique(['invite_token']);
            $table->dropColumn('invite_token');
        });
    }
};
