<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class ContentCreatorPromptConfiguration extends Model
{
    protected $fillable = ['name', 'draft_components', 'published_version_id', 'updated_by'];
    protected $casts = ['draft_components' => 'array'];
    public function versions() { return $this->hasMany(ContentCreatorPromptVersion::class, 'configuration_id'); }
    public function publishedVersion() { return $this->belongsTo(ContentCreatorPromptVersion::class, 'published_version_id'); }
}
