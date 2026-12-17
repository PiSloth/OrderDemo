<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyKnowledgeSheetActivity extends Model
{
    protected $table = 'company_knowledge_sheet_activities';

    public const UPDATED_AT = null;

    protected $fillable = [
        'sheet_id',
        'user_id',
        'action',
        'row_id',
        'column_key',
        'old_value',
        'new_value',
        'summary',
        'created_at',
    ];

    protected $casts = [
        'row_id' => 'integer',
        'created_at' => 'datetime',
    ];

    public function sheet(): BelongsTo
    {
        return $this->belongsTo(CompanyKnowledgeSheet::class, 'sheet_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
