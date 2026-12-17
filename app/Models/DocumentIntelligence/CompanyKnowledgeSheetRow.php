<?php

namespace App\Models\DocumentIntelligence;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyKnowledgeSheetRow extends Model
{
    protected $table = 'company_knowledge_sheet_rows';

    protected $fillable = [
        'sheet_id',
        'row_order',
        'cells',
        'created_by',
        'updated_by',
    ];

    protected $casts = [
        'row_order' => 'integer',
        'cells' => 'array',
    ];

    public function sheet(): BelongsTo
    {
        return $this->belongsTo(CompanyKnowledgeSheet::class, 'sheet_id');
    }

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
