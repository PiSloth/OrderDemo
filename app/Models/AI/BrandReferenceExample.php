<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

class BrandReferenceExample extends Model
{
    protected $fillable = ['title', 'category', 'language', 'platform', 'content', 'approved', 'created_by'];
    protected $casts = ['approved' => 'boolean'];
}
