<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('ai_metric_definitions')) {
            Schema::create('ai_metric_definitions', function (Blueprint $table) {
                $table->id();
                $table->string('key', 100)->unique();
                $table->string('name', 160);
                $table->string('domain', 64)->index();
                $table->text('business_definition');
                $table->text('formula_description')->nullable();
                $table->json('allowed_dimensions')->nullable();
                $table->json('allowed_filters')->nullable();
                $table->string('permission_key', 100)->default('authenticated');
                $table->unsignedInteger('version')->default(1);
                $table->string('status', 24)->default('active')->index();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('ai_query_definitions')) {
            Schema::create('ai_query_definitions', function (Blueprint $table) {
                $table->id();
                $table->string('key', 100)->unique();
                $table->string('title', 160);
                $table->text('description');
                $table->string('query_type', 32)->default('builder'); // builder | executor
                $table->string('domain', 64)->index();
                $table->json('query_config');
                $table->json('parameter_schema')->nullable();
                $table->string('permission_key', 100)->default('authenticated');
                $table->string('scope_mode', 32)->default('branch'); // global | branch | department | self_or_global
                $table->unsignedInteger('cache_ttl_seconds')->default(300);
                $table->unsignedSmallInteger('max_rows')->default(100);
                $table->unsignedTinyInteger('timeout_seconds')->default(10);
                $table->unsignedInteger('version')->default(1);
                $table->string('approval_status', 24)->default('draft')->index(); // draft | approved | rejected | archived
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('approved_at')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_query_definitions');
        Schema::dropIfExists('ai_metric_definitions');
    }
};
