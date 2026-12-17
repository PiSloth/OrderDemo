<?php

namespace App\Models\Security;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserEncryptionKey extends Model
{
    protected $table = 'user_encryption_keys';

    protected $fillable = [
        'user_id',
        'algorithm',
        'public_key_jwk',
        'encrypted_private_key',
        'key_metadata',
    ];

    protected $casts = [
        'public_key_jwk' => 'array',
        'key_metadata' => 'array',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
