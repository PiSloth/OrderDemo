<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (! Schema::hasTable('brand_knowledge')) {
            Schema::create('brand_knowledge', function (Blueprint $table) {
                $table->id();
                $table->json('draft_data')->nullable();
                $table->unsignedBigInteger('published_version_id')->nullable();
                $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('brand_knowledge_versions')) {
            Schema::create('brand_knowledge_versions', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('brand_knowledge_id');
                $table->unsignedInteger('version');
                $table->json('data');
                $table->foreignId('published_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('published_at');
                $table->unique(['brand_knowledge_id', 'version']);
            });
        }
        if (! collect(Schema::getForeignKeys('brand_knowledge_versions'))->contains(fn ($key) => ($key['columns'] ?? []) === ['brand_knowledge_id'])) {
            Schema::table('brand_knowledge_versions', function (Blueprint $table) {
                $table->foreign('brand_knowledge_id', 'brand_knowledge_versions_brand_fk')->references('id')->on('brand_knowledge')->cascadeOnDelete();
            });
        }
        if (! collect(Schema::getForeignKeys('brand_knowledge'))->contains(fn ($key) => ($key['columns'] ?? []) === ['published_version_id'])) {
            Schema::table('brand_knowledge', function (Blueprint $table) {
                $table->foreign('published_version_id', 'brand_knowledge_published_version_fk')->references('id')->on('brand_knowledge_versions')->nullOnDelete();
            });
        }

        Schema::create('brand_reference_examples', function (Blueprint $table) {
            $table->id();
            $table->string('title', 190);
            $table->string('category', 60);
            $table->string('language', 12)->default('my');
            $table->string('platform', 50)->nullable();
            $table->longText('content');
            $table->boolean('approved')->default(false);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['approved', 'category', 'platform']);
        });

        Schema::create('content_creator_prompt_configurations', function (Blueprint $table) {
            $table->id();
            $table->string('name')->default('Default branding prompts');
            $table->json('draft_components')->nullable();
            $table->unsignedBigInteger('published_version_id')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('content_creator_prompt_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('configuration_id')->constrained('content_creator_prompt_configurations')->cascadeOnDelete();
            $table->unsignedInteger('version');
            $table->json('components');
            $table->foreignId('published_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('published_at');
            $table->unique(['configuration_id', 'version']);
        });
        Schema::table('content_creator_prompt_configurations', function (Blueprint $table) {
            $table->foreign('published_version_id', 'cc_prompt_published_fk')->references('id')->on('content_creator_prompt_versions')->nullOnDelete();
        });

        Schema::create('content_creator_generations', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('content_type', 60);
            $table->string('platform', 50);
            $table->text('brief');
            $table->text('additional_context')->nullable();
            $table->string('status', 24)->default('processing');
            $table->foreignId('brand_knowledge_version_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('prompt_version_id')->nullable()->constrained('content_creator_prompt_versions')->nullOnDelete();
            $table->json('assembled_prompt');
            $table->string('provider', 50)->nullable();
            $table->string('model', 100)->nullable();
            $table->string('error_code', 80)->nullable();
            $table->timestamps();
            $table->index(['user_id', 'created_at']);
            $table->index(['status', 'created_at']);
        });

        Schema::create('content_creator_variations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('generation_id')->constrained('content_creator_generations')->cascadeOnDelete();
            $table->unsignedTinyInteger('ordinal');
            $table->string('headline')->nullable();
            $table->longText('body');
            $table->json('validation_flags')->nullable();
            $table->boolean('saved')->default(false);
            $table->timestamps();
            $table->unique(['generation_id', 'ordinal']);
        });

        Schema::create('content_creator_revisions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('variation_id')->constrained('content_creator_variations')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->longText('headline')->nullable();
            $table->longText('body');
            $table->string('source', 20);
            $table->text('instruction')->nullable();
            $table->timestamps();
            $table->index(['variation_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('content_creator_revisions');
        Schema::dropIfExists('content_creator_variations');
        Schema::dropIfExists('content_creator_generations');
        Schema::table('content_creator_prompt_configurations', fn (Blueprint $table) => $table->dropForeign('cc_prompt_published_fk'));
        Schema::dropIfExists('content_creator_prompt_versions');
        Schema::dropIfExists('content_creator_prompt_configurations');
        Schema::dropIfExists('brand_reference_examples');
        Schema::table('brand_knowledge', fn (Blueprint $table) => $table->dropForeign('brand_knowledge_published_version_fk'));
        Schema::dropIfExists('brand_knowledge_versions');
        Schema::dropIfExists('brand_knowledge');
    }
};
