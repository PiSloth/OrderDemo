<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('training_graders')) {
            Schema::create('training_graders', function (Blueprint $table) {
                $table->id();
                $table->foreignId('training_id')->constrained('trainings')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->timestamps();
                $table->unique(['training_id', 'user_id']);
            });
        }

        if (!Schema::hasColumn('tests', 'time_limit_minutes')) {
            Schema::table('tests', function (Blueprint $table) {
                $table->unsignedInteger('time_limit_minutes')->nullable()->after('attempt_limit');
            });
        }

        if (!Schema::hasTable('test_sections')) {
            Schema::create('test_sections', function (Blueprint $table) {
                $table->id();
                $table->foreignId('test_id')->constrained('tests')->cascadeOnDelete();
                $table->string('title', 255);
                $table->text('description')->nullable();
                $table->integer('sort_order')->default(0);
                $table->timestamps();
            });
        }

        Schema::table('test_questions', function (Blueprint $table) {
            if (!Schema::hasColumn('test_questions', 'answer_config')) {
                $table->json('answer_config')->nullable()->after('question_type');
            }
            if (!Schema::hasColumn('test_questions', 'reference_answer')) {
                $table->text('reference_answer')->nullable()->after('answer_config');
            }
            if (!Schema::hasColumn('test_questions', 'requires_manual_grading')) {
                $table->boolean('requires_manual_grading')->default(false)->after('reference_answer');
            }
        });

        if (!Schema::hasColumn('test_has_questions', 'test_section_id')) {
            Schema::table('test_has_questions', function (Blueprint $table) {
                $table->foreignId('test_section_id')
                    ->nullable()
                    ->after('test_question_id')
                    ->constrained('test_sections')
                    ->nullOnDelete();
            });
        }

        Schema::table('test_answers', function (Blueprint $table) {
            if (!Schema::hasColumn('test_answers', 'answer_text')) {
                $table->longText('answer_text')->nullable()->after('selected_option_ids');
            }
            if (!Schema::hasColumn('test_answers', 'answer_json')) {
                $table->json('answer_json')->nullable()->after('answer_text');
            }
            if (!Schema::hasColumn('test_answers', 'grading_status')) {
                $table->string('grading_status', 30)->default('AUTO_GRADED')->after('marks_obtained');
            }
            if (!Schema::hasColumn('test_answers', 'grader_feedback')) {
                $table->text('grader_feedback')->nullable()->after('grading_status');
            }
            if (!Schema::hasColumn('test_answers', 'graded_by')) {
                $table->foreignId('graded_by')
                    ->nullable()
                    ->after('grader_feedback')
                    ->constrained('users')
                    ->nullOnDelete();
            }
            if (!Schema::hasColumn('test_answers', 'graded_at')) {
                $table->dateTime('graded_at')->nullable()->after('graded_by');
            }
        });

        Schema::table('test_attempts', function (Blueprint $table) {
            if (!Schema::hasColumn('test_attempts', 'grading_status')) {
                $table->string('grading_status', 30)->default('COMPLETED')->after('result');
            }
            if (!Schema::hasColumn('test_attempts', 'graded_by')) {
                $table->foreignId('graded_by')
                    ->nullable()
                    ->after('grading_status')
                    ->constrained('users')
                    ->nullOnDelete();
            }
            if (!Schema::hasColumn('test_attempts', 'graded_at')) {
                $table->dateTime('graded_at')->nullable()->after('graded_by');
            }
            if (!Schema::hasColumn('test_attempts', 'grader_notes')) {
                $table->text('grader_notes')->nullable()->after('graded_at');
            }
        });
    }

    public function down(): void
    {
        Schema::table('test_attempts', function (Blueprint $table) {
            if (Schema::hasColumn('test_attempts', 'graded_by')) {
                $table->dropConstrainedForeignId('graded_by');
            }
            $cols = array_filter(['grading_status', 'graded_at', 'grader_notes'], fn ($c) => Schema::hasColumn('test_attempts', $c));
            if ($cols) {
                $table->dropColumn($cols);
            }
        });

        Schema::table('test_answers', function (Blueprint $table) {
            if (Schema::hasColumn('test_answers', 'graded_by')) {
                $table->dropConstrainedForeignId('graded_by');
            }
            $cols = array_filter(['answer_text', 'answer_json', 'grading_status', 'grader_feedback', 'graded_at'], fn ($c) => Schema::hasColumn('test_answers', $c));
            if ($cols) {
                $table->dropColumn($cols);
            }
        });

        if (Schema::hasColumn('test_has_questions', 'test_section_id')) {
            Schema::table('test_has_questions', function (Blueprint $table) {
                $table->dropConstrainedForeignId('test_section_id');
            });
        }

        Schema::table('test_questions', function (Blueprint $table) {
            $cols = array_filter(['answer_config', 'reference_answer', 'requires_manual_grading'], fn ($c) => Schema::hasColumn('test_questions', $c));
            if ($cols) {
                $table->dropColumn($cols);
            }
        });

        Schema::dropIfExists('test_sections');

        if (Schema::hasColumn('tests', 'time_limit_minutes')) {
            Schema::table('tests', function (Blueprint $table) {
                $table->dropColumn('time_limit_minutes');
            });
        }

        Schema::dropIfExists('training_graders');
    }
};
