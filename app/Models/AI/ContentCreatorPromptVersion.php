<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class ContentCreatorPromptVersion extends Model
{
    public $timestamps = false;
    protected $fillable = ['configuration_id', 'version', 'components', 'published_by', 'published_at'];
    protected $casts = ['components' => 'array', 'published_at' => 'datetime'];
}
