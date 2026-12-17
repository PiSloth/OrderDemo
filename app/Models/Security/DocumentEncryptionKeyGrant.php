<?php

namespace App\Models\Security;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DocumentEncryptionKeyGrant extends Model
{
    public const TARGET_WORD = 'word';
    public const TARGET_SHEET = 'sheet';

    protected $table = 'document_encryption_key_grants';

    protected $fillable = [
        'target_type',
        'target_id',
        'user_id',
        'wrapped_dek',
        'wrap_algorithm',
        'granted_by',
        'revoked_at',
    ];

    protected $casts = [
        'revoked_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by');
    }
}
