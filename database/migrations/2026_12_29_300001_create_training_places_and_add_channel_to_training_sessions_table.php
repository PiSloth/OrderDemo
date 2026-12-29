<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('training_places', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('name');
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::table('training_sessions', function (Blueprint $table) {
            $table->string('channel', 20)->nullable()->after('duration_days'); // online, ground
            $table->foreignId('training_place_id')
                ->nullable()
                ->after('channel')
                ->constrained('training_places')
                ->nullOnDelete();
        });

        // Backfill existing sessions cleanly without breaking existing records
        $sessions = DB::table('training_sessions')
            ->select(['id', 'venue', 'meeting_link', 'created_by'])
            ->get();

        $placeCache = [];
        foreach ($sessions as $row) {
            $venue = trim((string) ($row->venue ?? ''));
            $meetLink = trim((string) ($row->meeting_link ?? ''));

            if ($meetLink !== '' && $venue === '') {
                DB::table('training_sessions')
                    ->where('id', $row->id)
                    ->update(['channel' => 'online']);
            } elseif ($venue !== '') {
                $cacheKey = mb_strtolower($venue, 'UTF-8');
                if (!isset($placeCache[$cacheKey])) {
                    $existing = DB::table('training_places')
                        ->whereRaw('LOWER(name) = ?', [$cacheKey])
                        ->value('id');

                    if ($existing) {
                        $placeCache[$cacheKey] = (int) $existing;
                    } else {
                        $placeCache[$cacheKey] = (int) DB::table('training_places')->insertGetId([
                            'branch_id' => null,
                            'location_id' => null,
                            'name' => $venue,
                            'is_active' => true,
                            'created_by' => $row->created_by,
                            'created_at' => now(),
                            'updated_at' => now(),
                        ]);
                    }
                }

                DB::table('training_sessions')
                    ->where('id', $row->id)
                    ->update([
                        'channel' => 'ground',
                        'training_place_id' => $placeCache[$cacheKey],
                    ]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('training_sessions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('training_place_id');
            $table->dropColumn('channel');
        });

        Schema::dropIfExists('training_places');
    }
};
