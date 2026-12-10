<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Branch extends Model
{
    use HasFactory;
    protected $guarded = [];

    public function checklists(): HasMany
    {
        return $this->hasMany(BranchChecklist::class);
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function sales(): HasMany
    {
        return $this->hasMany(Sale::class);
    }

    public function resolvePrefix(): string
    {
        $prefix = strtoupper(trim((string) ($this->prefix ?? '')));
        if ($prefix !== '') {
            return $prefix;
        }

        $name = trim((string) ($this->name ?? ''));
        if (preg_match('/^branch\s*(\d+)/i', $name, $m)) {
            return 'BR' . $m[1];
        }

        $clean = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $name));
        return $clean !== '' ? substr($clean, 0, 4) : ('BR' . ($this->id ?? '0'));
    }
}
