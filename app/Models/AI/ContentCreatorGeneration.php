<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class ContentCreatorGeneration extends Model
{
    protected $fillable = ['uuid', 'user_id', 'content_type', 'platform', 'brief', 'additional_context', 'status', 'brand_knowledge_version_id', 'prompt_version_id', 'assembled_prompt', 'provider', 'model', 'error_code'];
    protected $hidden = ['assembled_prompt'];
    protected $casts = ['assembled_prompt' => 'array'];
    public function variations() { return $this->hasMany(ContentCreatorVariation::class, 'generation_id')->orderBy('ordinal'); }
    public function user() { return $this->belongsTo(\App\Models\User::class); }
    public function brandKnowledgeVersion() { return $this->belongsTo(BrandKnowledgeVersion::class, 'brand_knowledge_version_id'); }
    public function promptVersion() { return $this->belongsTo(ContentCreatorPromptVersion::class, 'prompt_version_id'); }
}
