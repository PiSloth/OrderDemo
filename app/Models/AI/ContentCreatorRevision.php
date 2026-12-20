<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class ContentCreatorRevision extends Model
{
    protected $fillable = ['variation_id', 'user_id', 'headline', 'body', 'source', 'instruction'];
}
