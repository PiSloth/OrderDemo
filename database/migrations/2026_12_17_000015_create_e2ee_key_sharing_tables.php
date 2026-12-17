<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('user_encryption_keys')) {
            Schema::create('user_encryption_keys', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
                $table->string('algorithm', 40)->default('RSA-OAEP-256');
                $table->json('public_key_jwk');
                $table->text('encrypted_private_key');
                $table->json('key_metadata');
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('document_encryption_key_grants')) {
            Schema::create('document_encryption_key_grants', function (Blueprint $table) {
                $table->id();
                $table->string('target_type', 20); // 'word' | 'sheet'
                $table->unsignedBigInteger('target_id');
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->text('wrapped_dek');
                $table->string('wrap_algorithm', 40)->default('RSA-OAEP-256');
                $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('revoked_at')->nullable();
                $table->timestamps();

                $table->unique(['target_type', 'target_id', 'user_id'], 'doc_e2ee_grants_unique');
                $table->index(['target_type', 'target_id', 'revoked_at'], 'doc_e2ee_grants_target_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('document_encryption_key_grants');
        Schema::dropIfExists('user_encryption_keys');
    }
};
