<?php

namespace App\Services\Excellent;

use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Str;

class ReportFeedbackStore
{
    public const RETENTION_DAYS = 30;
    public const ALLOWED_INBOX_ROLES = ['super_admin', 'technician'];

    protected string $baseDir;
    protected int $retentionDays;

    public function __construct(?string $baseDir = null, int $retentionDays = self::RETENTION_DAYS)
    {
        $this->baseDir = rtrim($baseDir ?: storage_path('app/report-feedback'), '/\\');
        $this->retentionDays = max(1, $retentionDays);
    }

    public function getBaseDir(): string
    {
        return $this->baseDir;
    }

    public function getRetentionDays(): int
    {
        return $this->retentionDays;
    }

    /**
     * Check whether the user is allowed to view/manage the Feedback Inbox.
     * Strictly limited to roles: super_admin and technician.
     */
    public static function canViewInbox(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        $legacyRole = strtolower(trim((string) ($user->role ?? '')));
        if (in_array($legacyRole, self::ALLOWED_INBOX_ROLES, true)) {
            return true;
        }

        try {
            $roles = $user->roles()
                ->pluck('name')
                ->map(fn ($name) => strtolower(trim((string) $name)))
                ->all();

            foreach (self::ALLOWED_INBOX_ROLES as $allowed) {
                if (in_array($allowed, $roles, true)) {
                    return true;
                }
            }
        } catch (\Throwable) {
            // If roles table is unavailable or misconfigured, fall back to legacy role check only
        }

        return false;
    }

    /**
     * Append a feedback entry to the current month's JSONL file under an exclusive lock.
     */
    public function append(array $data): array
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);

        $this->ensureDirectory();

        $record = [
            'id' => (string) Str::uuid(),
            'report_key' => (string) ($data['report_key'] ?? ''),
            'report_title' => (string) ($data['report_title'] ?? ''),
            'module' => (string) ($data['module'] ?? 'todo'),
            'page_path' => (string) ($data['page_path'] ?? '/excellent/dashboard/information-technology'),
            'user_id' => isset($data['user_id']) ? (int) $data['user_id'] : null,
            'user_name' => (string) ($data['user_name'] ?? 'Unknown'),
            'user_department' => $data['user_department'] ?? null,
            'rating' => isset($data['rating']) && in_array((int) $data['rating'], [-1, 1], true) ? (int) $data['rating'] : null,
            'feedback_type' => (string) ($data['feedback_type'] ?? 'polish'),
            'comment' => trim((string) ($data['comment'] ?? '')),
            'filter_context' => is_array($data['filter_context'] ?? null) ? $data['filter_context'] : [],
            'status' => 'open',
            'created_at' => $now->toIso8601String(),
            'updated_at' => $now->toIso8601String(),
            'expires_at' => $now->copy()->addDays($this->retentionDays)->toIso8601String(),
        ];

        $filePath = $this->baseDir . DIRECTORY_SEPARATOR . $now->format('Y-m') . '.jsonl';
        $line = json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . PHP_EOL;

        $fp = fopen($filePath, 'ab');
        if ($fp === false) {
            throw new \RuntimeException("Unable to open report feedback file [{$filePath}] for writing.");
        }

        try {
            if (flock($fp, LOCK_EX)) {
                fwrite($fp, $line);
                fflush($fp);
                flock($fp, LOCK_UN);
            }
        } finally {
            fclose($fp);
        }

        return $record;
    }

    /**
     * List active (non-expired) feedback entries with optional filters and per-report summary.
     */
    public function list(
        ?string $module = null,
        ?string $reportKey = null,
        ?string $status = null,
        ?string $feedbackType = null,
        int $limit = 200
    ): array {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);

        $allActive = $this->readAllActiveRecords($now);

        // Summary across all active records (before filtering)
        $summaryMap = [];
        foreach ($allActive as $rec) {
            $key = (string) ($rec['report_key'] ?? 'unknown');
            if (!isset($summaryMap[$key])) {
                $summaryMap[$key] = [
                    'report_key' => $key,
                    'report_title' => (string) ($rec['report_title'] ?? $key),
                    'module' => (string) ($rec['module'] ?? ''),
                    'total' => 0,
                    'open_count' => 0,
                    'polish_count' => 0,
                    'new_report_count' => 0,
                    'data_issue_count' => 0,
                    'helpful_count' => 0,
                    'thumbs_up' => 0,
                    'thumbs_down' => 0,
                ];
            }

            $summaryMap[$key]['total']++;
            if (($rec['status'] ?? 'open') === 'open') {
                $summaryMap[$key]['open_count']++;
            }

            match ($rec['feedback_type'] ?? '') {
                'polish' => $summaryMap[$key]['polish_count']++,
                'new_report' => $summaryMap[$key]['new_report_count']++,
                'data_issue' => $summaryMap[$key]['data_issue_count']++,
                'helpful' => $summaryMap[$key]['helpful_count']++,
                default => null,
            };

            if (($rec['rating'] ?? null) === 1) {
                $summaryMap[$key]['thumbs_up']++;
            } elseif (($rec['rating'] ?? null) === -1) {
                $summaryMap[$key]['thumbs_down']++;
            }
        }

        $summaryByReport = array_values($summaryMap);
        usort($summaryByReport, function (array $a, array $b) {
            return $b['open_count'] <=> $a['open_count']
                ?: $b['total'] <=> $a['total']
                ?: strcmp($a['report_key'], $b['report_key']);
        });

        // Apply filters
        $filtered = array_filter($allActive, function (array $rec) use ($module, $reportKey, $status, $feedbackType) {
            if ($module && ($rec['module'] ?? '') !== $module) {
                return false;
            }
            if ($reportKey && ($rec['report_key'] ?? '') !== $reportKey) {
                return false;
            }
            if ($status && ($rec['status'] ?? 'open') !== $status) {
                return false;
            }
            if ($feedbackType && ($rec['feedback_type'] ?? '') !== $feedbackType) {
                return false;
            }
            return true;
        });

        $filtered = array_values($filtered);
        usort($filtered, fn (array $a, array $b) => strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? '')));

        return [
            'items' => array_slice($filtered, 0, max(1, $limit)),
            'summary_by_report' => $summaryByReport,
            'total_active' => count($allActive),
            'retention_days' => $this->retentionDays,
        ];
    }

    /**
     * Update the status of an existing feedback entry inside its monthly JSONL file.
     */
    public function updateStatus(string $id, string $status): ?array
    {
        $files = $this->listJsonlFilesDesc();
        $tz = config('app.timezone', 'Asia/Yangon');
        $nowIso = now()->timezone($tz)->toIso8601String();

        foreach ($files as $filePath) {
            $fp = fopen($filePath, 'c+b');
            if ($fp === false) {
                continue;
            }

            $updatedRecord = null;

            try {
                if (!flock($fp, LOCK_EX)) {
                    continue;
                }

                $contents = stream_get_contents($fp);
                $lines = preg_split("/\r\n|\n|\r/", (string) $contents) ?: [];
                $newLines = [];

                foreach ($lines as $rawLine) {
                    $trimmed = trim($rawLine);
                    if ($trimmed === '') {
                        continue;
                    }
                    $decoded = json_decode($trimmed, true);
                    if (!is_array($decoded)) {
                        $newLines[] = $trimmed;
                        continue;
                    }

                    if (($decoded['id'] ?? '') === $id) {
                        $decoded['status'] = $status;
                        $decoded['updated_at'] = $nowIso;
                        $updatedRecord = $decoded;
                        $newLines[] = json_encode($decoded, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    } else {
                        $newLines[] = $trimmed;
                    }
                }

                if ($updatedRecord !== null) {
                    ftruncate($fp, 0);
                    rewind($fp);
                    fwrite($fp, implode(PHP_EOL, $newLines) . PHP_EOL);
                    fflush($fp);
                }

                flock($fp, LOCK_UN);
            } finally {
                fclose($fp);
            }

            if ($updatedRecord !== null) {
                return $updatedRecord;
            }
        }

        return null;
    }

    /**
     * Delete expired feedback entries across all monthly JSONL files.
     * Completely removes empty JSONL files.
     */
    public function pruneExpired(?Carbon $referenceNow = null): array
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = ($referenceNow ? $referenceNow->copy() : now())->timezone($tz);

        $prunedRecords = 0;
        $deletedFiles = 0;
        $remainingRecords = 0;

        foreach ($this->listJsonlFilesDesc() as $filePath) {
            $fp = fopen($filePath, 'c+b');
            if ($fp === false) {
                continue;
            }

            $shouldDelete = false;

            try {
                if (!flock($fp, LOCK_EX)) {
                    continue;
                }

                $contents = stream_get_contents($fp);
                $lines = preg_split("/\r\n|\n|\r/", (string) $contents) ?: [];
                $keptLines = [];

                foreach ($lines as $rawLine) {
                    $trimmed = trim($rawLine);
                    if ($trimmed === '') {
                        continue;
                    }
                    $decoded = json_decode($trimmed, true);
                    if (!is_array($decoded)) {
                        $prunedRecords++;
                        continue;
                    }

                    if ($this->isExpired($decoded, $now)) {
                        $prunedRecords++;
                    } else {
                        $keptLines[] = $trimmed;
                        $remainingRecords++;
                    }
                }

                if (empty($keptLines)) {
                    $shouldDelete = true;
                } else {
                    ftruncate($fp, 0);
                    rewind($fp);
                    fwrite($fp, implode(PHP_EOL, $keptLines) . PHP_EOL);
                    fflush($fp);
                }

                flock($fp, LOCK_UN);
            } finally {
                fclose($fp);
            }

            if ($shouldDelete && file_exists($filePath)) {
                @unlink($filePath);
                $deletedFiles++;
            }
        }

        return [
            'pruned_records' => $prunedRecords,
            'deleted_files' => $deletedFiles,
            'remaining_records' => $remainingRecords,
        ];
    }

    protected function readAllActiveRecords(Carbon $now): array
    {
        $records = [];

        foreach ($this->listJsonlFilesDesc() as $filePath) {
            $lines = @file($filePath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            if (!is_array($lines)) {
                continue;
            }

            foreach ($lines as $line) {
                $decoded = json_decode(trim($line), true);
                if (!is_array($decoded)) {
                    continue;
                }
                if ($this->isExpired($decoded, $now)) {
                    continue;
                }
                $records[] = $decoded;
            }
        }

        return $records;
    }

    protected function isExpired(array $record, Carbon $now): bool
    {
        $expiresAt = $record['expires_at'] ?? null;
        if (is_string($expiresAt) && trim($expiresAt) !== '') {
            try {
                return Carbon::parse($expiresAt)->lte($now);
            } catch (\Throwable) {
                // fall through to created_at check
            }
        }

        $createdAt = $record['created_at'] ?? null;
        if (is_string($createdAt) && trim($createdAt) !== '') {
            try {
                return Carbon::parse($createdAt)->lte($now->copy()->subDays($this->retentionDays));
            } catch (\Throwable) {
                return true;
            }
        }

        return true;
    }

    /**
     * @return array<int, string>
     */
    protected function listJsonlFilesDesc(): array
    {
        if (!is_dir($this->baseDir)) {
            return [];
        }

        $files = glob($this->baseDir . DIRECTORY_SEPARATOR . '*.jsonl') ?: [];
        rsort($files, SORT_STRING);

        return $files;
    }

    protected function ensureDirectory(): void
    {
        if (!is_dir($this->baseDir)) {
            mkdir($this->baseDir, 0755, true);
        }
    }
}
