<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class BrandKnowledge extends Model
{
    protected $fillable = ['draft_data', 'published_version_id', 'updated_by'];
    protected $casts = ['draft_data' => 'array'];
    public function versions() { return $this->hasMany(BrandKnowledgeVersion::class); }
    public function publishedVersion() { return $this->belongsTo(BrandKnowledgeVersion::class, 'published_version_id'); }
}
