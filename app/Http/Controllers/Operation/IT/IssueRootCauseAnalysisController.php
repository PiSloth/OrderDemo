<?php

namespace App\Http\Controllers\Operation\IT;

use App\Http\Controllers\Controller;
use App\IssueTracking\Models\Issue;
use App\IssueTracking\Models\IssueCategory;
use App\IssueTracking\Models\IssueRootCause;
use App\IssueTracking\Models\IssueRootCauseLog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Spatie\SimpleExcel\SimpleExcelWriter;

class IssueRootCauseAnalysisController extends Controller
{
    /**
     * Display IT Issues Root Cause Analysis page with 2 tabs:
     * Tab 1: Issues list with root cause & remark (paginated 5 per page)
     * Tab 2: Root cause summary grouped by root cause category -> issue category
     */
    public function index(Request $request)
    {
        $rootCauseDate = $request->input('root_cause_date');
        $startDate = $request->input('start_date');
        $endDate = $request->input('end_date');
        $search = $request->input('search');
        $activeTab = $request->input('tab', 'list'); // 'list' | 'summary'

        // 1. Query issues for Tab 1
        $query = $this->buildIssuesQuery($request, [
            'category',
            'status',
            'assignedUser',
            'creator.department',
            'rootCauses',
            'messages' => fn($q) => $q->where('is_log_note', true)->latest(),
        ]);

        // Paginate 5 items per page as requested
        $issues = $query->paginate(5)->withQueryString();

        // Populate remark from pivot or from historical log notes in issue_messages
        $issues->getCollection()->transform(function ($issue) {
            $remark = $issue->root_cause_remark;
            $rc = $issue->rootCauses->first();
            if ($rc) {
                $rc->remark = $remark;
                if (!isset($rc->pivot)) {
                    $rc->pivot = new \stdClass();
                }
                $rc->pivot->remark = $remark;
            }
            return $issue;
        });

        // 2. Tab 2: Root cause summary grouped by:
        //    Level 1: Root Cause Category
        //    Level 2: Issue Category
        //    Level 3: Reported By Person's Department Name
        $summaryQuery = DB::table('issue_root_cause_logs as log')
            ->join('issue_root_causes as rc', 'log.root_cause_id', '=', 'rc.id')
            ->join('issues as i', 'log.issue_id', '=', 'i.id')
            ->leftJoin('issue_categories as ic', 'i.issue_category_id', '=', 'ic.id')
            ->leftJoin('users as u', 'i.created_by', '=', 'u.id')
            ->leftJoin('departments as d', 'u.department_id', '=', 'd.id')
            ->whereNull('i.deleted_at');

        if ($rootCauseDate) {
            $summaryQuery->whereDate('log.created_at', $rootCauseDate);
        } elseif ($startDate && $endDate) {
            $summaryQuery->whereBetween('log.created_at', [$startDate . ' 00:00:00', $endDate . ' 23:59:59']);
        } elseif ($startDate) {
            $summaryQuery->whereDate('log.created_at', '>=', $startDate);
        } elseif ($endDate) {
            $summaryQuery->whereDate('log.created_at', '<=', $endDate);
        }

        $hasCategoryCol = \Illuminate\Support\Facades\Schema::hasColumn('issue_root_causes', 'category');
        $selectCols = [
            'rc.id as root_cause_id',
            'rc.name as root_cause_name',
            'ic.id as issue_category_id',
            'ic.name as issue_category_name',
            'd.id as department_id',
            'd.name as department_name',
            'i.id as issue_id',
        ];
        if ($hasCategoryCol) {
            $selectCols[] = 'rc.category as root_cause_category';
        } else {
            $selectCols[] = DB::raw("'General' as root_cause_category");
        }

        $summaryLogs = $summaryQuery->select($selectCols)->get();

        $groupedSummary = [];
        foreach ($summaryLogs as $row) {
            $rcCategory = !empty($row->root_cause_category) ? trim($row->root_cause_category) : 'General';
            $issueCategory = !empty($row->issue_category_name) ? trim($row->issue_category_name) : 'Unassigned Category';
            $issueCategoryId = $row->issue_category_id ?? 0;
            $deptName = !empty($row->department_name) ? trim($row->department_name) : 'No Department';
            $deptId = $row->department_id ?? 0;
            $rcName = trim($row->root_cause_name);

            // Level 1: Root Cause Category
            if (!isset($groupedSummary[$rcCategory])) {
                $groupedSummary[$rcCategory] = [
                    'root_cause_category' => $rcCategory,
                    'total_count' => 0,
                    'issue_categories' => [],
                ];
            }
            $groupedSummary[$rcCategory]['total_count']++;

            // Level 2: Issue Category
            if (!isset($groupedSummary[$rcCategory]['issue_categories'][$issueCategory])) {
                $groupedSummary[$rcCategory]['issue_categories'][$issueCategory] = [
                    'issue_category_id' => $issueCategoryId,
                    'issue_category_name' => $issueCategory,
                    'total_count' => 0,
                    'departments' => [],
                ];
            }
            $groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['total_count']++;

            // Level 3: Reported By Department
            if (!isset($groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['departments'][$deptName])) {
                $groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['departments'][$deptName] = [
                    'department_id' => $deptId,
                    'department_name' => $deptName,
                    'total_count' => 0,
                    'root_causes' => [],
                ];
            }
            $groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['departments'][$deptName]['total_count']++;

            // Root causes within Department
            if (!isset($groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['departments'][$deptName]['root_causes'][$rcName])) {
                $groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['departments'][$deptName]['root_causes'][$rcName] = [
                    'root_cause_id' => $row->root_cause_id,
                    'name' => $rcName,
                    'count' => 0,
                ];
            }
            $groupedSummary[$rcCategory]['issue_categories'][$issueCategory]['departments'][$deptName]['root_causes'][$rcName]['count']++;
        }

        // Format summary into index arrays for frontend consumption
        $formattedSummary = array_values(array_map(function ($rcCatGroup) {
            $rcCatGroup['issue_categories'] = array_values(array_map(function ($issueCatGroup) {
                $issueCatGroup['departments'] = array_values(array_map(function ($deptGroup) {
                    $deptGroup['root_causes'] = array_values($deptGroup['root_causes']);
                    usort($deptGroup['root_causes'], fn($a, $b) => $b['count'] <=> $a['count']);
                    return $deptGroup;
                }, $issueCatGroup['departments']));
                usort($issueCatGroup['departments'], fn($a, $b) => strcmp($a['department_name'], $b['department_name']));
                return $issueCatGroup;
            }, $rcCatGroup['issue_categories']));
            usort($rcCatGroup['issue_categories'], fn($a, $b) => strcmp($a['issue_category_name'], $b['issue_category_name']));
            return $rcCatGroup;
        }, $groupedSummary));

        // Sort root cause categories alphabetically
        usort($formattedSummary, fn($a, $b) => strcmp($a['root_cause_category'], $b['root_cause_category']));

        // Master data
        $hasRcCat = \Illuminate\Support\Facades\Schema::hasColumn('issue_root_causes', 'category');
        $rcQuery = IssueRootCause::query();
        if ($hasRcCat) {
            $rcQuery->orderBy('category');
        }
        $rootCauses = $rcQuery->orderBy('name')->get();

        $existingRootCauseCategories = [];
        if ($hasRcCat) {
            $existingRootCauseCategories = IssueRootCause::select('category')
                ->whereNotNull('category')
                ->distinct()
                ->orderBy('category')
                ->pluck('category')
                ->values();
        }

        $defaultCategories = ['Software', 'Hardware', 'Network', 'Human Factor', 'Process', 'Vendor', 'General'];
        $suggestedCategories = collect($existingRootCauseCategories)
            ->merge($defaultCategories)
            ->unique()
            ->values();

        return Inertia::render('Operation/IT/Issues/RootCauses', [
            'issues' => $issues,
            'summary' => $formattedSummary,
            'rootCauses' => $rootCauses,
            'suggestedCategories' => $suggestedCategories,
            'filters' => [
                'root_cause_date' => $rootCauseDate,
                'start_date' => $startDate,
                'end_date' => $endDate,
                'search' => $search,
                'tab' => $activeTab,
            ],
            'totalIssuesCount' => Issue::count(),
            'totalLoggedCount' => DB::table('issue_root_cause_logs')->count(),
        ]);
    }

    /**
     * Build the filtered issues query shared between index and export.
     */
    private function buildIssuesQuery(Request $request, array $relations): Builder
    {
        $rootCauseDate = $request->input('root_cause_date');
        $startDate = $request->input('start_date');
        $endDate = $request->input('end_date');
        $search = $request->input('search');

        $query = Issue::with($relations);

        // Filter by root cause created date
        if ($rootCauseDate) {
            $query->whereHas('rootCauses', function ($q) use ($rootCauseDate) {
                $q->whereDate('issue_root_cause_logs.created_at', $rootCauseDate);
            });
        } elseif ($startDate && $endDate) {
            $query->whereHas('rootCauses', function ($q) use ($startDate, $endDate) {
                $q->whereBetween('issue_root_cause_logs.created_at', [$startDate . ' 00:00:00', $endDate . ' 23:59:59']);
            });
        } elseif ($startDate) {
            $query->whereHas('rootCauses', function ($q) use ($startDate) {
                $q->whereDate('issue_root_cause_logs.created_at', '>=', $startDate);
            });
        } elseif ($endDate) {
            $query->whereHas('rootCauses', function ($q) use ($endDate) {
                $q->whereDate('issue_root_cause_logs.created_at', '<=', $endDate);
            });
        }

        // Search query
        if ($search) {
            $hasRcCatCol = \Illuminate\Support\Facades\Schema::hasColumn('issue_root_causes', 'category');
            $query->where(function ($sub) use ($search, $hasRcCatCol) {
                $sub->where('title', 'like', "%{$search}%")
                    ->orWhere('description', 'like', "%{$search}%")
                    ->orWhereHas('rootCauses', function ($rcQ) use ($search, $hasRcCatCol) {
                        $rcQ->where('name', 'like', "%{$search}%");
                        if ($hasRcCatCol) {
                            $rcQ->orWhere('category', 'like', "%{$search}%");
                        }
                    })
                    ->orWhereHas('messages', function ($mQ) use ($search) {
                        $mQ->where('is_log_note', true)
                            ->where('message', 'like', "%{$search}%");
                    });
            });
        }

        return $query->orderByDesc('id');
    }

    /**
     * Export filtered issues with root cause and remark to Excel (.xlsx).
     */
    public function export(Request $request)
    {
        $query = $this->buildIssuesQuery($request, [
            'rootCauses',
            'messages' => fn($q) => $q->where('is_log_note', true)->latest(),
        ]);

        $tempPath = storage_path('app/it_issue_root_causes_' . now()->format('Ymd_His') . '_' . uniqid() . '.xlsx');
        $downloadName = 'it_issue_root_causes_' . now()->format('Y-m-d') . '.xlsx';

        $writer = SimpleExcelWriter::create($tempPath);
        $writer->addHeader([
            'Issue Title',
            'Issue Description',
            'Root Cause',
            'Root Cause Remark',
        ]);

        $query->chunk(500, function ($issues) use ($writer) {
            foreach ($issues as $issue) {
                $writer->addRow([
                    'Issue Title' => $issue->title ?? '',
                    'Issue Description' => $issue->description ?? '',
                    'Root Cause' => $issue->rootCauses->pluck('name')->filter()->implode(', '),
                    'Root Cause Remark' => $issue->root_cause_remark ?? '',
                ]);
            }
        });

        $writer->close();

        return response()->download($tempPath, $downloadName, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend(true);
    }

    /**
     * Update or assign root cause type and remark for an issue
     */
    public function updateIssueRootCause(Request $request, Issue $issue)
    {
        $validated = $request->validate([
            'root_cause_id' => ['required', 'exists:issue_root_causes,id'],
            'remark' => ['nullable', 'string', 'max:5000'],
        ]);

        $rootCause = IssueRootCause::findOrFail($validated['root_cause_id']);

        // Sync root cause with remark in pivot if column exists, otherwise just sync ID
        $hasPivotRemark = \Illuminate\Support\Facades\Schema::hasColumn('issue_root_cause_logs', 'remark');
        $pivotData = [];
        if ($hasPivotRemark) {
            $pivotData['remark'] = $validated['remark'] ?? null;
        }

        $issue->rootCauses()->sync([
            $validated['root_cause_id'] => $pivotData,
        ]);

        // Always save remark as an issue log note message (existing pattern across the app!)
        if (!empty($validated['remark'])) {
            \App\IssueTracking\Models\IssueMessage::create([
                'issue_id' => $issue->id,
                'created_by' => auth()->id() ?? $issue->created_by,
                'message' => "Root Cause: {$rootCause->name}. Reason / Remark: {$validated['remark']}",
                'is_log_note' => true,
            ]);
        }

        // Record activity log
        $rcCatDisplay = $rootCause->category ?? 'General';
        $issue->activityLogs()->create([
            'action' => 'updated_root_cause',
            'description' => "Root cause set to '{$rootCause->name}' ({$rcCatDisplay}). Remark: " . ($validated['remark'] ?: 'None'),
            'performed_by' => auth()->id() ?? $issue->created_by,
        ]);

        if ($request->wantsJson() && !$request->header('X-Inertia')) {
            return response()->json([
                'success' => true,
                'message' => "Root cause updated to '{$rootCause->name}' successfully.",
                'rootCause' => $rootCause,
                'remark' => $validated['remark'] ?? null,
            ]);
        }

        return back()->with('success', "Root cause updated to '{$rootCause->name}' successfully.");
    }

    /**
     * Create a new root cause type inline with category
     */
    public function storeRootCause(Request $request)
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255', 'unique:issue_root_causes,name'],
            'category' => ['required', 'string', 'max:100'],
        ]);

        $data = ['name' => trim($validated['name'])];
        if (\Illuminate\Support\Facades\Schema::hasColumn('issue_root_causes', 'category')) {
            $data['category'] = trim($validated['category']);
        }

        $rootCause = IssueRootCause::create($data);

        if ($request->wantsJson() || $request->ajax()) {
            return response()->json([
                'success' => true,
                'rootCause' => $rootCause,
            ]);
        }

        return back()->with('success', "Root cause '{$rootCause->name}' created successfully.")
            ->with('newRootCause', $rootCause);
    }
}
