<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyWordDocumentActivity extends Model
{
    public $timestamps = false;

    protected $table = 'company_word_document_activities';

    protected $fillable = [
        'word_document_id',
        'user_id',
        'action',
        'summary',
        'created_at',
    ];

    protected $casts = [
        'created_at' => 'datetime',
    ];

    public function wordDocument(): BelongsTo
    {
        return $this->belongsTo(CompanyWordDocument::class, 'word_document_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
