<?php

namespace App\Models\Training;

use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class TestQuestion extends Model
{
    use HasFactory;

    public const OBJECTIVE_TYPES = [
        'MULTIPLE_CHOICE',
        'MULTI_SELECT',
        'TRUE_FALSE',
    ];

    public const ALL_TYPES = [
        'MULTIPLE_CHOICE',
        'MULTI_SELECT',
        'TRUE_FALSE',
        'SHORT_ANSWER',
        'FILL_IN_BLANKS',
        'LONG_ANSWER',
    ];

    protected $fillable = [
        'test_id',
        'company_document_id',
        'word_document_id',
        'training_id',
        'scope', // 'document', 'catalog', 'global'
        'document_section_reference',
        'question',
        'question_type', // MULTIPLE_CHOICE, TRUE_FALSE, MULTI_SELECT, SHORT_ANSWER, FILL_IN_BLANKS, LONG_ANSWER
        'answer_config',
        'reference_answer',
        'requires_manual_grading',
        'marks',
        'sort_order',
        'created_by',
        'updated_by',
    ];

    protected $casts = [
        'answer_config' => 'array',
        'requires_manual_grading' => 'boolean',
        'marks' => 'float',
        'sort_order' => 'integer',
    ];

    public function isObjective(): bool
    {
        return in_array($this->question_type, self::OBJECTIVE_TYPES, true);
    }

    protected static function booted(): void
    {
        static::created(function (TestQuestion $question): void {
            if ($question->test_id) {
                \Illuminate\Support\Facades\DB::table('test_has_questions')->insertOrIgnore([
                    'test_id' => $question->test_id,
                    'test_question_id' => $question->id,
                    'marks' => $question->attributes['marks'] ?? 1.0,
                    'sort_order' => $question->sort_order ?? 0,
                    'is_mandatory' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });
    }

    public function getMarksAttribute($value)
    {
        if (isset($this->pivot) && isset($this->pivot->marks) && $this->pivot->marks !== null) {
            return (float) $this->pivot->marks;
        }
        return (float) $value;
    }

    public function test(): BelongsTo
    {
        return $this->belongsTo(Test::class);
    }

    public function companyDocument(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'company_document_id');
    }

    public function wordDocument(): BelongsTo
    {
        return $this->belongsTo(CompanyWordDocument::class, 'word_document_id');
    }

    public function training(): BelongsTo
    {
        return $this->belongsTo(Training::class, 'training_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    public function tests(): BelongsToMany
    {
        return $this->belongsToMany(Test::class, 'test_has_questions')
            ->withPivot(['marks', 'sort_order', 'is_mandatory', 'test_section_id'])
            ->withTimestamps();
    }

    public function options(): HasMany
    {
        return $this->hasMany(TestOption::class)->orderBy('sort_order');
    }

    public function answers(): HasMany
    {
        return $this->hasMany(TestAnswer::class);
    }
}
