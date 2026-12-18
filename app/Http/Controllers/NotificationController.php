<?php

namespace App\Http\Controllers;

use App\Services\Notifications\NotificationAggregatorService;
use App\Services\Notifications\NotificationCountService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class NotificationController extends Controller
{
    public function __construct(
        protected NotificationAggregatorService $aggregator,
        protected NotificationCountService $countService,
    ) {}

    /**
     * Full Dynamic Notification Center page (Inertia).
     */
    public function index(Request $request): Response
    {
        $user = $request->user();
        $filters = $this->extractFilters($request);

        return Inertia::render('Notifications/Index', [
            'summary' => $this->aggregator->getSummary($user, [
                'module' => $filters['module'],
                'branch_id' => $filters['branch_id'],
            ]),
            'counts' => $this->countService->getCounts($user, [
                'module' => $filters['module'],
                'branch_id' => $filters['branch_id'],
            ]),
            'feed' => $this->aggregator->getFeed($user, $filters),
            'modules' => $this->aggregator->metadata($user),
            'filters' => $filters,
        ]);
    }

    /**
     * Paginated JSON feed of standardized NotificationItem DTOs.
     */
    public function feed(Request $request): JsonResponse
    {
        $user = $request->user();
        $filters = $this->extractFilters($request);

        return response()->json($this->aggregator->getFeed($user, $filters));
    }

    /**
     * Lightweight JSON counts endpoint for the global Notification Bell.
     */
    public function counts(Request $request): JsonResponse
    {
        $user = $request->user();
        $filters = $this->extractFilters($request);

        return response()->json($this->countService->getCounts($user, $filters));
    }

    /**
     * Grouped JSON summary endpoint (e.g. Order status counts grouped by delay time).
     */
    public function summary(Request $request): JsonResponse
    {
        $user = $request->user();
        $filters = $this->extractFilters($request);

        return response()->json($this->aggregator->getSummary($user, $filters));
    }

    /**
     * @return array<string, mixed>
     */
    protected function extractFilters(Request $request): array
    {
        $sort = (string) $request->query('sort', 'oldest');
        if (!in_array($sort, ['oldest', 'newest'], true)) {
            $sort = 'oldest';
        }

        return [
            'module' => trim((string) $request->query('module', 'all')),
            'category' => trim((string) $request->query('category', '')),
            'status_id' => $request->query('status_id', ''),
            'delay_bucket' => trim((string) $request->query('delay_bucket', '')),
            'priority' => trim((string) $request->query('priority', '')),
            'branch_id' => $request->query('branch_id', ''),
            'search' => trim((string) $request->query('search', '')),
            'sort' => $sort,
            'page' => max(1, (int) $request->query('page', 1)),
            'per_page' => max(1, min(100, (int) $request->query('per_page', 20))),
        ];
    }
}
