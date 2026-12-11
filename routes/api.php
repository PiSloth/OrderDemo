<?php

use App\Http\Controllers\Api\Designs;
use App\Http\Controllers\Api\Psi\HashTagController;
use App\Http\Controllers\Api\Qualities;
use App\Http\Controllers\Api\SupplierController;
use App\Http\Controllers\Api\Users;
use App\Http\Controllers\DesignController;
use App\Http\Controllers\Operation\IT\IssueAssignmentController;
use App\Http\Controllers\Operation\IT\IssueMessageController;
use App\Http\Controllers\Operation\IT\IssueStatusController;
use App\Http\Controllers\Psi\Api\ShapeController;
use App\Http\Middleware\TrackOnlineUsers;
use App\Models\Design;
use App\IssueTracking\Models\Issue;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "api" middleware group. Make something great!
|
*/

Route::middleware('auth:sanctum')->get('/user', function (Request $request) {
    return $request->user();
});

Route::get('/designs', Designs\Index::class)->name('designs.index');
Route::get('/qualities', Qualities\Index::class)->name('qualities.index');
Route::get('/users', Users\Index::class)->name('users.index');
Route::get('/suppliers', SupplierController::class)->name('suppliers');
Route::get('/shapes', ShapeController::class)->name('psi.shapes');
Route::get('/hashtags', HashTagController::class)->name('hashtag');

Route::middleware('auth:sanctum')->prefix('issues')->group(function () {
    Route::get('/', fn() => Issue::query()->with(['status', 'priority', 'importance', 'category'])->paginate(20));
    Route::patch('/{issue}/status', [IssueStatusController::class, 'update']);
    Route::patch('/{issue}/assignment', [IssueAssignmentController::class, 'update']);
    Route::post('/{issue}/messages', [IssueMessageController::class, 'store']);
});

/*
|--------------------------------------------------------------------------
| Mobile Submitter App API Routes (v1)
|--------------------------------------------------------------------------
*/
Route::prefix('v1/mobile')->group(function () {
    // Public Auth
    Route::post('/login', [\App\Http\Controllers\Api\Mobile\MobileAuthController::class, 'login']);

    // Authenticated Mobile Submitter Routes
    Route::middleware(['auth:sanctum', TrackOnlineUsers::class])->group(function () {
        Route::get('/auth/user', [\App\Http\Controllers\Api\Mobile\MobileAuthController::class, 'profile']);
        Route::put('/auth/profile', [\App\Http\Controllers\Api\Mobile\MobileAuthController::class, 'updateProfile']);
        Route::post('/auth/photo', [\App\Http\Controllers\Api\Mobile\MobileAuthController::class, 'uploadPhoto']);
        Route::post('/push-token', [\App\Http\Controllers\Api\Mobile\MobileAuthController::class, 'registerPushToken']);
        Route::post('/auth/logout', [\App\Http\Controllers\Api\Mobile\MobileAuthController::class, 'logout']);

        // Submitter Task Management
        Route::get('/tasks', [\App\Http\Controllers\Api\Mobile\MobileTaskController::class, 'index']);
        Route::get('/tasks/{id}', [\App\Http\Controllers\Api\Mobile\MobileTaskController::class, 'show']);
        Route::post('/tasks/{id}/submit', [\App\Http\Controllers\Api\Mobile\MobileTaskController::class, 'submit']);

        // KPI Approver Queue & Decisions
        Route::get('/kpi-approvals', [\App\Http\Controllers\Api\Mobile\MobileTaskController::class, 'approvals']);
        Route::post('/kpi-approvals/{stepId}/decide', [\App\Http\Controllers\Api\Mobile\MobileTaskController::class, 'decideApproval']);

        // Smart Todo & Productivity Dashboard (Consolidated in TodoListController)
        Route::get('/todo/dashboard', [\App\Http\Controllers\Todo\TodoListController::class, 'mobileDashboard']);
        Route::post('/todo/tasks', [\App\Http\Controllers\Todo\TodoListController::class, 'store']);
        Route::post('/todo/tasks/{todo}/close', [\App\Http\Controllers\Todo\TodoListController::class, 'mobileCloseTask']);
        Route::patch('/todo/tasks/{todo}/toggle-complete', [\App\Http\Controllers\Todo\TodoListController::class, 'toggleComplete']);
        Route::get('/todo/tasks/{todo}/comments', [\App\Http\Controllers\Todo\TodoListController::class, 'mobileComments']);
        Route::post('/todo/tasks/{id}/comments', [\App\Http\Controllers\Todo\TodoListController::class, 'storeComment']);
        Route::post('/todo/task-comments/{commentId}/respond', [\App\Http\Controllers\Todo\TodoListController::class, 'respondActionStep']);

        // In-App Notifications
        Route::get('/notifications', [\App\Http\Controllers\Api\Mobile\MobileNotificationController::class, 'index']);
        Route::patch('/notifications/{id}/read', [\App\Http\Controllers\Api\Mobile\MobileNotificationController::class, 'markAsRead']);
        Route::post('/notifications/read-all', [\App\Http\Controllers\Api\Mobile\MobileNotificationController::class, 'markAllAsRead']);
    });
});

