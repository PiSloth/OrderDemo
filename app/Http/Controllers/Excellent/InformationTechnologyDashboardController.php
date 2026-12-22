<?php

namespace App\Http\Controllers\Excellent;

use App\AI\Exceptions\AIProviderException;
use App\Http\Controllers\Controller;
use App\Services\Excellent\ItErpIssueAiReportService;
use App\Services\Excellent\ItErpIssueReportService;
use App\Services\Excellent\ItTodoAiReportService;
use App\Services\Excellent\ItTodoReportService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;

class InformationTechnologyDashboardController extends Controller
{
    public function __construct(
        protected ItTodoReportService $todoReportService,
        protected ItTodoAiReportService $aiReportService,
        protected ItErpIssueReportService $erpIssueReportService,
        protected ItErpIssueAiReportService $erpAiReportService,
    ) {}

    public function index(Request $request): Response
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);

        $defaultStart = $now->copy()->startOfMonth();
        $defaultEnd = $now->copy()->endOfMonth();

        $startDate = $this->parseDate($request->query('start_date'), $tz) ?? $defaultStart;
        $endDate = $this->parseDate($request->query('end_date'), $tz) ?? $defaultEnd;

        if ($startDate->gt($endDate)) {
            [$startDate, $endDate] = [$endDate, $startDate];
        }

        $scope = $request->query('scope', 'it');
        if (!in_array($scope, ['it', 'all'], true)) {
            $scope = 'it';
        }

        $rawTarget = $request->query('target', 10);
        $monthlyTarget = is_numeric($rawTarget) ? (int) $rawTarget : 10;
        $monthlyTarget = max(1, min(500, $monthlyTarget));

        $rawLocationId = $request->query('location_id');
        $locationId = ($rawLocationId !== null && $rawLocationId !== '' && is_numeric($rawLocationId))
            ? (int) $rawLocationId
            : null;

        $module = $request->query('module', 'todo');
        if (!in_array($module, ['todo', 'erp_issues'], true)) {
            $module = 'todo';
        }

        $report = null;
        $erpReport = null;

        if ($module === 'erp_issues') {
            $erpReport = $this->erpIssueReportService->buildReport(
                startDate: $startDate,
                endDate: $endDate,
                locationId: $locationId,
            );
        } else {
            $report = $this->todoReportService->buildReport(
                startDate: $startDate,
                endDate: $endDate,
                scope: $scope,
                monthlyTarget: $monthlyTarget,
                locationId: $locationId,
            );
        }

        return Inertia::render('Excellent/Dashboard/InformationTechnology', [
            'report' => $report,
            'erpReport' => $erpReport,
            'canViewFeedbackInbox' => \App\Services\Excellent\ReportFeedbackStore::canViewInbox($request->user()),
            'filters' => [
                'start_date' => $startDate->toDateString(),
                'end_date' => $endDate->toDateString(),
                'scope' => $scope,
                'target' => $monthlyTarget,
                'location_id' => $locationId,
                'module' => $module,
            ],
        ]);
    }

    public function generateAiReport(Request $request): JsonResponse
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);

        $startDate = $this->parseDate($request->input('start_date'), $tz) ?? $now->copy()->startOfMonth();
        $endDate = $this->parseDate($request->input('end_date'), $tz) ?? $now->copy()->endOfMonth();

        if ($startDate->gt($endDate)) {
            [$startDate, $endDate] = [$endDate, $startDate];
        }

        $scope = $request->input('scope', 'it');
        if (!in_array($scope, ['it', 'all'], true)) {
            $scope = 'it';
        }

        $rawLocationId = $request->input('location_id');
        $locationId = ($rawLocationId !== null && $rawLocationId !== '' && is_numeric($rawLocationId))
            ? (int) $rawLocationId
            : null;

        $language = $request->input('language', 'my');
        if (!in_array($language, ['en', 'my', 'bilingual'], true)) {
            $language = 'my';
        }

        try {
            $result = $this->aiReportService->generateReport(
                user: $request->user(),
                startDate: $startDate,
                endDate: $endDate,
                scope: $scope,
                locationId: $locationId,
                language: $language,
            );

            return response()->json($result);
        } catch (AIProviderException $e) {
            return response()->json([
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            Log::error('Failed to generate IT Todo AI management report', [
                'error' => $e->getMessage(),
                'user_id' => $request->user()?->id,
                'start_date' => $startDate->toDateString(),
                'end_date' => $endDate->toDateString(),
                'scope' => $scope,
            ]);

            return response()->json([
                'message' => 'Failed to generate AI management report. Please try again.',
            ], 500);
        }
    }

    public function generateErpAiReport(Request $request): JsonResponse
    {
        $tz = config('app.timezone', 'Asia/Yangon');
        $now = now()->timezone($tz);

        $startDate = $this->parseDate($request->input('start_date'), $tz) ?? $now->copy()->startOfMonth();
        $endDate = $this->parseDate($request->input('end_date'), $tz) ?? $now->copy()->endOfMonth();

        if ($startDate->gt($endDate)) {
            [$startDate, $endDate] = [$endDate, $startDate];
        }

        $rawLocationId = $request->input('location_id');
        $locationId = ($rawLocationId !== null && $rawLocationId !== '' && is_numeric($rawLocationId))
            ? (int) $rawLocationId
            : null;

        $language = $request->input('language', 'my');
        if (!in_array($language, ['en', 'my', 'bilingual'], true)) {
            $language = 'my';
        }

        try {
            $result = $this->erpAiReportService->generateReport(
                user: $request->user(),
                startDate: $startDate,
                endDate: $endDate,
                locationId: $locationId,
                language: $language,
            );

            return response()->json($result);
        } catch (AIProviderException $e) {
            return response()->json([
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            Log::error('Failed to generate ERP Issue AI management report', [
                'error' => $e->getMessage(),
                'user_id' => $request->user()?->id,
                'start_date' => $startDate->toDateString(),
                'end_date' => $endDate->toDateString(),
            ]);

            return response()->json([
                'message' => 'Failed to generate AI management report. Please try again.',
            ], 500);
        }
    }

    protected function parseDate(mixed $value, string $tz): ?Carbon
    {
        if (!is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return Carbon::createFromFormat('Y-m-d', trim($value), $tz)->startOfDay();
        } catch (\Throwable) {
            try {
                return Carbon::parse(trim($value), $tz)->startOfDay();
            } catch (\Throwable) {
                return null;
            }
        }
    }
}
