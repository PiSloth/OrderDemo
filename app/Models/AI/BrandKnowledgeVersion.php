<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class BrandKnowledgeVersion extends Model
{
    public $timestamps = false;
    protected $fillable = ['brand_knowledge_id', 'version', 'data', 'published_by', 'published_at'];
    protected $casts = ['data' => 'array', 'published_at' => 'datetime'];
}
