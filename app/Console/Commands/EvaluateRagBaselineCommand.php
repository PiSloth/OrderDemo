<?php

namespace App\Console\Commands;

use App\DocumentIntelligence\Learning\RagEvaluationService;
use App\Models\User;
use Illuminate\Console\Command;

class EvaluateRagBaselineCommand extends Command
{
    protected $signature = 'di:evaluate-rag
                            {--user= : User ID to run evaluation as}
                            {--json : Output machine-readable JSON}
                            {--evaluate-answers : Also run full answer generation (consumes LLM quota)}';

    protected $description = 'Run the RAG evaluation baseline quality gate over published learning examples.';

    public function handle(RagEvaluationService $evaluator): int
    {
        $userId = $this->option('user');
        $user = $userId ? User::find((int) $userId) : User::query()->where('suspended', false)->orderBy('id')->first();

        if (! $user) {
            $this->error('No active user found to execute RAG evaluation.');

            return self::FAILURE;
        }

        $cases = $evaluator->casesFromPublishedExamples($user);
        $report = $evaluator->evaluate($cases, (bool) $this->option('evaluate-answers'));

        if ($this->option('json')) {
            $this->line(json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) ?: '{}');

            return ($report['failed_cases'] === 0 && $report['permission_isolation_passed'])
                ? self::SUCCESS
                : self::FAILURE;
        }

        $this->info("RAG Evaluation Report (user #{$user->id})");
        $this->table(
            ['Metric', 'Value'],
            [
                ['Total Cases', $report['total_cases']],
                ['Passed / Failed', "{$report['passed_cases']} / {$report['failed_cases']}"],
                ['Pass Rate', $report['pass_rate']],
                ['Retrieval Precision', $report['retrieval_precision']],
                ['Retrieval Recall', $report['retrieval_recall']],
                ['Answer Correctness', $report['answer_correctness']],
                ['Abstention Accuracy', $report['abstention_accuracy']],
                ['Citation Accuracy', $report['citation_accuracy']],
                ['Language Consistency', $report['language_consistency']],
                ['Permission Isolation', $report['permission_isolation_passed'] ? 'PASSED' : 'FAILED'],
            ]
        );

        foreach ($report['per_case_results'] as $row) {
            if (! $row['passed']) {
                $this->warn("FAIL [{$row['id']}] {$row['question']} -> " . implode('; ', $row['failures']));
            }
        }

        return ($report['failed_cases'] === 0 && $report['permission_isolation_passed'])
            ? self::SUCCESS
            : self::FAILURE;
    }
}
