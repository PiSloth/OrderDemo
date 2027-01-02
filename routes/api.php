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

        // Employee Skill & Performance (Training Portal)
        Route::get('/training/my-trainings', [\App\Http\Controllers\Api\Mobile\MobileTrainingController::class, 'myTrainings']);
        Route::get('/training/invitations/{token}', [\App\Http\Controllers\Api\Mobile\MobileTrainingController::class, 'showInvitation'])
            ->where('token', '[A-Za-z0-9]+');
        Route::get('/training/assignments/{assignment}/tests/{test}', [\App\Http\Controllers\Api\Mobile\MobileTrainingController::class, 'showTest']);
        Route::post('/training/assignments/{assignment}/tests/{test}/submit', [\App\Http\Controllers\Api\Mobile\MobileTrainingController::class, 'submitTest']);
        Route::post('/training/assignments/{assignment}/tests/{test}/upload-evidence', [\App\Http\Controllers\Api\Mobile\MobileTrainingController::class, 'uploadEvidence']);
        Route::delete('/training/assignments/{assignment}/tests/{test}/upload-evidence', [\App\Http\Controllers\Api\Mobile\MobileTrainingController::class, 'deleteEvidence']);
    });
});

/*
|--------------------------------------------------------------------------
| STT AI Foundation API Routes (v1)
|--------------------------------------------------------------------------
| Supports both React + Inertia SPA (cookie session via EnsureFrontendRequestsAreStateful)
| and React Native mobile app (Sanctum Bearer tokens).
*/
Route::prefix('v1/ai')
    ->middleware([
        \Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful::class,
        'auth:sanctum',
        \App\Http\Middleware\EnsureAIAccess::class,
        'throttle:ai-api',
    ])
    ->name('api.v1.ai.')
    ->group(function () {
        Route::get('/conversations', [\App\Http\Controllers\Api\AI\AIConversationController::class, 'index'])
            ->name('conversations.index');
        Route::post('/conversations', [\App\Http\Controllers\Api\AI\AIConversationController::class, 'store'])
            ->name('conversations.store');
        Route::get('/conversations/{uuid}', [\App\Http\Controllers\Api\AI\AIConversationController::class, 'show'])
            ->whereUuid('uuid')
            ->name('conversations.show');
        Route::delete('/conversations/{uuid}', [\App\Http\Controllers\Api\AI\AIConversationController::class, 'destroy'])
            ->whereUuid('uuid')
            ->name('conversations.destroy');

        Route::middleware('throttle:ai-messages')->group(function () {
            Route::post('/conversations/{uuid}/messages', [\App\Http\Controllers\Api\AI\AIMessageController::class, 'store'])
                ->whereUuid('uuid')
                ->name('messages.store');
            Route::post('/conversations/{uuid}/messages/stream', [\App\Http\Controllers\Api\AI\AIMessageController::class, 'stream'])
                ->whereUuid('uuid')
                ->name('messages.stream');
        });

        Route::get('/usage', [\App\Http\Controllers\Api\AI\AIUsageController::class, 'index'])
            ->name('usage.index');

        Route::prefix('meetings')->name('meetings.')->group(function () {
            Route::get('/', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'index'])
                ->name('index');
            Route::post('/', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'store'])
                ->name('store');
            Route::get('/{uuid}', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'show'])
                ->whereUuid('uuid')
                ->name('show');
            Route::patch('/{uuid}', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'update'])
                ->whereUuid('uuid')
                ->name('update');
            Route::post('/{uuid}/chunks', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'uploadChunk'])
                ->whereUuid('uuid')
                ->middleware('throttle:ai-meeting-chunks')
                ->name('chunks.store');
            Route::post('/{uuid}/continue', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'continueRecording'])
                ->whereUuid('uuid')
                ->name('continue');
            Route::post('/{uuid}/finalize', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'finalize'])
                ->whereUuid('uuid')
                ->name('finalize');
            Route::post('/{uuid}/retry-transcription', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'retryTranscription'])
                ->whereUuid('uuid')
                ->name('retry-transcription');
            Route::get('/{uuid}/audio/{segmentIndex?}', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'streamAudio'])
                ->whereUuid('uuid')
                ->whereNumber('segmentIndex')
                ->name('audio.stream');
            Route::post('/{uuid}/transcripts/ai-correct', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'aiCorrectTranscripts'])
                ->whereUuid('uuid')
                ->middleware('throttle:ai-messages')
                ->name('transcripts.ai-correct');
            Route::post('/{uuid}/transcripts/merge', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'mergeTranscripts'])
                ->whereUuid('uuid')
                ->name('transcripts.merge');
            Route::post('/{uuid}/transcripts/{transcript}/split', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'splitTranscript'])
                ->whereUuid('uuid')
                ->whereNumber('transcript')
                ->name('transcripts.split');
            Route::patch('/{uuid}/transcripts/{transcript}', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'updateTranscript'])
                ->whereUuid('uuid')
                ->whereNumber('transcript')
                ->name('transcripts.update');
            Route::get('/{uuid}/export/txt', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'exportTxt'])
                ->whereUuid('uuid')
                ->name('export.txt');
            Route::delete('/{uuid}', [\App\Http\Controllers\Api\AI\MeetingRecordingController::class, 'destroy'])
                ->whereUuid('uuid')
                ->name('destroy');
        });

        Route::prefix('content-creator')->name('content-creator.')->group(function () {
            Route::get('/', [\App\Http\Controllers\Api\AI\ContentCreatorController::class, 'catalog']);
            Route::post('/generations', [\App\Http\Controllers\Api\AI\ContentCreatorController::class, 'generate'])->middleware('throttle:ai-messages');
            Route::get('/generations', [\App\Http\Controllers\Api\AI\ContentCreatorController::class, 'history']);
            Route::get('/generations/{uuid}', [\App\Http\Controllers\Api\AI\ContentCreatorController::class, 'show'])->whereUuid('uuid');
            Route::put('/variations/{variation}', [\App\Http\Controllers\Api\AI\ContentCreatorController::class, 'updateVariation']);
            Route::post('/variations/{variation}/refine', [\App\Http\Controllers\Api\AI\ContentCreatorController::class, 'refine'])->middleware('throttle:ai-messages');
        });

        Route::prefix('content-creator/admin')->middleware(\App\Http\Middleware\EnsureContentCreatorManager::class)->name('content-creator.admin.')->group(function () {
            Route::get('/brand', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'showBrand']);
            Route::put('/brand/draft', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'saveBrand']);
            Route::post('/brand/publish', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'publishBrand']);
            Route::post('/brand/versions/{version}/restore', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'restoreBrandVersion'])->whereNumber('version');
            Route::get('/prompts', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'showPrompts']);
            Route::put('/prompts/draft', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'savePrompts']);
            Route::post('/prompts/publish', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'publishPrompts']);
            Route::post('/prompts/versions/{version}/restore', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'restorePromptVersion'])->whereNumber('version');
            Route::post('/prompts/preview', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'previewPrompt']);
            Route::post('/prompts/test', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'testPrompt'])->middleware('throttle:ai-messages');
            Route::get('/references', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'references']);
            Route::post('/references', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'storeReference']);
            Route::post('/references/{reference}/approve', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'approveReference']);
            Route::post('/references/{reference}/unapprove', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'unapproveReference']);
            Route::delete('/references/{reference}', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'deleteReference']);
            Route::post('/variations/{variation}/promote', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'promoteVariation']);
            Route::get('/generations/{uuid}/prompt', [\App\Http\Controllers\Api\AI\ContentCreatorAdminController::class, 'generationPrompt'])->whereUuid('uuid');
        });

        Route::prefix('admin')
            ->middleware(\App\Http\Middleware\EnsureAIAdmin::class)
            ->name('admin.')
            ->group(function () {
                Route::get('/dashboard', [\App\Http\Controllers\Api\AI\AIAdminDashboardController::class, 'dashboard'])
                    ->name('dashboard');
                Route::get('/settings', [\App\Http\Controllers\Api\AI\AIAdminDashboardController::class, 'settings'])
                    ->name('settings.show');
                Route::put('/settings', [\App\Http\Controllers\Api\AI\AIAdminDashboardController::class, 'updateSettings'])
                    ->name('settings.update');

                // AI Learning Center (administrator review, revision-pinned examples & release controls)
                Route::prefix('learning')
                    ->name('learning.')
                    ->group(function () {
                        Route::get('/summary', [\App\Http\Controllers\AI\AILearningCenterController::class, 'summary']);
                        Route::get('/feedback', [\App\Http\Controllers\AI\AILearningCenterController::class, 'feedbackIndex']);
                        Route::get('/feedback/{feedback}', [\App\Http\Controllers\AI\AILearningCenterController::class, 'inspect'])->whereNumber('feedback');
                        Route::post('/feedback/{feedback}/approve', [\App\Http\Controllers\AI\AILearningCenterController::class, 'approve'])->whereNumber('feedback');
                        Route::post('/feedback/{feedback}/reject', [\App\Http\Controllers\AI\AILearningCenterController::class, 'reject'])->whereNumber('feedback');
                        Route::get('/examples', [\App\Http\Controllers\AI\AILearningCenterController::class, 'examplesIndex']);
                        Route::post('/examples/{example}/publish', [\App\Http\Controllers\AI\AILearningCenterController::class, 'publish'])->whereNumber('example');
                        Route::post('/examples/{example}/unpublish', [\App\Http\Controllers\AI\AILearningCenterController::class, 'unpublish'])->whereNumber('example');
                        Route::post('/evaluate', [\App\Http\Controllers\AI\AILearningCenterController::class, 'evaluate']);
                        Route::get('/export-dataset', [\App\Http\Controllers\AI\AILearningCenterController::class, 'exportDataset']);
                    });
            });
    });

/*
|--------------------------------------------------------------------------
| Company Document Intelligence API Routes (v1)
|--------------------------------------------------------------------------
*/
Route::prefix('v1/di')
    ->middleware([
        \Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful::class,
        'auth:sanctum',
        'throttle:ai-api',
    ])
    ->name('api.v1.di.')
    ->group(function () {
        Route::get('/folders', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentFolderController::class, 'index'])
            ->name('folders.index');
        Route::get('/folders/{folder}', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentFolderController::class, 'show'])
            ->whereNumber('folder')
            ->name('folders.show');
        Route::post('/folders', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentFolderController::class, 'store'])
            ->name('folders.store');
        Route::patch('/folders/{folder}', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentFolderController::class, 'update'])
            ->whereNumber('folder')
            ->name('folders.update');
        Route::delete('/folders/{folder}', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentFolderController::class, 'destroy'])
            ->whereNumber('folder')
            ->name('folders.destroy');
        Route::put('/folders/{folder}/permissions', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentFolderController::class, 'syncPermissions'])
            ->whereNumber('folder')
            ->name('folders.permissions.sync');

        Route::get('/comments/{type}/{identifier}', [\App\Http\Controllers\Api\DocumentIntelligence\DriveCommentController::class, 'index'])
            ->whereIn('type', ['folder', 'document', 'sheet', 'word'])
            ->name('comments.index');
        Route::post('/comments/{type}/{identifier}', [\App\Http\Controllers\Api\DocumentIntelligence\DriveCommentController::class, 'store'])
            ->whereIn('type', ['folder', 'document', 'sheet', 'word'])
            ->name('comments.store');
        Route::patch('/comments/{comment}/resolve', [\App\Http\Controllers\Api\DocumentIntelligence\DriveCommentController::class, 'toggleResolve'])
            ->whereNumber('comment')
            ->name('comments.resolve');
        Route::delete('/comments/{comment}', [\App\Http\Controllers\Api\DocumentIntelligence\DriveCommentController::class, 'destroy'])
            ->whereNumber('comment')
            ->name('comments.destroy');

        Route::get('/documents', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'index'])
            ->name('documents.index');
        Route::get('/documents/ai-indexing-status', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'aiIndexingStatus'])
            ->name('documents.ai-indexing-status');

        Route::prefix('indexing')->name('indexing.')->group(function () {
            Route::get('/dashboard', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'dashboard'])
                ->name('dashboard');
            Route::post('/estimate', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'estimate'])
                ->name('estimate');
            Route::post('/sessions', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'startSession'])
                ->name('sessions.store');
            Route::post('/pause', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'pause'])
                ->name('pause');
            Route::post('/resume', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'resume'])
                ->name('resume');
            Route::post('/retry-failed-batches', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'retryFailedBatches'])
                ->name('retry-failed-batches');
            Route::post('/retry-failed-documents', [\App\Http\Controllers\Api\DocumentIntelligence\BulkIndexingController::class, 'retryFailedDocuments'])
                ->name('retry-failed-documents');
        });
        Route::post('/documents', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'store'])
            ->name('documents.store');
        Route::post('/documents/create-blank', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'createBlank'])
            ->name('documents.create-blank');
        Route::get('/documents/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'show'])
            ->whereUuid('uuid')
            ->name('documents.show');
        Route::patch('/documents/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'update'])
            ->whereUuid('uuid')
            ->name('documents.update');
        Route::delete('/documents/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'destroy'])
            ->whereUuid('uuid')
            ->name('documents.destroy');
        Route::post('/documents/{uuid}/versions', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'uploadVersion'])
            ->whereUuid('uuid')
            ->name('documents.versions.store');
        Route::post('/documents/{uuid}/reindex', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'reindex'])
            ->whereUuid('uuid')
            ->name('documents.reindex');
        Route::get('/documents/{uuid}/preview', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'preview'])
            ->whereUuid('uuid')
            ->name('documents.preview');
        Route::get('/documents/{uuid}/preview-data', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'previewData'])
            ->whereUuid('uuid')
            ->name('documents.preview-data');
        Route::post('/documents/{uuid}/save-edited-version', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'saveEditedVersion'])
            ->whereUuid('uuid')
            ->name('documents.save-edited-version');
        Route::post('/documents/{uuid}/open-as-live', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'openAsLive'])
            ->whereUuid('uuid')
            ->name('documents.open-as-live');
        Route::get('/documents/{uuid}/download', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'download'])
            ->whereUuid('uuid')
            ->name('documents.download');
        Route::put('/documents/{uuid}/permissions', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'syncPermissions'])
            ->whereUuid('uuid')
            ->name('documents.permissions.sync');
        Route::get('/documents/{uuid}/questions', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'questions'])
            ->whereUuid('uuid')
            ->name('documents.questions.index');
        Route::put('/documents/{uuid}/questions/sync', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentController::class, 'syncQuestions'])
            ->whereUuid('uuid')
            ->name('documents.questions.sync');

        // Phase 2: Live Knowledge Sheets
        Route::get('/sheets', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'index'])
            ->name('sheets.index');
        Route::post('/sheets', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'store'])
            ->name('sheets.store');
        Route::get('/sheets/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'show'])
            ->whereUuid('uuid')
            ->name('sheets.show');
        Route::put('/sheets/{uuid}/autosave', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'autoSave'])
            ->whereUuid('uuid')
            ->name('sheets.autosave');
        Route::post('/sheets/{uuid}/presence', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'presence'])
            ->whereUuid('uuid')
            ->name('sheets.presence');
        Route::put('/sheets/{uuid}/permissions', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'syncPermissions'])
            ->whereUuid('uuid')
            ->name('sheets.permissions.sync');
        Route::put('/sheets/{uuid}/encryption', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'updateEncryption'])
            ->whereUuid('uuid')
            ->name('sheets.encryption.update');
        Route::get('/sheets/{uuid}/export-csv', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'exportCsv'])
            ->whereUuid('uuid')
            ->name('sheets.export-csv');
        Route::get('/sheets/{uuid}/export-xlsx', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'exportXlsx'])
            ->whereUuid('uuid')
            ->name('sheets.export-xlsx');
        Route::delete('/sheets/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\KnowledgeSheetController::class, 'destroy'])
            ->whereUuid('uuid')
            ->name('sheets.destroy');

        // Phase 2: Live Word Documents
        Route::get('/word-docs', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'index'])
            ->name('word-docs.index');
        Route::post('/word-docs', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'store'])
            ->name('word-docs.store');
        Route::post('/word-docs/upload-image', [\App\Http\Controllers\Document\CompanyDocumentImageController::class, 'store'])
            ->name('word-docs.upload-image');
        Route::get('/word-docs/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'show'])
            ->whereUuid('uuid')
            ->name('word-docs.show');
        Route::put('/word-docs/{uuid}/autosave', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'autoSave'])
            ->whereUuid('uuid')
            ->name('word-docs.autosave');
        Route::put('/word-docs/{uuid}/permissions', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'syncPermissions'])
            ->whereUuid('uuid')
            ->name('word-docs.permissions.sync');
        Route::put('/word-docs/{uuid}/encryption', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'updateEncryption'])
            ->whereUuid('uuid')
            ->name('word-docs.encryption.update');
        Route::get('/word-docs/{uuid}/export-docx', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'exportDocx'])
            ->whereUuid('uuid')
            ->name('word-docs.export-docx');
        Route::get('/word-docs/{uuid}/questions', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'questions'])
            ->whereUuid('uuid')
            ->name('word-docs.questions.index');
        Route::put('/word-docs/{uuid}/questions/sync', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'syncQuestions'])
            ->whereUuid('uuid')
            ->name('word-docs.questions.sync');
        Route::delete('/word-docs/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\WordDocumentController::class, 'destroy'])
            ->whereUuid('uuid')
            ->name('word-docs.destroy');

        // Method 2: E2EE User Keypair Vault & Collaborator Document-Key Sharing
        Route::get('/e2ee/my-key', [\App\Http\Controllers\Api\DocumentIntelligence\E2eeKeySharingController::class, 'myKey'])
            ->name('e2ee.my-key');
        Route::post('/e2ee/my-key', [\App\Http\Controllers\Api\DocumentIntelligence\E2eeKeySharingController::class, 'storeMyKey'])
            ->name('e2ee.my-key.store');
        Route::get('/e2ee/public-keys', [\App\Http\Controllers\Api\DocumentIntelligence\E2eeKeySharingController::class, 'publicKeys'])
            ->name('e2ee.public-keys');
        Route::get('/e2ee/grants/{type}/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\E2eeKeySharingController::class, 'listGrants'])
            ->whereIn('type', ['word', 'sheet'])
            ->whereUuid('uuid')
            ->name('e2ee.grants.index');
        Route::post('/e2ee/grants/{type}/{uuid}', [\App\Http\Controllers\Api\DocumentIntelligence\E2eeKeySharingController::class, 'storeGrant'])
            ->whereIn('type', ['word', 'sheet'])
            ->whereUuid('uuid')
            ->name('e2ee.grants.store');
        Route::delete('/e2ee/grants/{type}/{uuid}/{userId}', [\App\Http\Controllers\Api\DocumentIntelligence\E2eeKeySharingController::class, 'revokeGrant'])
            ->whereIn('type', ['word', 'sheet'])
            ->whereUuid('uuid')
            ->whereNumber('userId')
            ->name('e2ee.grants.destroy');

        // OnlyOffice Document Server config & viewer status (authenticated user session)
        Route::get('/onlyoffice/{type}/{uuid}/config', [\App\Http\Controllers\Api\DocumentIntelligence\OnlyOfficeController::class, 'config'])
            ->whereIn('type', ['word', 'sheet', 'document'])
            ->whereUuid('uuid')
            ->name('onlyoffice.config');
        Route::get('/onlyoffice/{type}/{uuid}/status', [\App\Http\Controllers\Api\DocumentIntelligence\OnlyOfficeController::class, 'status'])
            ->whereIn('type', ['word', 'sheet', 'document'])
            ->whereUuid('uuid')
            ->name('onlyoffice.status');

        // Admin-only Drive Bin (Trash)
        Route::get('/bin', [\App\Http\Controllers\Api\DocumentIntelligence\DriveBinController::class, 'index'])
            ->name('bin.index');
        Route::post('/bin/{type}/{uuid}/restore', [\App\Http\Controllers\Api\DocumentIntelligence\DriveBinController::class, 'restore'])
            ->whereIn('type', ['file', 'word', 'sheet'])
            ->whereUuid('uuid')
            ->name('bin.restore');
        Route::delete('/bin/{type}/{uuid}/force', [\App\Http\Controllers\Api\DocumentIntelligence\DriveBinController::class, 'forceDelete'])
            ->whereIn('type', ['file', 'word', 'sheet'])
            ->whereUuid('uuid')
            ->name('bin.force-delete');

        // Enterprise Governance: Link Rotation, Lock/Freeze, Re-auth, Audit Trail
        Route::post('/governance/{type}/{identifier}/rotate-link', [\App\Http\Controllers\Api\DocumentIntelligence\DriveGovernanceController::class, 'rotateLink'])
            ->whereIn('type', ['folder', 'document', 'sheet', 'word'])
            ->name('governance.rotate-link');
        Route::post('/governance/{type}/{identifier}/lock', [\App\Http\Controllers\Api\DocumentIntelligence\DriveGovernanceController::class, 'toggleLock'])
            ->whereIn('type', ['folder', 'document', 'sheet', 'word'])
            ->name('governance.lock');
        Route::post('/governance/reauth', [\App\Http\Controllers\Api\DocumentIntelligence\DriveGovernanceController::class, 'reauth'])
            ->name('governance.reauth');
        Route::get('/governance/reauth-status', [\App\Http\Controllers\Api\DocumentIntelligence\DriveGovernanceController::class, 'reauthStatus'])
            ->name('governance.reauth-status');
        Route::post('/audit/client-event', [\App\Http\Controllers\Api\DocumentIntelligence\DriveGovernanceController::class, 'clientEvent'])
            ->name('audit.client-event');
        Route::get('/audit/{type}/{identifier}', [\App\Http\Controllers\Api\DocumentIntelligence\DriveGovernanceController::class, 'itemAudit'])
            ->whereIn('type', ['folder', 'document', 'sheet', 'word'])
            ->name('audit.item');

        // Access Requests Workflow
        Route::get('/access-requests', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAccessRequestController::class, 'index'])
            ->name('access-requests.index');
        Route::post('/access-requests', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAccessRequestController::class, 'store'])
            ->name('access-requests.store');
        Route::post('/access-requests/{accessRequest}/approve', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAccessRequestController::class, 'approve'])
            ->whereNumber('accessRequest')
            ->name('access-requests.approve');
        Route::post('/access-requests/{accessRequest}/deny', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAccessRequestController::class, 'deny'])
            ->whereNumber('accessRequest')
            ->name('access-requests.deny');

        // Admin Governance Console (Audit Export, Policy Ceilings, Offboarding Ownership Transfer)
        Route::get('/admin/audit', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'auditIndex'])
            ->name('admin.audit.index');
        Route::get('/admin/audit/export', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'auditExport'])
            ->name('admin.audit.export');
        Route::get('/admin/policies', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'policiesIndex'])
            ->name('admin.policies.index');
        Route::put('/admin/policies', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'policiesUpsert'])
            ->name('admin.policies.upsert');
        Route::delete('/admin/policies/{policy}', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'policiesDestroy'])
            ->whereNumber('policy')
            ->name('admin.policies.destroy');
        Route::get('/admin/offboarding/flagged', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'flaggedOffboarding'])
            ->name('admin.offboarding.flagged');
        Route::post('/admin/offboarding/transfer', [\App\Http\Controllers\Api\DocumentIntelligence\DriveAdminGovernanceController::class, 'transferOwnership'])
            ->name('admin.offboarding.transfer');

        Route::middleware('throttle:ai-messages')->group(function () {
            Route::post('/documents/{uuid}/summarize', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentAssistantController::class, 'summarize'])
                ->whereUuid('uuid')
                ->name('documents.summarize');
            Route::post('/qa/ask', [\App\Http\Controllers\Api\DocumentIntelligence\DocumentAssistantController::class, 'ask'])
                ->name('qa.ask');
        });

        // Lightweight employee RAG feedback (always pending review — never mutates production retrieval directly)
        Route::post('/rag/feedback', [\App\Http\Controllers\Api\DocumentIntelligence\RagFeedbackController::class, 'store'])
            ->name('rag.feedback.store');
        Route::get('/rag/feedback/mine', [\App\Http\Controllers\Api\DocumentIntelligence\RagFeedbackController::class, 'mine'])
            ->name('rag.feedback.mine');
    });

// OnlyOffice server-to-server signed endpoints (called directly by docs.shwetatar.com)
Route::prefix('v1/onlyoffice')
    ->name('api.onlyoffice.')
    ->group(function () {
        Route::get('/{type}/{uuid}/file', [\App\Http\Controllers\Api\DocumentIntelligence\OnlyOfficeController::class, 'file'])
            ->whereIn('type', ['word', 'sheet', 'document'])
            ->whereUuid('uuid')
            ->name('file');
        Route::post('/{type}/{uuid}/callback', [\App\Http\Controllers\Api\DocumentIntelligence\OnlyOfficeController::class, 'callback'])
            ->whereIn('type', ['word', 'sheet', 'document'])
            ->whereUuid('uuid')
            ->name('callback');
    });

