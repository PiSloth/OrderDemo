<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('test_answers', 'attachments')) {
            Schema::table('test_answers', function (Blueprint $table) {
                $table->json('attachments')->nullable()->after('answer_json');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('test_answers', 'attachments')) {
            Schema::table('test_answers', function (Blueprint $table) {
                $table->dropColumn('attachments');
            });
        }
    }
};
