<?php

namespace App\Http\Controllers\Performance;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchTarget;
use App\Models\DailyReport;
use App\Models\DailyReportRecord;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Response;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Spatie\SimpleExcel\SimpleExcelWriter;

class BranchScoreController extends Controller
{
    public function index(Request $request): InertiaResponse
    {
        $user = $request->user();
        $reportDate = $request->query('report_date') ?: Carbon::now()->format('Y-m-d');
        $startDateSummary = $request->query('start_date_summary') ?: null;
        $endDateSummary = $request->query('end_date_summary') ?: null;
        $durationFilter = (int) $request->query('duration_filter', 30);

        $isAGM = $user ? $user->can('isAGM') : false;

        $branches = Branch::orderBy('name')->get(['id', 'name']);
        $reportTypes = DailyReport::orderBy('id')->get(['id', 'name', 'description']);

        $initialData = $this->buildDashboardPayload(
            $reportDate,
            $startDateSummary,
            $endDateSummary,
            $durationFilter
        );

        return Inertia::render('Performance/BranchScore', [
            'initialDate' => $reportDate,
            'userBranchId' => $user?->branch_id,
            'isAGM' => $isAGM,
            'branches' => $branches,
            'reportTypes' => $reportTypes,
            'initialData' => $initialData,
        ]);
    }

    public function data(Request $request): JsonResponse
    {
        $reportDate = $request->query('report_date') ?: Carbon::now()->format('Y-m-d');
        $startDateSummary = $request->query('start_date_summary') ?: null;
        $endDateSummary = $request->query('end_date_summary') ?: null;
        $durationFilter = (int) $request->query('duration_filter', 30);

        return response()->json(
            $this->buildDashboardPayload(
                $reportDate,
                $startDateSummary,
                $endDateSummary,
                $durationFilter
            )
        );
    }

    public function entries(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'report_date' => ['required', 'date'],
            'branch_id' => ['nullable', 'integer'],
            'scope' => ['nullable', 'string', 'in:S,O,P'],
        ]);

        $user = $request->user();
        $isAGM = $user ? $user->can('isAGM') : false;
        $branchId = ($isAGM && !empty($validated['branch_id']))
            ? (int) $validated['branch_id']
            : (int) ($user?->branch_id ?? 0);

        $reportDate = $validated['report_date'];
        $scope = $validated['scope'] ?? 'S';

        $hasEntries = DailyReportRecord::query()
            ->where('report_date', '=', $reportDate)
            ->where('branch_id', '=', $branchId)
            ->exists();

        if (!$hasEntries) {
            return response()->json([
                'has_entries' => false,
                'entries' => [],
            ]);
        }

        $entries = DailyReportRecord::query()
            ->select(
                'daily_report_records.id',
                'daily_report_records.daily_report_id',
                'daily_report_records.number',
                'daily_reports.name as report_name',
                'daily_reports.scope as report_scope'
            )
            ->join('daily_reports', 'daily_reports.id', '=', 'daily_report_records.daily_report_id')
            ->where('daily_report_records.report_date', '=', $reportDate)
            ->where('daily_report_records.branch_id', '=', $branchId)
            ->where('daily_reports.scope', 'like', "%{$scope}%")
            ->orderBy('daily_report_records.daily_report_id')
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'daily_report_id' => (int) $row->daily_report_id,
                'name' => $row->report_name,
                'number' => $row->number,
                'scope' => $row->report_scope,
            ])
            ->values();

        return response()->json([
            'has_entries' => true,
            'entries' => $entries,
        ]);
    }

    public function generateRecords(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'report_date' => ['required', 'date'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
        ]);

        $user = $request->user();
        $isAGM = $user ? $user->can('isAGM') : false;
        $branchId = ($isAGM && !empty($validated['branch_id']))
            ? (int) $validated['branch_id']
            : (int) ($user?->branch_id ?? 0);

        if ($branchId <= 0) {
            return response()->json([
                'status' => 'error',
                'message' => 'Please select a branch before generating records.',
            ], 422);
        }

        $reportTypes = DailyReport::all();
        if ($reportTypes->count() < 1) {
            return response()->json([
                'status' => 'no_types',
                'message' => 'First add a new report type before you create a report.',
            ], 422);
        }

        $reportDate = $validated['report_date'];

        $existingTypeIds = DailyReportRecord::query()
            ->where('report_date', '=', $reportDate)
            ->where('branch_id', '=', $branchId)
            ->pluck('daily_report_id')
            ->toArray();

        $allTypeIds = $reportTypes->pluck('id')->toArray();
        $remainingTypeIds = array_diff($allTypeIds, $existingTypeIds);

        if (count($remainingTypeIds) > 0) {
            DB::transaction(function () use ($remainingTypeIds, $user, $branchId, $reportDate) {
                foreach ($remainingTypeIds as $typeId) {
                    DailyReportRecord::create([
                        'daily_report_id' => $typeId,
                        'user_id' => $user->id,
                        'branch_id' => $branchId,
                        'number' => 0,
                        'report_date' => $reportDate,
                    ]);
                }
            });

            return response()->json([
                'status' => 'created',
                'message' => 'New report generated successfully.',
                'created_count' => count($remainingTypeIds),
            ]);
        }

        return response()->json([
            'status' => 'already_created',
            'message' => 'These records were already generated.',
            'created_count' => 0,
        ]);
    }

    public function updateRecord(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'number' => ['required', 'numeric'],
        ]);

        $record = DailyReportRecord::findOrFail($id);
        $user = $request->user();
        $isAGM = $user ? $user->can('isAGM') : false;

        if (!$isAGM && (int) $record->branch_id !== (int) ($user?->branch_id ?? 0)) {
            abort(403, 'Unauthorized to edit records for another branch.');
        }

        $record->update([
            'number' => $validated['number'],
        ]);

        return response()->json([
            'message' => 'Record updated successfully.',
            'record' => [
                'id' => (int) $record->id,
                'number' => $record->number,
            ],
        ]);
    }

    public function deleteRecord(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        if (!$user || !$user->can('isAGM')) {
            abort(403, 'Only AGM can delete records.');
        }

        $record = DailyReportRecord::findOrFail($id);
        $record->delete();

        return response()->json([
            'message' => 'Record deleted successfully.',
        ]);
    }

    public function storeReportType(Request $request): JsonResponse
    {
        $user = $request->user();
        if (!$user || !$user->can('isAGM')) {
            abort(403, 'Only AGM can create report types.');
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string', 'max:255'],
        ]);

        $type = DailyReport::create($validated);

        return response()->json([
            'message' => 'New report type added successfully.',
            'type' => [
                'id' => (int) $type->id,
                'name' => $type->name,
                'description' => $type->description,
            ],
            'reportTypes' => DailyReport::orderBy('id')->get(['id', 'name', 'description']),
        ], 201);
    }

    public function export(Request $request)
    {
        $exportBranchId = $request->query('export_branch_id');
        $startDateRaw = $request->query('start_date');
        $endDateRaw = $request->query('end_date');

        $startDate = $startDateRaw ? Carbon::parse($startDateRaw)->startOfDay() : null;
        $endDate = $endDateRaw ? Carbon::parse($endDateRaw)->endOfDay() : null;

        $dailyBranchReport = DailyReportRecord::query()
            ->select('daily_report_records.*')
            ->with(['branch', 'dailyReport'])
            ->leftJoin('branches', 'branches.id', 'daily_report_records.branch_id')
            ->when($exportBranchId, function ($query) use ($exportBranchId) {
                return $query->where('daily_report_records.branch_id', $exportBranchId);
            })
            ->when($startDate && $endDate, function ($query) use ($startDate, $endDate) {
                return $query->whereBetween('report_date', [$startDate, $endDate]);
            })
            ->when($startDate && !$endDate, function ($query) use ($startDate) {
                return $query->where('report_date', '>=', $startDate);
            })
            ->when(!$startDate && $endDate, function ($query) use ($endDate) {
                return $query->where('report_date', '<=', $endDate);
            })
            ->orderBy('report_date')
            ->orderBy('daily_report_records.daily_report_id')
            ->get();

        $tempFilePath = tempnam(sys_get_temp_dir(), 'pos') . '.xlsx';

        $writer = SimpleExcelWriter::create($tempFilePath)
            ->addHeader([
                'Month',
                'Day',
                'Branch',
                'Title',
                'Quantity',
            ]);

        foreach ($dailyBranchReport as $record) {
            $writer->addRow([
                date('F', strtotime($record->report_date)),
                date('j', strtotime($record->report_date)),
                ucfirst($record->branch?->name ?? ''),
                $record->dailyReport?->name ?? '',
                $record->number,
            ]);
        }

        $writer->close();

        return Response::download(
            $tempFilePath,
            Carbon::now()->format('dmY_His') . '-branch-daily-report.xlsx'
        )->deleteFileAfterSend(true);
    }

    private function buildDashboardPayload(
        string $reportDateStr,
        ?string $startDateSummary,
        ?string $endDateSummary,
        int $durationFilter = 30
    ): array {
        $reportDate = Carbon::parse($reportDateStr);

        // 1. Report type summary grouped by branch & type
        $reportTypeSummary = DailyReportRecord::select(
            'branches.name AS branch',
            'daily_reports.name AS type',
            DB::raw('SUM(daily_report_records.number) AS total')
        )
            ->leftJoin('branches', 'branches.id', 'daily_report_records.branch_id')
            ->leftJoin('daily_reports', 'daily_reports.id', 'daily_report_records.daily_report_id')
            ->when($startDateSummary && $endDateSummary, function ($query) use ($startDateSummary, $endDateSummary) {
                return $query->whereBetween('daily_report_records.report_date', [$startDateSummary, $endDateSummary]);
            })
            ->when($startDateSummary && !$endDateSummary, function ($query) use ($startDateSummary) {
                return $query->where('daily_report_records.report_date', '>=', $startDateSummary);
            })
            ->when(!$startDateSummary && $endDateSummary, function ($query) use ($endDateSummary) {
                return $query->where('daily_report_records.report_date', '<=', $endDateSummary);
            })
            ->groupBy('branches.name', 'daily_reports.name', 'daily_reports.id')
            ->orderBy('branches.name')
            ->orderBy('daily_reports.id')
            ->get();

        $impSummaryMap = [];
        foreach ($reportTypeSummary as $row) {
            $typeKey = $row->type ?? 'Unknown';
            if (!isset($impSummaryMap[$typeKey])) {
                $impSummaryMap[$typeKey] = [];
            }
            $impSummaryMap[$typeKey][] = [
                'name' => ucfirst($row->branch ?? ''),
                'total' => round((float) $row->total, 2),
            ];
        }

        $impSummaryData = [];
        foreach ($impSummaryMap as $type => $items) {
            $impSummaryData[] = [
                'type' => $type,
                'items' => $items,
            ];
        }

        // 2. Rolling duration summary total gram (default 30 days)
        $impSummaryTotalGramRow = DailyReportRecord::select(DB::raw(
            'SUM(CASE WHEN daily_reports.is_sale_gram = true THEN daily_report_records.number ELSE 0 END) AS total_sale,
            SUM(CASE WHEN daily_reports.is_repurchase_gram = true THEN daily_report_records.number ELSE 0 END) AS total_repurchase'
        ))
            ->when($durationFilter > 0, function ($query) use ($durationFilter) {
                return $query->where('daily_report_records.report_date', '>=', Carbon::now()->subDays($durationFilter)->format('Y-m-d'));
            })
            ->when($durationFilter <= 0, function ($query) {
                return $query->where('daily_report_records.report_date', '=', Carbon::now()->format('Y-m-d'));
            })
            ->leftJoin('daily_reports', 'daily_reports.id', 'daily_report_records.daily_report_id')
            ->first();

        $impSummaryTotalGram = [
            'total_sale' => round((float) ($impSummaryTotalGramRow->total_sale ?? 0), 2),
            'total_repurchase' => round((float) ($impSummaryTotalGramRow->total_repurchase ?? 0), 2),
        ];

        // 3. Daily Spirit totals for selected date
        $dailySpiritRow = DailyReportRecord::select(DB::raw(
            'SUM(CASE WHEN daily_reports.is_sale_gram = true THEN daily_report_records.number ELSE 0 END) AS total_sale,
            SUM(CASE WHEN daily_reports.is_repurchase_gram = true THEN daily_report_records.number ELSE 0 END) AS total_repurchase'
        ))
            ->where('daily_report_records.report_date', '=', $reportDateStr)
            ->leftJoin('daily_reports', 'daily_reports.id', 'daily_report_records.daily_report_id')
            ->first();

        // Daily targets (sale grams) for the selected date
        $targetRows = BranchTarget::query()
            ->select('branch_id', 'target_gram')
            ->where('year', (int) $reportDate->year)
            ->where('month', (int) $reportDate->month)
            ->where('day', (int) $reportDate->day)
            ->get();

        $targetGramByBranchId = [];
        $totalTargetGram = 0.0;
        foreach ($targetRows as $tr) {
            $bid = (int) $tr->branch_id;
            $val = (float) ($tr->target_gram ?? 0);
            $targetGramByBranchId[$bid] = $val;
            $totalTargetGram += $val;
        }

        $saleToday = (float) ($dailySpiritRow->total_sale ?? 0);
        $repToday = (float) ($dailySpiritRow->total_repurchase ?? 0);

        $saleDeltaPct = null;
        $saleDir = 0;
        if ($totalTargetGram > 0) {
            $saleDeltaPct = (($saleToday - $totalTargetGram) / $totalTargetGram) * 100.0;
            $saleDir = $saleToday <=> $totalTargetGram;
        }

        $dailySpiritMetrics = [
            'sale' => [
                'today' => round($saleToday, 2),
                'target' => round($totalTargetGram, 2),
                'delta_pct' => is_null($saleDeltaPct) ? null : round((float) $saleDeltaPct, 1),
                'dir' => $saleDir,
            ],
            'repurchase' => [
                'today' => round($repToday, 2),
                'target' => null,
                'delta_pct' => null,
                'dir' => 0,
            ],
            'date' => $reportDateStr,
            'formatted_date' => $reportDate->format('M j, Y'),
        ];

        // 4. Daily Branch Report Cards
        $dailyBranchRecords = DailyReportRecord::select('daily_report_records.*')
            ->with(['branch', 'dailyReport'])
            ->where('report_date', '=', $reportDateStr)
            ->leftJoin('branches', 'branches.id', 'daily_report_records.branch_id')
            ->orderBy('branches.name')
            ->orderBy('daily_report_records.daily_report_id')
            ->get();

        $branchReportMap = [];
        foreach ($dailyBranchRecords as $data) {
            if (!$data->branch || !$data->dailyReport) {
                continue;
            }
            $displayKey = $data->branch->name . ' (' . Carbon::parse($data->report_date)->format('M j, Y') . ')';
            $key = ucfirst($displayKey);

            if (!isset($branchReportMap[$key])) {
                $branchReportMap[$key] = [
                    'key' => $key,
                    'branch_name' => $data->branch->name,
                    'branch_id' => (int) $data->branch_id,
                    'values' => [],
                ];
            }

            if (!isset($branchReportMap[$key]['values'][$data->dailyReport->name])) {
                $branchReportMap[$key]['values'][$data->dailyReport->name] = (float) $data->number;
            }
        }

        $todayAgg = DailyReportRecord::select(
            'branches.name AS branch',
            'daily_report_records.branch_id AS branch_id',
            DB::raw(
                'SUM(CASE WHEN daily_reports.is_sale_gram = true THEN daily_report_records.number ELSE 0 END) AS today_sale_gram,' .
                'SUM(CASE WHEN daily_reports.is_repurchase_gram = true THEN daily_report_records.number ELSE 0 END) AS today_repurchase_gram'
            )
        )
            ->leftJoin('branches', 'branches.id', 'daily_report_records.branch_id')
            ->leftJoin('daily_reports', 'daily_reports.id', 'daily_report_records.daily_report_id')
            ->where('daily_report_records.report_date', '=', $reportDateStr)
            ->groupBy('branches.name', 'daily_report_records.branch_id')
            ->get()
            ->keyBy('branch');

        $dailyBranchReports = [];
        foreach ($branchReportMap as $entry) {
            $v = $entry['values'];
            $getVal = fn (string $name): float => (float) ($v[$name] ?? 0);

            $today = $todayAgg->get($entry['branch_name']);
            $branchSaleToday = (float) ($today->today_sale_gram ?? (
                $getVal('ရွှေ (weight / g)') + $getVal('Pandora (weihgt / g)') + $getVal('18K (weihgt / g)')
            ));
            $branchRepToday = (float) ($today->today_repurchase_gram ?? $getVal('Repurchase (weight / g )'));
            $branchTarget = (float) ($targetGramByBranchId[$entry['branch_id']] ?? 0);

            $branchDeltaPct = null;
            $branchDir = 0;
            if ($branchTarget > 0) {
                $branchDeltaPct = (($branchSaleToday - $branchTarget) / $branchTarget) * 100.0;
                $branchDir = $branchSaleToday <=> $branchTarget;
            }

            $customersIn =
                $getVal('Customer အဝင် ဦးရေ') +
                $getVal('Customer (viber) အဝင်ဦးရေ') +
                $getVal('Customer (Telegram) အဝင်ဦးရေ') +
                $getVal('Customer (tik tok) အဝင်ဦးရေ') +
                $getVal('Customer (messenger)အဝင်ဦးရေ') +
                $getVal('Customer လူဝင်ဦးရေ (Pawn)');

            $dailyBranchReports[] = [
                'key' => $entry['key'],
                'branch_id' => $entry['branch_id'],
                'branch_name' => $entry['branch_name'],
                'metrics' => [
                    'sales_gram' => [
                        'today' => round($branchSaleToday, 2),
                        'target' => round($branchTarget, 2),
                        'delta_pct' => is_null($branchDeltaPct) ? null : round((float) $branchDeltaPct, 1),
                        'dir' => $branchDir,
                    ],
                    'repurchase_gram' => [
                        'today' => round($branchRepToday, 2),
                        'target' => null,
                        'delta_pct' => null,
                        'dir' => 0,
                    ],
                    'customers_in' => round($customersIn, 2),
                ],
                'items' => [
                    'gold' => [
                        'pcs' => $getVal('ရွှေ (pcs)'),
                        'weight' => $getVal('ရွှေ (weight / g)'),
                    ],
                    'k18' => [
                        'pcs' => $getVal('18K (pcs)'),
                        'weight' => $getVal('18K (weihgt / g)'),
                    ],
                    'pandora' => [
                        'pcs' => $getVal('Pandora (pcs)'),
                        'weight' => $getVal('Pandora (weihgt / g)'),
                    ],
                ],
                'pawn' => [
                    'new' => $getVal('အစောင်ရေ အသစ် (Pawn)'),
                    'redeem' => $getVal('အတိုးသွင်း/လက်မှတ်လဲအစောင်ရေ (Pawn)'),
                    'pickup' => $getVal('အရွေးအစောင်ရေ (Pawn)'),
                ],
            ];
        }

        return [
            'daily_spirit_metrics' => $dailySpiritMetrics,
            'daily_branch_reports' => $dailyBranchReports,
            'imp_summary_total_gram' => $impSummaryTotalGram,
            'imp_summary_data' => $impSummaryData,
        ];
    }
}
