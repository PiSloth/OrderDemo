<?php

namespace App\Http\Controllers\Order;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Services\Order\OrderAnalysisService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class OrderAnalysisController extends Controller
{
    public function __construct(
        protected OrderAnalysisService $analysisService,
    ) {}

    public function index(Request $request): Response
    {
        $filters = $request->only(['department_id', 'branch_id', 'date_from', 'date_to']);

        return Inertia::render('Orders/OrderAnalysis', [
            'analysis' => $this->analysisService->getAnalysis($filters),
            'filters' => $filters,
            'departments' => Department::orderBy('name')->get(['id', 'name']),
            'branches' => Branch::orderBy('name')->get(['id', 'name']),
        ]);
    }

    public function data(Request $request): JsonResponse
    {
        $filters = $request->only(['department_id', 'branch_id', 'date_from', 'date_to']);

        return response()->json($this->analysisService->getAnalysis($filters));
    }
}
