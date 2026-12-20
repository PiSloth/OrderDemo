<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class ContentCreatorVariation extends Model
{
    protected $fillable = ['generation_id', 'ordinal', 'headline', 'body', 'validation_flags', 'saved'];
    protected $casts = ['validation_flags' => 'array', 'saved' => 'boolean'];
    public function generation() { return $this->belongsTo(ContentCreatorGeneration::class, 'generation_id'); }
    public function revisions() { return $this->hasMany(ContentCreatorRevision::class, 'variation_id'); }
}
