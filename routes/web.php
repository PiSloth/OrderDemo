<?php

use App\Http\Controllers\CustomLogout;
use App\Http\Controllers\Calendar\GoogleCalendarAuthController;
use App\Http\Controllers\Calendar\GoogleCalendarEventsController;
use App\Http\Controllers\Calendar\GoogleSocialiteAuthController;
use App\Http\Controllers\Document\CompanyDocumentImageController;
use App\Http\Controllers\Document\EmailListExportController;
use App\Livewire\Operation\IT\Issue\Configure as ItIssueConfigure;
use App\Livewire\Operation\IT\Issue\Create as ItIssueCreate;
use App\Livewire\Operation\IT\Issue\Dashboard as ItIssueDashboard;
use App\Livewire\Operation\IT\Issue\Index as ItIssueIndex;
use App\Http\Controllers\Operation\IT\ItIssueController;
use App\Http\Controllers\Operation\IT\ItSatisfactionController;
use App\Livewire\Operation\Branch\BranchConfig;
use App\Livewire\Operation\Branch\BranchChecklist\Operation as BranchChecklistOperation;
use App\Livewire\Operation\Branch\BranchChecklist\Report as BranchChecklistReport;
use App\Http\Controllers\Operation\IT\IssueAssignmentController;
use App\Http\Controllers\Operation\IT\IssueMessageController;
use App\Http\Controllers\Operation\IT\IssueStatusController;
use App\Http\Controllers\Operation\IT\IssueRootCauseAnalysisController;
use App\Http\Controllers\Kpi\ImportExportController as KpiImportExportController;
use App\Http\Controllers\Kpi\KpiGroupController;
use App\Http\Controllers\Todo\TodoListController;
use App\Http\Controllers\Performance\BranchScoreController;
use App\Livewire\CommentHistory;
use App\Livewire\Calendar\Index as CalendarIndex;
use App\Livewire\Calendar\AutoSync as CalendarAutoSync;
use App\Livewire\ManufactureCost;
use App\Http\Controllers\Document\DocumentLibraryController;
use App\Livewire\Document\EmailList as DocumentEmailList;
use App\Livewire\Kpi\Approvals as KpiApprovals;
use App\Livewire\Kpi\AssociateTasks as KpiAssociateTasks;
use App\Livewire\Kpi\Audit as KpiAudit;
use App\Http\Controllers\Kpi\KpiAssignmentController;
use App\Http\Controllers\Kpi\KpiCertificateController;
use App\Http\Controllers\Kpi\KpiDashboardController;
use App\Http\Controllers\Kpi\KpiMyTasksController;
use App\Livewire\Kpi\ImportExport as KpiImportExport;
use App\Livewire\Kpi\Templates as KpiTemplates;
use App\Livewire\Order\Psi\Branch\StockUpdate;
use App\Http\Controllers\Order\AddOrderController;
use App\Livewire\Orders\BranchReport;
use Illuminate\Support\Facades\Route;
use App\Livewire\Orders\Dashboard;
use App\Livewire\Orders\Help;
use App\Livewire\Orders\Notification;
use App\Livewire\Orders\Orderlists;
use App\Livewire\Orders\PerOrder;
use App\Livewire\Orders\PoolChat;
use App\Livewire\Orders\Supplier;
use App\Livewire\SupplierDashboard;
use App\Http\Controllers\Jewelry\JewelryGroupController;
use App\Http\Controllers\Jewelry\JewelryPurchasingDashboardController;
use App\Http\Controllers\Jewelry\JewelryTemplateController;
use App\Http\Controllers\JewelrySales\JewelrySalesCustomerController;
use App\Http\Controllers\JewelrySales\JewelrySalesDashboardController;
use App\Http\Controllers\JewelrySales\JewelrySalesImportController;
use App\Http\Controllers\JewelrySales\JewelrySalesInvoiceController;
use App\Http\Controllers\JewelrySales\JewelrySalesProductController;
use App\Livewire\Kpi\Manual;
use App\Livewire\Order\Psi\CrateProduct;
use App\Livewire\Order\Psi\CreateProduct;
use App\Livewire\Order\Psi\DailySale;
use App\Livewire\Order\Psi\Focus;
use App\Livewire\Order\Psi\MainBoard;
use App\Livewire\Order\Psi\OrderDetail;
use App\Livewire\Order\Psi\OutOfStockAnalysis;
use App\Livewire\Order\Psi\PhotoShooting;
use App\Livewire\Order\Psi\ProductEdit;
use App\Livewire\Order\Psi\PsiOrderHsitory;
use App\Livewire\Order\Psi\PsiProductSupplier;
use App\Livewire\Order\Psi\Report as PsiReport;
use App\Livewire\Order\Psi\SaleLoss;
use App\Livewire\Order\Psi\StockReceivedByBranch;
use App\Livewire\Orders\OrderHistory as OrdersOrderHistory;
use App\Livewire\Todo\Config as TodoConfig;
use App\Livewire\Todo\TaskComments;
use App\Livewire\Whiteboard\Board as WhiteboardBoard;
use App\Livewire\Whiteboard\Config as WhiteboardConfig;
use App\Livewire\Whiteboard\Dashboard as WhiteboardDashboard;
use App\Livewire\Whiteboard\Show as WhiteboardShow;
use App\Models\Order;
use App\Models\OrderHistory;
use App\Models\PsiPrice;
use App\View\Components\AppLayout;
use App\View\Components\GuestLayout;
use Illuminate\Http\Request;


/*
|--------------------------------------------------------------------------
| Web Routes
|--------------------------------------------------------------------------
|
| Here is where you can register web routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "web" middleware group. Make something great!
|
*/

// Route::get('/', Report::class);

Route::get('dashboard', fn() => redirect()->route('kpi.sale-kpi'))
    ->middleware(['auth'])
    ->name('dashboard');

Route::view('profile', 'profile')
    ->middleware(['auth'])
    ->name('profile');

require __DIR__ . '/auth.php';

Route::get('/', fn() => inertia('Welcome', [
    'initialShowLogin' => false,
    'canResetPassword' => Route::has('password.request'),
    'status' => session('status'),
]))->name('welcome');

Route::middleware(['auth'])->group(function () {
    Route::get('/dologout', [CustomLogout::class, 'doLogout'])->name('doLogout');
    Route::get('/help', Help::class)->name('help');
    Route::get('/ai/content-creator/manage', fn () => \Inertia\Inertia::render('AI/ContentCreator/Manager'))
        ->middleware([\App\Http\Middleware\EnsureAIAccess::class, \App\Http\Middleware\EnsureContentCreatorManager::class])
        ->name('ai.content-creator.manage');
});

Route::middleware(['auth'])->prefix('document')->name('document.')->group(function () {
    Route::get('email-list', DocumentEmailList::class)->name('email-list');
    Route::get('email-list/export', EmailListExportController::class)->name('email-list.export');

    Route::get('library', [DocumentLibraryController::class, 'index'])->name('library.index');
    Route::post('library', [DocumentLibraryController::class, 'store'])
        ->name('library.store')
        ->middleware('can:document.create');
    Route::post('library/upload-image', [CompanyDocumentImageController::class, 'store'])->name('library.upload-image');
    Route::get('library/suggestions', [DocumentLibraryController::class, 'suggestions'])->name('library.suggestions');
    Route::get('library/search-api', [DocumentLibraryController::class, 'searchApi'])->name('library.search-api');
    Route::get('library/api/{document}', [DocumentLibraryController::class, 'showApi'])->name('library.show-api');
    Route::get('library/create', [DocumentLibraryController::class, 'create'])
        ->name('library.create')
        ->middleware('can:document.create');
    Route::get('library/{document}', [DocumentLibraryController::class, 'show'])->name('library.show');
    Route::get('library/{document}/edit', [DocumentLibraryController::class, 'edit'])
        ->name('library.edit')
        ->middleware('can:document.update');
    Route::put('library/{document}', [DocumentLibraryController::class, 'update'])
        ->name('library.update')
        ->middleware('can:document.update');
    Route::delete('library/{document}', [DocumentLibraryController::class, 'destroy'])
        ->name('library.destroy')
        ->middleware('can:document.delete');

    // Document Test Questions Management
    Route::get('library/{document}/questions', [\App\Http\Controllers\Document\DocumentQuestionController::class, 'index'])
        ->name('library.questions.index')
        ->middleware('can:test-question.view');
    Route::post('library/{document}/questions', [\App\Http\Controllers\Document\DocumentQuestionController::class, 'store'])
        ->name('library.questions.store')
        ->middleware('can:test-question.create');
    Route::put('library/{document}/questions/sync', [\App\Http\Controllers\Document\DocumentQuestionController::class, 'sync'])
        ->name('library.questions.sync');
    Route::put('questions/{question}', [\App\Http\Controllers\Document\DocumentQuestionController::class, 'update'])
        ->name('questions.update')
        ->middleware('can:test-question.update');
    Route::delete('questions/{question}', [\App\Http\Controllers\Document\DocumentQuestionController::class, 'destroy'])
        ->name('questions.destroy')
        ->middleware('can:test-question.delete');
});



Route::middleware(['auth'])->prefix('order')->group(function () {
    Route::get('/detail/', PerOrder::class)->name('per_order');
    Route::get('/orders', BranchReport::class)->name('order-branch-report');
    Route::get('/manufacture/costing', ManufactureCost::class)->name('manufacture-costing');
    Route::get('/comment/history', CommentHistory::class)->name('comment-history');
    Route::get('/export', OrdersOrderHistory::class)->name('order-export');

    Route::get('/add-order', [AddOrderController::class, 'index'])->name('add_order');
    Route::post('/add-order', [AddOrderController::class, 'store'])->name('add_order.store');
    Route::get('/add-order/similar', [AddOrderController::class, 'similar'])->name('add_order.similar');
    Route::get('/products/search', [AddOrderController::class, 'searchProducts'])->name('orders.products.search');
    Route::post('/products/{product}/details', [AddOrderController::class, 'addProductDetail'])->name('orders.products.add_detail');
    Route::get('/products', [\App\Http\Controllers\Order\OrderProductController::class, 'index'])
        ->middleware('can:product.view')
        ->name('orders.products.index');
    Route::get('/products/{product}/order-history', [\App\Http\Controllers\Order\OrderProductController::class, 'orderHistory'])
        ->middleware('can:product.view')
        ->name('orders.products.order_history');
    Route::post('/products', [\App\Http\Controllers\Order\OrderProductController::class, 'store'])
        ->middleware('can:product.create')
        ->name('orders.products.store');
    Route::put('/products/{product}', [\App\Http\Controllers\Order\OrderProductController::class, 'update'])
        ->middleware('can:product.edit')
        ->name('orders.products.update');
    Route::delete('/products/{product}', [\App\Http\Controllers\Order\OrderProductController::class, 'destroy'])
        ->middleware('can:product.delete')
        ->name('orders.products.destroy');

    // Upgraded Inertia Order List, Detail, Movements & Analysis
    Route::get('/list', [\App\Http\Controllers\Order\OrderListController::class, 'index'])->name('orders.list');
    Route::get('/orders/{order}', [\App\Http\Controllers\Order\OrderDetailController::class, 'show'])->name('orders.show');
    Route::post('/orders/{order}/close', [\App\Http\Controllers\Order\OrderDetailController::class, 'closeOrder'])->name('orders.close');
    Route::post('/orders/{order}/advance', [\App\Http\Controllers\Order\OrderDetailController::class, 'advanceStatus'])->name('orders.advance');
    Route::post('/orders/{order}/update-values', [\App\Http\Controllers\Order\OrderDetailController::class, 'updateValues'])->name('orders.update_values');
    Route::post('/orders/{order}/cancel', [\App\Http\Controllers\Order\OrderDetailController::class, 'cancelOrder'])->name('orders.cancel');
    Route::post('/orders/{order}/activate-scheduled', [\App\Http\Controllers\Order\OrderDetailController::class, 'activateScheduled'])->name('orders.activate_scheduled');
    Route::post('/orders/{order}/requested-suppliers', [\App\Http\Controllers\Order\OrderDetailController::class, 'attachRequestedSupplier'])->name('orders.requested_suppliers.store');
    Route::delete('/orders/{order}/requested-suppliers/{requestedOrder}', [\App\Http\Controllers\Order\OrderDetailController::class, 'removeRequestedSupplier'])->name('orders.requested_suppliers.destroy');
    Route::post('/orders/{order}/supplier-products', [\App\Http\Controllers\Order\OrderDetailController::class, 'createSupplierProduct'])->name('orders.supplier_products.store');
    Route::post('/orders/{order}/approved-suppliers', [\App\Http\Controllers\Order\OrderDetailController::class, 'approveSupplier'])->name('orders.approved_suppliers.store');
    Route::post('/orders/{order}/lines/{line}/supplier-mapping', [\App\Http\Controllers\Order\OrderDetailController::class, 'syncSupplierMapping'])->name('orders.lines.supplier_mapping.sync');
    Route::post('/orders/{order}/lines/{line}/assign-product', [\App\Http\Controllers\Order\OrderDetailController::class, 'assignLineProduct'])->name('orders.lines.assign_product');
    Route::post('/orders/{order}/lines/{line}/cancel', [\App\Http\Controllers\Order\OrderDetailController::class, 'cancelLine'])->name('orders.lines.cancel');

    Route::get('/analysis', [\App\Http\Controllers\Order\OrderAnalysisController::class, 'index'])->name('orders.analysis');
    Route::get('/confirms', [\App\Http\Controllers\Order\OrderConfirmController::class, 'index'])->name('orders.confirms.index');
    Route::post('/confirms/lines/{line}/confirm', [\App\Http\Controllers\Order\OrderConfirmController::class, 'confirmLine'])->name('orders.confirms.lines.confirm');
    Route::post('/confirms/lines/{line}/cancel', [\App\Http\Controllers\Order\OrderConfirmController::class, 'cancelLine'])->name('orders.confirms.lines.cancel');
    Route::get('/approvals', [\App\Http\Controllers\Order\OrderApprovalController::class, 'index'])->name('orders.approvals.index');
    Route::post('/approvals/apply', [\App\Http\Controllers\Order\OrderApprovalController::class, 'applyGroupApproval'])->name('orders.approvals.apply_group');
    Route::post('/approvals/bulk-assign-supplier', [\App\Http\Controllers\Order\OrderApprovalController::class, 'bulkAssignSupplier'])->name('orders.approvals.bulk_assign_supplier');
    Route::get('/purchases', [\App\Http\Controllers\Order\PurchaseOrderController::class, 'index'])->name('orders.purchases.index');
    Route::post('/purchases/orders/{order}/request', [\App\Http\Controllers\Order\PurchaseOrderController::class, 'requestOrder'])->name('orders.purchases.request_order');
    Route::post('/purchases/lines/{line}/request', [\App\Http\Controllers\Order\PurchaseOrderController::class, 'requestLine'])->name('orders.purchases.request_line');
    Route::get('/purchases/supplier/{supplier}', [\App\Http\Controllers\Order\PurchaseOrderController::class, 'showSupplier'])->name('orders.purchases.supplier');
    Route::post('/purchases/supplier/{supplier}/apply', [\App\Http\Controllers\Order\PurchaseOrderController::class, 'applyOrder'])->name('orders.purchases.apply');
    Route::get('/purchases/spo/{spo}', [\App\Http\Controllers\Order\OrderArrivalController::class, 'showSpoSlip'])->name('orders.purchases.spo.show');
    Route::get('/arrivals', [\App\Http\Controllers\Order\OrderArrivalController::class, 'index'])->name('orders.arrivals.index');
    Route::get('/arrivals/spo/{spo}/slip', [\App\Http\Controllers\Order\OrderArrivalController::class, 'showSpoSlip'])->name('orders.arrivals.spo.slip');
    Route::get('/arrivals/{arrival}/slip', [\App\Http\Controllers\Order\OrderArrivalController::class, 'showArrivalSlip'])->name('orders.arrivals.slip');
    Route::post('/arrivals', [\App\Http\Controllers\Order\OrderArrivalController::class, 'store'])->name('orders.arrivals.store');
    Route::get('/arrivals/lines/{arrivalLine}/eligible-orders', [\App\Http\Controllers\Order\OrderArrivalController::class, 'eligibleOrderLines'])->name('orders.arrivals.eligible_orders');
    Route::post('/arrivals/lines/{arrivalLine}/map', [\App\Http\Controllers\Order\OrderArrivalController::class, 'mapToOrderLine'])->name('orders.arrivals.map');
    Route::delete('/arrivals/mappings/{mapping}', [\App\Http\Controllers\Order\OrderArrivalController::class, 'unmap'])->name('orders.arrivals.unmap');
    Route::get('/analysis/data', [\App\Http\Controllers\Order\OrderAnalysisController::class, 'data'])->name('orders.analysis.data');
    Route::get('/movements', [\App\Http\Controllers\Order\ProductMovementController::class, 'index'])->name('orders.movements.index');
    Route::post('/movements/direct-arrival', [\App\Http\Controllers\Order\ProductMovementController::class, 'storeDirectArrival'])->name('orders.movements.direct_arrival');
    Route::get('/chats', PoolChat::class)->name('chat');
    Route::get('/order/list', Orderlists::class)->name('ord_list');
    Route::get('/messages', Notification::class)->name('notification');
    Route::get('/addsupplier', [\App\Http\Controllers\Order\SupplierConfigController::class, 'index'])->name('addsupplier');
    Route::post('/suppliers', [\App\Http\Controllers\Order\SupplierConfigController::class, 'storeSupplier'])->name('orders.suppliers.store');
    Route::put('/suppliers/{supplier}', [\App\Http\Controllers\Order\SupplierConfigController::class, 'updateSupplier'])->name('orders.suppliers.update');
    Route::post('/supplier-products', [\App\Http\Controllers\Order\SupplierConfigController::class, 'storeProduct'])->name('orders.supplier_config.products.store');
    Route::put('/supplier-products/{supplierProduct}', [\App\Http\Controllers\Order\SupplierConfigController::class, 'updateProduct'])->name('orders.supplier_config.products.update');
    // Route::get('/order/dashboard', OrderDashboard::class)->name('order-dashboard');
    // Route::get('/supplier/dashboard', SupplierDashboard::class)->name('supplier-dashboard');
});

Route::middleware(['auth'])->prefix('psi')->group(function () {
    Route::get('/create/product', [\App\Http\Controllers\Psi\ProductController::class, 'create'])->name('psi_product');
    Route::post('/create/product', [\App\Http\Controllers\Psi\ProductController::class, 'store'])->name('psi_product.store');
    Route::post('/create/product/shape', [\App\Http\Controllers\Psi\ProductController::class, 'storeShape'])->name('psi_product.shape.store');
    Route::get('/edit/product', [\App\Http\Controllers\Psi\ProductController::class, 'edit'])->name('edit_product');
    Route::post('/edit/product/{product}', [\App\Http\Controllers\Psi\ProductController::class, 'update'])->name('edit_product.update');

    Route::get('/mainboard', [\App\Http\Controllers\Psi\MainBoardController::class, 'index'])->name('mainboard');
    Route::get('/mainboard/monthly-report', [\App\Http\Controllers\Psi\MainBoardController::class, 'monthlyReport'])->name('psi.mainboard.monthly_report');
    Route::get('/mainboard/range-compare', [\App\Http\Controllers\Psi\MainBoardController::class, 'rangeCompare'])->name('psi.mainboard.range_compare');
    Route::get('/mainboard/focus-chart', [\App\Http\Controllers\Psi\MainBoardController::class, 'focusChart'])->name('psi.mainboard.focus_chart');
    Route::get('/mainboard/stockout-report', [\App\Http\Controllers\Psi\MainBoardController::class, 'stockoutReport'])->name('psi.mainboard.stockout_report');
    Route::get('/mainboard/stockout-export', [\App\Http\Controllers\Psi\MainBoardController::class, 'exportStockoutReport'])->name('psi.mainboard.stockout_export');
    Route::get('/mainboard/product-summary/{psiProduct}', [\App\Http\Controllers\Psi\MainBoardController::class, 'productSummary'])->name('psi.mainboard.product_summary');
    Route::patch('/mainboard/products/{psiProduct}/remark', [\App\Http\Controllers\Psi\MainBoardController::class, 'updateProductRemark'])->name('psi.mainboard.update_remark');
    Route::get('/mainboard/branch-product-orders', [\App\Http\Controllers\Psi\MainBoardController::class, 'branchProductOrders'])->name('psi.mainboard.branch_product_orders');
    Route::post('/mainboard/branch-products', [\App\Http\Controllers\Psi\MainBoardController::class, 'storeBranchProduct'])->name('psi.mainboard.store_branch_product');

    Route::get('/sale-loss', [\App\Http\Controllers\Psi\AnalyticsController::class, 'saleLoss'])->name('sale-loss');
    Route::get('/oos', [\App\Http\Controllers\Psi\AnalyticsController::class, 'oos'])->name('oos');
    Route::get('/psi/oos', [\App\Http\Controllers\Psi\AnalyticsController::class, 'oos'])->name('psi_oos');
    Route::get('/report', [\App\Http\Controllers\Psi\AnalyticsController::class, 'report'])->name('psi-report');

    Route::get('/product/focus', [\App\Http\Controllers\Psi\FocusController::class, 'index'])->name('focus');
    Route::post('/product/focus', [\App\Http\Controllers\Psi\FocusController::class, 'storeFocus'])->name('focus.store');

    Route::get('/product/price', [\App\Http\Controllers\Psi\ProductPriceController::class, 'index'])->name('price');
    Route::post('/product/price/lead-day', [\App\Http\Controllers\Psi\ProductPriceController::class, 'saveLeadDay'])->name('price.lead_day');
    Route::post('/product/price/supplier-price', [\App\Http\Controllers\Psi\ProductPriceController::class, 'saveSupplierPrice'])->name('price.supplier');
    Route::post('/product/price/reorder-point', [\App\Http\Controllers\Psi\ProductPriceController::class, 'saveReorderPoint'])->name('price.reorder');
    Route::post('/product/price/adjust-stock', [\App\Http\Controllers\Psi\ProductPriceController::class, 'adjustStock'])->name('price.adjust_stock');
    Route::post('/product/price/order', [\App\Http\Controllers\Psi\ProductPriceController::class, 'createOrder'])->name('price.order');

    Route::get('/product/detail/order', [\App\Http\Controllers\Psi\OrderDetailController::class, 'index'])->name('order_detail');
    Route::post('/product/detail/order/{order}/arrival', [\App\Http\Controllers\Psi\OrderDetailController::class, 'updateArrival'])->name('order_detail.arrival');
    Route::post('/product/detail/order/{order}/qc', [\App\Http\Controllers\Psi\OrderDetailController::class, 'updateQc'])->name('order_detail.qc');
    Route::post('/product/detail/order/{order}/error', [\App\Http\Controllers\Psi\OrderDetailController::class, 'updateError'])->name('order_detail.error');
    Route::post('/product/detail/order/{order}/transfer', [\App\Http\Controllers\Psi\OrderDetailController::class, 'updateTransfer'])->name('order_detail.transfer');

    Route::get('/product/shooting', [\App\Http\Controllers\Psi\PhotoShootingController::class, 'index'])->name('shooting');
    Route::patch('/product/shooting/{photoShooting}/status', [\App\Http\Controllers\Psi\PhotoShootingController::class, 'updateStatus'])->name('shooting.status');

    Route::get('/product/orders', [\App\Http\Controllers\Psi\OrderHistoryController::class, 'index'])->name('orders');
    Route::patch('/product/orders/{order}/status', [\App\Http\Controllers\Psi\OrderHistoryController::class, 'updateStatus'])->name('orders.status');

    Route::get('/product/daily-sale', [\App\Http\Controllers\Psi\DailySaleController::class, 'index'])->name('daily_sale');
    Route::post('/product/daily-sale', [\App\Http\Controllers\Psi\DailySaleController::class, 'store'])->name('daily_sale.store');
    Route::get('/product/daily-sale/{stockId}/history', [\App\Http\Controllers\Psi\DailySaleController::class, 'history'])->name('daily_sale.history');
});


Route::middleware(['auth'])->prefix('performance')->group(function () {
    Route::get('/branch-score', [BranchScoreController::class, 'index'])->name('sale_repurchase');
    Route::get('/branch-score/data', [BranchScoreController::class, 'data'])->name('performance.branch_score.data');
    Route::get('/branch-score/entries', [BranchScoreController::class, 'entries'])->name('performance.branch_score.entries');
    Route::post('/branch-score/records/generate', [BranchScoreController::class, 'generateRecords'])->name('performance.branch_score.generate');
    Route::patch('/branch-score/records/{id}', [BranchScoreController::class, 'updateRecord'])->name('performance.branch_score.records.update');
    Route::delete('/branch-score/records/{id}', [BranchScoreController::class, 'deleteRecord'])->name('performance.branch_score.records.delete');
    Route::post('/branch-score/report-types', [BranchScoreController::class, 'storeReportType'])->name('performance.branch_score.report_types.store');
    Route::get('/branch-score/export', [BranchScoreController::class, 'export'])->name('performance.branch_score.export');
});


Route::middleware(['auth'])->prefix('todo')->group(function () {
    Route::get('/options', [TodoListController::class, 'options'])->name('todo.options');
    Route::get('/', [TodoListController::class, 'index'])->name('todo.index');
    Route::get('/list', [TodoListController::class, 'index'])->name('todo_list');
    Route::get('/dashboard', [TodoListController::class, 'dashboard'])->name('todo.dashboard');
    Route::post('/tasks', [TodoListController::class, 'store'])->name('todo.tasks.store');
    Route::patch('/tasks/{id}/close', [TodoListController::class, 'closeTask'])->name('todo.tasks.close');
    Route::delete('/tasks/{id}', [TodoListController::class, 'archiveTask'])->name('todo.tasks.archive');
    Route::patch('/tasks/{id}/restore', [TodoListController::class, 'restoreTask'])->name('todo.tasks.restore');
    Route::post('/tasks/{id}/comments', [TodoListController::class, 'storeComment'])->name('todo.tasks.comments');
    Route::post('/task-comments/{commentId}/respond', [TodoListController::class, 'respondActionStep'])->name('todo.comments.respond');
    Route::post('/task-comments/{commentId}/delete', [TodoListController::class, 'destroyComment'])->name('todo.comments.delete_post');
    Route::delete('/task-comments/{commentId}', [TodoListController::class, 'destroyComment'])->name('todo.comments.destroy');

    // Todo Creation Rules (Department Ordering Policy & Generic Rule Engine)
    Route::get('/rules', [\App\Http\Controllers\Todo\TodoRuleController::class, 'index'])->name('todo.rules.index');
    Route::post('/rules', [\App\Http\Controllers\Todo\TodoRuleController::class, 'store'])->name('todo.rules.store');
    Route::put('/rules/{rule}', [\App\Http\Controllers\Todo\TodoRuleController::class, 'update'])->name('todo.rules.update');
    Route::delete('/rules/{rule}', [\App\Http\Controllers\Todo\TodoRuleController::class, 'destroy'])->name('todo.rules.destroy');
    Route::post('/rules/preview-scope', [\App\Http\Controllers\Todo\TodoRuleController::class, 'previewScope'])->name('todo.rules.preview_scope');

    // Inertia React Config & Category CRUD Routes
    Route::get('/config', [\App\Http\Controllers\Todo\TodoConfigController::class, 'index'])->name('todo_config');
    Route::post('/config/categories', [\App\Http\Controllers\Todo\TodoConfigController::class, 'storeCategory'])->name('todo.config.categories.store');
    Route::patch('/config/categories/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'updateCategory'])->name('todo.config.categories.update');
    Route::delete('/config/categories/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'destroyCategory'])->name('todo.config.categories.destroy');
    Route::post('/config/due-times', [\App\Http\Controllers\Todo\TodoConfigController::class, 'storeDueTime'])->name('todo.config.duetimes.store');
    Route::patch('/config/due-times/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'updateDueTime'])->name('todo.config.duetimes.update');
    Route::delete('/config/due-times/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'destroyDueTime'])->name('todo.config.duetimes.destroy');
    Route::post('/config/statuses', [\App\Http\Controllers\Todo\TodoConfigController::class, 'storeStatus'])->name('todo.config.statuses.store');
    Route::patch('/config/statuses/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'updateStatus'])->name('todo.config.statuses.update');
    Route::delete('/config/statuses/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'destroyStatus'])->name('todo.config.statuses.destroy');
    Route::post('/config/priorities', [\App\Http\Controllers\Todo\TodoConfigController::class, 'storePriority'])->name('todo.config.priorities.store');
    Route::patch('/config/priorities/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'updatePriority'])->name('todo.config.priorities.update');
    Route::delete('/config/priorities/{id}', [\App\Http\Controllers\Todo\TodoConfigController::class, 'destroyPriority'])->name('todo.config.priorities.destroy');

    Route::get('/comments/{taskId}', TaskComments::class)->name('task_comments');
    Route::get('/notifications', App\Livewire\Todo\Notifications::class)->name('notifications');
});

Route::middleware(['auth'])->group(function () {
    Route::get('/sale-kpi', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'index'])->name('kpi.sale-kpi');
    Route::get('/sale-kpi/data', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getData'])->name('kpi.sale-kpi.data');
    Route::get('/sale-kpi/comparison-data', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getComparisonData'])->name('kpi.sale-kpi.comparison-data');
    Route::get('/sale-kpi/heatmap-data', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getHeatmapData'])->name('kpi.sale-kpi.heatmap-data');
    Route::get('/sale-kpi/trajectory-data', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getTrajectoryData'])->name('kpi.sale-kpi.trajectory-data');
    Route::get('/sale-kpi/popular-products', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getPopularProducts'])->name('kpi.sale-kpi.popular-products');
    Route::get('/sale-kpi/target-actual-summary', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getTargetActualSummary'])->name('kpi.sale-kpi.target-actual-summary');
    Route::get('/sale-kpi/daily-report-types-summary', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getDailyReportTypesSummary'])->name('kpi.sale-kpi.daily-report-types-summary');
    Route::get('/sale-kpi/canonical-templates', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getCanonicalTemplates'])->name('kpi.sale-kpi.canonical-templates.index');
    Route::post('/sale-kpi/canonical-templates', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'saveCanonicalTemplate'])->name('kpi.sale-kpi.canonical-templates.store');
    Route::delete('/sale-kpi/canonical-templates/{id}', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'deleteCanonicalTemplate'])->name('kpi.sale-kpi.canonical-templates.destroy');
    Route::get('/sale-kpi/remaining-daily-target', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getRemainingDailyTarget'])->name('kpi.sale-kpi.remaining-daily-target');
    Route::get('/sale-kpi/daily-targets/calendar', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getDailyTargetsCalendar'])->name('kpi.sale-kpi.daily-targets.calendar');
    Route::get('/sale-kpi/daily-targets/day', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'getDailyTargetsForDate'])->name('kpi.sale-kpi.daily-targets.day');
    Route::post('/sale-kpi/daily-targets/day', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'saveDailyTargetsForDate'])->name('kpi.sale-kpi.daily-targets.save');
    Route::get('/sale-kpi/daily-targets/export', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'exportDailyTargetsExcel'])->name('kpi.sale-kpi.daily-targets.export');
    Route::post('/sale-kpi/daily-targets/import', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'importDailyTargetsExcel'])->name('kpi.sale-kpi.daily-targets.import');
    Route::post('/sale-kpi/promote-actions', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'storePromoteAction'])->name('kpi.sale-kpi.promote-actions.store');
    Route::get('/sale-kpi/search-todos', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'searchTodos'])->name('kpi.sale-kpi.search-todos');
    Route::get('/sale-kpi/search-kpi-tasks', [\App\Http\Controllers\Kpi\KpiSaleKpiController::class, 'searchKpiTasks'])->name('kpi.sale-kpi.search-kpi-tasks');
});

Route::middleware(['auth'])->prefix('kpi')->name('kpi.')->group(function () {
    Route::get('/', [KpiDashboardController::class, 'index'])->name('dashboard');
    Route::get('/dashboard', [KpiDashboardController::class, 'index'])->name('dashboard.home');
    Route::get('/tasks', [KpiMyTasksController::class, 'index'])->name('tasks');
    Route::post('/tasks/{instance}/submit', [KpiMyTasksController::class, 'submit'])->name('tasks.submit');
    Route::get('/audit', [App\Http\Controllers\Kpi\KpiAuditController::class, 'index'])->name('audit');
    Route::post('/audit/instance/{instance}/status', [App\Http\Controllers\Kpi\KpiAuditController::class, 'updateInstanceStatus'])->name('audit.instance.status');
    Route::post('/audit/step/{stepId}/approve', [App\Http\Controllers\Kpi\KpiAuditController::class, 'approveStep'])->name('audit.step.approve');
    Route::post('/audit/step/{stepId}/reject', [App\Http\Controllers\Kpi\KpiAuditController::class, 'rejectStep'])->name('audit.step.reject');
    Route::post('/audit/exclusion-request', [App\Http\Controllers\Kpi\KpiAuditController::class, 'storeExclusionRequest'])->name('audit.exclusion-request.store');
    Route::post('/audit/exclusion-request/{id}/approve', [App\Http\Controllers\Kpi\KpiAuditController::class, 'approveExclusionRequest'])->name('audit.exclusion-request.approve');
    Route::post('/audit/exclusion-request/{id}/reject', [App\Http\Controllers\Kpi\KpiAuditController::class, 'rejectExclusionRequest'])->name('audit.exclusion-request.reject');
    Route::post('/audit/exclusion-request/{id}/delete', [App\Http\Controllers\Kpi\KpiAuditController::class, 'destroyExclusionRequest'])->name('audit.exclusion-request.delete');
    Route::delete('/audit/exclusion-request/{id}', [App\Http\Controllers\Kpi\KpiAuditController::class, 'destroyExclusionRequest'])->name('audit.exclusion-request.destroy');
    Route::post('/audit/holiday', [App\Http\Controllers\Kpi\KpiAuditController::class, 'storeHoliday'])->name('audit.holiday.store');
    Route::post('/audit/holiday/{id}/delete', [App\Http\Controllers\Kpi\KpiAuditController::class, 'destroyHoliday'])->name('audit.holiday.delete');
    Route::delete('/audit/holiday/{id}', [App\Http\Controllers\Kpi\KpiAuditController::class, 'destroyHoliday'])->name('audit.holiday.destroy');
    Route::get('/certificate', [KpiCertificateController::class, 'index'])->name('certificate');
    Route::get('/approvals', KpiApprovals::class)->name('approvals');
    Route::get('/associate-tasks', KpiAssociateTasks::class)->name('associate-tasks');
    Route::get('/templates', [KpiGroupController::class, 'index'])->middleware('can:kpiManageTemplates')->name('templates');
    Route::post('/groups', [KpiGroupController::class, 'storeGroup'])->middleware('can:kpiManageTemplates')->name('groups.store');
    Route::put('/groups/{group}', [KpiGroupController::class, 'updateGroup'])->middleware('can:kpiManageTemplates')->name('groups.update');
    Route::delete('/groups/{group}', [KpiGroupController::class, 'destroyGroup'])->middleware('can:kpiManageTemplates')->name('groups.destroy');
    Route::post('/templates', [KpiGroupController::class, 'storeTemplate'])->middleware('can:kpiManageTemplates')->name('templates.store');
    Route::put('/templates/{template}', [KpiGroupController::class, 'updateTemplate'])->middleware('can:kpiManageTemplates')->name('templates.update');
    Route::delete('/templates/{template}', [KpiGroupController::class, 'destroyTemplate'])->middleware('can:kpiManageTemplates')->name('templates.destroy');
    Route::get('/assignments', [KpiAssignmentController::class, 'index'])->middleware('can:kpiManageAssignments')->name('assignments');
    Route::post('/assignments', [KpiAssignmentController::class, 'store'])->middleware('can:kpiManageAssignments')->name('assignments.store');
    Route::put('/assignments/{assignment}', [KpiAssignmentController::class, 'update'])->middleware('can:kpiManageAssignments')->name('assignments.update');
    Route::delete('/assignments/{assignment}', [KpiAssignmentController::class, 'destroy'])->middleware('can:kpiManageAssignments')->name('assignments.destroy');
    Route::post('/assignments/instances', [KpiAssignmentController::class, 'storeInstance'])->middleware('can:kpiManageAssignments')->name('assignments.instances.store');
    Route::post('/assignments/instances/{instance}', [KpiAssignmentController::class, 'updateInstance'])->middleware('can:isSuperAdmin')->name('assignments.instances.update');
    Route::delete('/assignments/instances/{instance}', [KpiAssignmentController::class, 'destroyInstance'])->middleware('can:isSuperAdmin')->name('assignments.instances.destroy');
    Route::get('/import-export', KpiImportExport::class)->middleware('can:kpiManageImports')->name('import-export');
    Route::get('/import-export/template', [KpiImportExportController::class, 'downloadTemplate'])
        ->middleware('can:kpiManageImports')
        ->name('import-export.template');
    Route::get('/import-export/export', [KpiImportExportController::class, 'exportEmployee'])
        ->middleware('can:kpiManageImports')
        ->name('import-export.employee');
    Route::post('/import-export/import', [KpiImportExportController::class, 'import'])
        ->middleware('can:kpiManageImports')
        ->name('import-export.import');
    Route::get('/import-export/errors/{file}', [KpiImportExportController::class, 'downloadErrorReport'])
        ->middleware('can:kpiManageImports')
        ->name('import-export.errors');
    Route::get('/leaderboard', fn () => redirect()->route('kpi.dashboard.home'))->name('leaderboard');
    Route::get('/manual', Manual::class)->middleware('can:kpiManageAssignments')->name('manual');
    Route::get('/certificate', [KpiCertificateController::class, 'index'])->name('certificate');
});

Route::middleware(['auth'])->prefix('whiteboard')->name('whiteboard.')->group(function () {
    Route::get('/dashboard', WhiteboardDashboard::class)->name('dashboard');
    Route::get('/board', WhiteboardBoard::class)->name('board');
    Route::get('/config', WhiteboardConfig::class)->name('config');
    Route::get('/{content}', WhiteboardShow::class)->name('show');
});

Route::middleware(['auth'])->prefix('office-asset')->group(function () {
    Route::get('/', [\App\Http\Controllers\OfficeAssetController::class, 'index'])->name('office-asset.index');
    Route::post('/assets', [\App\Http\Controllers\OfficeAssetController::class, 'storeAsset'])->name('office-asset.assets.store');
    Route::post('/assets/{asset}', [\App\Http\Controllers\OfficeAssetController::class, 'updateAsset'])->name('office-asset.assets.update');
    Route::post('/categories', [\App\Http\Controllers\OfficeAssetController::class, 'storeCategory'])->name('office-asset.categories.store');
    Route::put('/categories/{category}', [\App\Http\Controllers\OfficeAssetController::class, 'updateCategory'])->name('office-asset.categories.update');
    Route::delete('/categories/{category}', [\App\Http\Controllers\OfficeAssetController::class, 'destroyCategory'])->name('office-asset.categories.destroy');
    Route::post('/items', [\App\Http\Controllers\OfficeAssetController::class, 'storeItem'])->name('office-asset.items.store');
    Route::post('/items/{item}', [\App\Http\Controllers\OfficeAssetController::class, 'updateItem'])->name('office-asset.items.update');
    Route::delete('/items/{item}', [\App\Http\Controllers\OfficeAssetController::class, 'destroyItem'])->name('office-asset.items.destroy');
    Route::post('/batches', [\App\Http\Controllers\OfficeAssetController::class, 'storeBatch'])->name('office-asset.batches.store');
    Route::put('/batches/{batch}', [\App\Http\Controllers\OfficeAssetController::class, 'updateBatch'])->name('office-asset.batches.update');
    Route::delete('/batches/{batch}', [\App\Http\Controllers\OfficeAssetController::class, 'destroyBatch'])->name('office-asset.batches.destroy');
    Route::post('/transactions', [\App\Http\Controllers\OfficeAssetController::class, 'storeTransaction'])->name('office-asset.transactions.store');
    Route::get('/export/count', [\App\Http\Controllers\OfficeAssetController::class, 'exportCount'])->name('office-asset.export.count');
    Route::get('/export', [\App\Http\Controllers\OfficeAssetController::class, 'exportTransactions'])->name('office-asset.export');
});

Route::middleware(['auth'])->prefix('operations')->name('operation.')->group(function () {
    Route::get('/daily-notes', \App\Livewire\Operation\DailyNotesList::class)->name('daily-notes');
    Route::get('/titles', \App\Livewire\Operation\TitleManager::class)
        // ->middleware('can:manageOperationTitles')
        ->name('titles');
    Route::prefix('branch')->name('branch.')->group(function () {
        Route::get('/checklists', BranchChecklistOperation::class)->name('checklists');
        Route::get('/config', BranchConfig::class)->name('config');
        Route::get('/checklists/config', BranchConfig::class)->name('checklists.config');
        Route::get('/checklists/report', BranchChecklistReport::class)->name('checklists.report');
    });

    Route::prefix('it')->name('it.')->group(function () {
        Route::get('/issues', [ItIssueController::class, 'index'])->name('issues.index');
        Route::get('/issues/create', [ItIssueController::class, 'create'])->name('issues.create');
        Route::post('/issues', [ItIssueController::class, 'store'])->name('issues.store');
        Route::get('/issues/dashboard', [ItIssueController::class, 'dashboard'])->name('issues.dashboard');
        Route::get('/issues/reports', [ItIssueController::class, 'reports'])->name('issues.reports');
        Route::get('/issues/reports/export', [ItIssueController::class, 'exportReport'])->name('issues.reports.export');
        Route::get('/issues/configure', [ItIssueController::class, 'configure'])->name('issues.configure');

        // IT Issue Configuration CRUD & Swap Routes
        Route::post('/issues/configure/priorities', [ItIssueController::class, 'storePriorityConfig'])->name('issues.configure.priorities.store');
        Route::patch('/issues/configure/priorities/{id}', [ItIssueController::class, 'updatePriorityConfig'])->name('issues.configure.priorities.update');
        Route::delete('/issues/configure/priorities/{id}', [ItIssueController::class, 'destroyPriorityConfig'])->name('issues.configure.priorities.destroy');
        Route::post('/issues/configure/priorities/swap', [ItIssueController::class, 'swapPriorityConfig'])->name('issues.configure.priorities.swap');

        Route::post('/issues/configure/importance', [ItIssueController::class, 'storeImportanceConfig'])->name('issues.configure.importance.store');
        Route::patch('/issues/configure/importance/{id}', [ItIssueController::class, 'updateImportanceConfig'])->name('issues.configure.importance.update');
        Route::delete('/issues/configure/importance/{id}', [ItIssueController::class, 'destroyImportanceConfig'])->name('issues.configure.importance.destroy');
        Route::post('/issues/configure/importance/swap', [ItIssueController::class, 'swapImportanceConfig'])->name('issues.configure.importance.swap');

        Route::post('/issues/configure/statuses', [ItIssueController::class, 'storeStatusConfig'])->name('issues.configure.statuses.store');
        Route::patch('/issues/configure/statuses/{id}', [ItIssueController::class, 'updateStatusConfig'])->name('issues.configure.statuses.update');
        Route::delete('/issues/configure/statuses/{id}', [ItIssueController::class, 'destroyStatusConfig'])->name('issues.configure.statuses.destroy');
        Route::post('/issues/configure/statuses/swap', [ItIssueController::class, 'swapStatusConfig'])->name('issues.configure.statuses.swap');

        Route::post('/issues/configure/root-causes', [ItIssueController::class, 'storeRootCauseConfig'])->name('issues.configure.root-causes.store');
        Route::patch('/issues/configure/root-causes/{id}', [ItIssueController::class, 'updateRootCauseConfig'])->name('issues.configure.root-causes.update');
        Route::delete('/issues/configure/root-causes/{id}', [ItIssueController::class, 'destroyRootCauseConfig'])->name('issues.configure.root-causes.destroy');
        Route::post('/issues/configure/root-causes/swap', [ItIssueController::class, 'swapRootCauseConfig'])->name('issues.configure.root-causes.swap');
        Route::put('/issues/{issue}', [ItIssueController::class, 'update'])->name('issues.update');
        Route::delete('/issues/{issue}', [ItIssueController::class, 'destroy'])->name('issues.destroy');
        Route::post('/issues/{id}/restore', [ItIssueController::class, 'restore'])->name('issues.restore');
        Route::delete('/issues/{id}/force-delete', [ItIssueController::class, 'forceDelete'])->name('issues.force-delete');
        Route::post('/issues/reorder-sequence', [ItIssueController::class, 'reorderSequence'])->name('issues.reorder-sequence');
        Route::patch('/issues/{issue}/priority', [ItIssueController::class, 'updatePriority'])->name('issues.priority.update');
        Route::patch('/issues/{issue}/status', [ItIssueController::class, 'updateStatus'])->name('issues.status.update');
        Route::patch('/issues/{issue}/reported-date', [ItIssueController::class, 'updateReportedDate'])->name('issues.reported-date.update');
        Route::patch('/issues/{issue}/due-date', [ItIssueController::class, 'updateDueDate'])->name('issues.due-date.update');
        Route::post('/issues/{issue}/override-sla', [ItIssueController::class, 'overrideSla'])->name('issues.override-sla');
        Route::patch('/issues/{issue}/assignment', [IssueAssignmentController::class, 'update'])->name('issues.assignment.update');
        Route::post('/issues/{issue}/messages', [ItIssueController::class, 'addMessage'])->name('issues.messages.store');

        // IT Issue Root Cause Analysis & Management
        Route::get('/issues/root-causes', [IssueRootCauseAnalysisController::class, 'index'])->name('issues.root-causes.index');
        Route::get('/issues/root-causes/export', [IssueRootCauseAnalysisController::class, 'export'])->name('issues.root-causes.export');
        Route::post('/issues/{issue}/root-cause', [IssueRootCauseAnalysisController::class, 'updateIssueRootCause'])->name('issues.root-cause.update');
        Route::post('/issues/root-causes', [IssueRootCauseAnalysisController::class, 'storeRootCause'])->name('issues.root-causes.store');

        // IT Satisfaction Survey & Ratings Management
        Route::get('/satisfaction', [ItSatisfactionController::class, 'index'])->name('satisfaction.index');
        Route::post('/satisfaction/campaigns', [ItSatisfactionController::class, 'storeCampaign'])->name('satisfaction.campaigns.store');
        Route::patch('/satisfaction/campaigns/{id}', [ItSatisfactionController::class, 'updateCampaign'])->name('satisfaction.campaigns.update');
        Route::post('/satisfaction/campaigns/{id}/toggle', [ItSatisfactionController::class, 'toggleCampaignStatus'])->name('satisfaction.campaigns.toggle');
        Route::delete('/satisfaction/campaigns/{id}', [ItSatisfactionController::class, 'destroyCampaign'])->name('satisfaction.campaigns.destroy');
        Route::get('/satisfaction/export', [ItSatisfactionController::class, 'export'])->name('satisfaction.export');
        Route::get('/satisfaction/report-data', [ItSatisfactionController::class, 'getReportData'])->name('satisfaction.report-data');
    });
});

Route::middleware(['auth'])->group(function () {
    Route::post('/it-satisfaction/rate', [ItSatisfactionController::class, 'storeRating'])->name('it.satisfaction.rate');
    Route::get('/api/it-satisfaction/active-survey', [ItSatisfactionController::class, 'checkActiveSurvey'])->name('it.satisfaction.active');
});

Route::middleware(['auth'])->prefix('jewelry')->name('jewelry.')->group(function () {
    Route::get('/dashboard', [JewelryPurchasingDashboardController::class, 'index'])->name('dashboard');

    Route::get('/template', [JewelryTemplateController::class, 'download'])->name('template');
    Route::get('/template-external-mapping', [JewelryTemplateController::class, 'downloadExternalMappingTemplate'])->name('template_external_mapping');

    Route::post('/categories', [JewelryGroupController::class, 'storeCategory'])->name('categories.store');
    Route::put('/categories/{category}', [JewelryGroupController::class, 'updateCategory'])->name('categories.update');
    Route::delete('/categories/{category}', [JewelryGroupController::class, 'destroyCategory'])->name('categories.destroy');
    Route::get('/categories/mapping-lookup', [JewelryGroupController::class, 'lookupProductCategory'])->name('categories.mapping_lookup');
    Route::post('/categories/mapping', [JewelryGroupController::class, 'saveProductCategoryMapping'])->name('categories.mapping.save');

    Route::prefix('groups')->name('groups.')->group(function () {
        Route::get('/', [JewelryGroupController::class, 'index'])->name('index');
        Route::post('/import', [JewelryGroupController::class, 'importNewGroup'])->name('import');
        Route::post('/update-by-barcode', [JewelryGroupController::class, 'updateExistingByBarcode'])->name('update_by_barcode');
        Route::post('/update-external', [JewelryGroupController::class, 'updateExternalByMatch'])->name('update_external');
        Route::get('/export-options', [JewelryGroupController::class, 'exportOptions'])->name('export_options');
        Route::post('/export', [JewelryGroupController::class, 'exportFilteredItems'])->name('export');

        Route::get('/{group}', [JewelryGroupController::class, 'show'])->whereNumber('group')->name('show');
        Route::post('/{group}/po-reference', [JewelryGroupController::class, 'savePoReference'])->whereNumber('group')->name('po_reference');
        Route::post('/{group}/start', [JewelryGroupController::class, 'start'])->whereNumber('group')->name('start');
        Route::post('/{group}/finish', [JewelryGroupController::class, 'finish'])->whereNumber('group')->name('finish');
        Route::post('/{group}/batches/{batchId}/post', [JewelryGroupController::class, 'toggleBatchPost'])->whereNumber(['group', 'batchId'])->name('batches.post');
        Route::post('/{group}/items/{item}/toggle-register', [JewelryGroupController::class, 'toggleItemRegister'])->whereNumber(['group', 'item'])->name('items.toggle_register');
        Route::post('/{group}/items/{item}/register', [JewelryGroupController::class, 'registerItem'])->whereNumber(['group', 'item'])->name('items.register');
        Route::post('/{group}/comments', [JewelryGroupController::class, 'addComment'])->whereNumber('group')->name('comments.store');
    });

    Route::prefix('sales')->name('sales.')->group(function () {
        Route::get('/', [JewelrySalesDashboardController::class, 'index'])->name('dashboard');
        Route::get('/import', [JewelrySalesImportController::class, 'index'])->name('import.index');
        Route::post('/import', [JewelrySalesImportController::class, 'store'])->name('import.store');
        Route::post('/import/branch-mappings', [JewelrySalesImportController::class, 'saveBranchMappings'])->name('import.branch_mappings');
        Route::get('/customers', [JewelrySalesCustomerController::class, 'index'])->name('customers.index');
        Route::get('/customers/export', [JewelrySalesCustomerController::class, 'export'])->name('customers.export');
        Route::get('/customers/export-logs', [JewelrySalesCustomerController::class, 'exportLogs'])->name('customers.export_logs');
        Route::get('/customers/{customer}', [JewelrySalesCustomerController::class, 'show'])->name('customers.show');
        Route::get('/products', [JewelrySalesProductController::class, 'index'])->name('products.index');
        Route::get('/invoices', [JewelrySalesInvoiceController::class, 'index'])->name('invoices.index');
        Route::get('/invoices/{sale}', [JewelrySalesInvoiceController::class, 'show'])->name('invoices.show');
    });
});

Route::middleware(['auth'])->prefix('calendar')->name('calendar.')->group(function () {
    Route::get('/', CalendarIndex::class)->name('index');

    Route::get('/auto-sync', CalendarAutoSync::class)->name('auto-sync');

    Route::get('/google-socialite/connect', [GoogleSocialiteAuthController::class, 'connect'])->name('socialite.connect');
    Route::get('/google-socialite/callback', [GoogleSocialiteAuthController::class, 'callback'])->name('socialite.callback');
    Route::post('/google-socialite/disconnect', [GoogleSocialiteAuthController::class, 'disconnect'])->name('socialite.disconnect');

    Route::get('/google/connect', [GoogleCalendarAuthController::class, 'connect'])->name('google.connect');
    Route::get('/google/callback', [GoogleCalendarAuthController::class, 'callback'])->name('google.callback');
    Route::post('/google/disconnect', [GoogleCalendarAuthController::class, 'disconnect'])->name('google.disconnect');

    Route::get('/google/events', [GoogleCalendarEventsController::class, 'index'])->name('google.events');
});

// API Routes for notifications
Route::middleware(['auth'])->prefix('api')->group(function () {
    Route::post('/task-notifications/check', function (Request $request) {
        $lastCheck = $request->input('last_check');
        $userId = auth()->id();

        $newNotifications = \App\Models\TaskNotification::forUser($userId)
            ->where('created_at', '>', $lastCheck)
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function ($notification) {
                return [
                    'id' => $notification->id,
                    'title' => $notification->title,
                    'message' => $notification->message,
                    'type' => $notification->type,
                    'created_at' => $notification->created_at->toISOString(),
                ];
            });

        return response()->json([
            'notifications' => $newNotifications,
            'count' => $newNotifications->count()
        ]);
    });

    Route::post('/calendar-notifications/check', function (Request $request) {
        $lastCheck = $request->input('last_check');
        $userId = auth()->id();

        $newNotifications = \App\Models\CalendarNotification::forUser($userId)
            ->when($lastCheck, fn($query) => $query->where('created_at', '>', $lastCheck))
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function ($notification) {
                return [
                    'id' => $notification->id,
                    'title' => $notification->title,
                    'message' => $notification->message,
                    'type' => $notification->type,
                    'created_at' => $notification->created_at->toISOString(),
                    'data' => $notification->data,
                ];
            });

        return response()->json([
            'notifications' => $newNotifications,
            'count' => $newNotifications->count(),
            'checked_at' => now()->toISOString(),
        ]);
    });
});

Route::middleware(['auth'])->prefix('taxonomies')->name('taxonomies.')->group(function () {
    Route::get('/', [\App\Http\Controllers\TaxonomyController::class, 'index'])->name('index');
    Route::post('/', [\App\Http\Controllers\TaxonomyController::class, 'store'])->name('store');
    Route::post('/rename-group', [\App\Http\Controllers\TaxonomyController::class, 'renameGroup'])->name('rename-group');
    Route::delete('/groups/{groupKey}', [\App\Http\Controllers\TaxonomyController::class, 'destroyGroup'])->name('destroy-group');
    Route::put('/{taxonomy}', [\App\Http\Controllers\TaxonomyController::class, 'update'])->name('update');
    Route::delete('/{taxonomy}', [\App\Http\Controllers\TaxonomyController::class, 'destroy'])->name('destroy');
});

Route::middleware(['auth'])->prefix('reports')->name('reports.')->group(function () {
    Route::get('/create', [\App\Http\Controllers\ReportController::class, 'create'])->name('create');
    Route::get('/analytic-board', [\App\Http\Controllers\ReportController::class, 'analyticBoard'])->name('analytic-board');
    Route::get('/history-blocks', [\App\Http\Controllers\ReportController::class, 'history'])->name('history-blocks');
    Route::get('/imageboard-threads', [\App\Http\Controllers\ReportController::class, 'imageboardThreads'])->name('imageboard-threads');
    Route::post('/upload-image', [\App\Http\Controllers\ReportController::class, 'uploadImage'])->name('upload-image');
    Route::get('/{report}/edit', [\App\Http\Controllers\ReportController::class, 'edit'])->name('edit');
    Route::post('/save', [\App\Http\Controllers\ReportController::class, 'store'])->name('store');
    Route::post('/{report}/replies', [\App\Http\Controllers\ReportController::class, 'reply'])->name('replies');
    Route::post('/{report}/metadata', [\App\Http\Controllers\ReportController::class, 'updateMetadata'])->name('metadata');
    Route::put('/{report}', [\App\Http\Controllers\ReportController::class, 'update'])->name('update');
});

// Public shareable Training Session Invitation (no login required, excludes participants & test follow-up)
Route::get('/training/invitations/{token}', [\App\Http\Controllers\Training\TrainingSessionController::class, 'showInvitation'])
    ->where('token', '[A-Za-z0-9]+')
    ->name('training.invitations.show');

Route::middleware(['auth'])->prefix('training')->name('training.')->group(function () {
    // Compliance & Analytics Dashboard
    Route::get('/dashboard', [\App\Http\Controllers\Training\TrainingComplianceController::class, 'index'])->name('dashboard');

    // Skill Matrix Page (Department, Branch, and Employee Matrix)
    Route::get('/skill-matrix', [\App\Http\Controllers\Training\TrainingSkillMatrixController::class, 'index'])->name('skill-matrix.index');

    // Office Positions
    Route::get('/office-positions', [\App\Http\Controllers\Training\OfficePositionController::class, 'index'])->name('office-positions.index');
    Route::post('/office-positions', [\App\Http\Controllers\Training\OfficePositionController::class, 'store'])->name('office-positions.store');
    Route::put('/office-positions/{officePosition}', [\App\Http\Controllers\Training\OfficePositionController::class, 'update'])->name('office-positions.update');
    Route::delete('/office-positions/{officePosition}', [\App\Http\Controllers\Training\OfficePositionController::class, 'destroy'])->name('office-positions.destroy');
    Route::post('/office-positions/{officePosition}/assign-users', [\App\Http\Controllers\Training\OfficePositionController::class, 'assignUsers'])->name('office-positions.assign-users');

    // Training Catalog & Scopes
    Route::get('/trainings', [\App\Http\Controllers\Training\TrainingController::class, 'index'])
        ->middleware('can:training.catalog.view')
        ->name('trainings.index');

    Route::get('/trainings/create', [\App\Http\Controllers\Training\TrainingController::class, 'create'])
        ->middleware('can:training.catalog.create')
        ->name('trainings.create');

    Route::get('/trainings/{training}/edit', [\App\Http\Controllers\Training\TrainingController::class, 'edit'])
        ->name('trainings.edit');

    Route::post('/trainings', [\App\Http\Controllers\Training\TrainingController::class, 'store'])
        ->middleware('can:training.catalog.create')
        ->name('trainings.store');

    Route::put('/trainings/{training}', [\App\Http\Controllers\Training\TrainingController::class, 'update'])
        ->name('trainings.update');

    Route::delete('/trainings/{training}', [\App\Http\Controllers\Training\TrainingController::class, 'destroy'])
        ->middleware('can:training.catalog.delete')
        ->name('trainings.destroy');

    Route::post('/trainings/{training}/assign', [\App\Http\Controllers\Training\TrainingController::class, 'triggerAssign'])
        ->middleware('can:training.catalog.update')
        ->name('trainings.assign');

    // Sessions & Attendance
    Route::get('/sessions', [\App\Http\Controllers\Training\TrainingSessionController::class, 'index'])
        ->middleware('can:training-session.read')
        ->name('sessions.index');
    Route::get('/sessions/create', [\App\Http\Controllers\Training\TrainingSessionController::class, 'create'])
        ->middleware('can:training-session.create')
        ->name('sessions.create');
    Route::post('/places', [\App\Http\Controllers\Training\TrainingSessionController::class, 'storePlace'])
        ->name('places.store');
    Route::get('/sessions/{session}', [\App\Http\Controllers\Training\TrainingSessionController::class, 'show'])
        ->middleware('can:training-session.read')
        ->name('sessions.show');
    Route::post('/sessions', [\App\Http\Controllers\Training\TrainingSessionController::class, 'store'])
        ->middleware('can:training-session.create')
        ->name('sessions.store');
    Route::put('/sessions/{session}', [\App\Http\Controllers\Training\TrainingSessionController::class, 'update'])
        ->middleware('can:training-session.update')
        ->name('sessions.update');
    Route::delete('/sessions/{session}', [\App\Http\Controllers\Training\TrainingSessionController::class, 'destroy'])
        ->middleware('can:training-session.delete')
        ->name('sessions.destroy');
    Route::put('/sessions/{session}/status', [\App\Http\Controllers\Training\TrainingSessionController::class, 'updateStatus'])
        ->middleware('can:training-session.update')
        ->name('sessions.update-status');
    Route::put('/sessions/{session}/slots/status', [\App\Http\Controllers\Training\TrainingSessionController::class, 'updateSlotStatus'])
        ->middleware('can:training-session.update')
        ->name('sessions.update-slot-status');
    Route::post('/sessions/{session}/approve', [\App\Http\Controllers\Training\TrainingSessionController::class, 'approveSession'])
        ->middleware('can:training-session.update')
        ->name('sessions.approve');
    Route::post('/sessions/{session}/participants', [\App\Http\Controllers\Training\TrainingSessionController::class, 'addParticipant'])
        ->middleware('can:training-session.update')
        ->name('sessions.add-participant');
    Route::delete('/sessions/{session}/participants/{participant}', [\App\Http\Controllers\Training\TrainingSessionController::class, 'removeParticipant'])
        ->middleware('can:training-session.update')
        ->name('sessions.remove-participant');
    Route::put('/sessions/{session}/attendance', [\App\Http\Controllers\Training\TrainingSessionController::class, 'updateAttendance'])
        ->middleware('can:training-session.update')
        ->name('sessions.update-attendance');
    Route::post('/sessions/{session}/regenerate-invite-token', [\App\Http\Controllers\Training\TrainingSessionController::class, 'regenerateInviteToken'])
        ->middleware('can:training-session.update')
        ->name('sessions.regenerate-invite-token');

    // Tests & Question Builder
    Route::get('/trainings/{training}/test-builder', [\App\Http\Controllers\Training\TestController::class, 'builder'])->name('tests.builder');
    Route::put('/tests/{test}/save-builder', [\App\Http\Controllers\Training\TestController::class, 'saveBuilder'])->name('tests.save-builder');

    // Manual Grading Queue & Sheet (authorized strictly per training catalog graders, not Spatie permissions)
    Route::get('/grading', [\App\Http\Controllers\Training\TestController::class, 'gradingQueue'])->name('grading.index');
    Route::get('/attempts/{attempt}/grade', [\App\Http\Controllers\Training\TestController::class, 'showGradeAttempt'])->name('attempts.grade');
    Route::post('/attempts/{attempt}/grade', [\App\Http\Controllers\Training\TestController::class, 'saveGradeAttempt'])->name('attempts.grade.save');

    // Employee Portal
    Route::get('/my-trainings', [\App\Http\Controllers\Training\TrainingEmployeeController::class, 'myTrainings'])->name('employee.my-trainings');
    Route::get('/assignments/{assignment}/tests/{test}/take', [\App\Http\Controllers\Training\TrainingEmployeeController::class, 'takeTest'])->name('employee.take-test');
    Route::post('/assignments/{assignment}/tests/{test}/submit', [\App\Http\Controllers\Training\TrainingEmployeeController::class, 'submitTest'])->name('employee.submit-test');
    Route::post('/assignments/{assignment}/tests/{test}/upload-evidence', [\App\Http\Controllers\Training\TrainingEmployeeController::class, 'uploadEvidence'])->name('employee.upload-evidence');
    Route::delete('/assignments/{assignment}/tests/{test}/upload-evidence', [\App\Http\Controllers\Training\TrainingEmployeeController::class, 'deleteEvidence'])->name('employee.delete-evidence');

    // Printable Training Scorecard & Certificate Template
    Route::get('/scorecard', [\App\Http\Controllers\Training\TrainingScorecardController::class, 'show'])->name('scorecard');
    Route::get('/assignments/{assignment}/scorecard', [\App\Http\Controllers\Training\TrainingScorecardController::class, 'show'])->name('employee.scorecard');
    Route::get('/assignments/{assignment}/attempt-history', [\App\Http\Controllers\Training\TrainingComplianceController::class, 'attemptHistory'])->name('assignments.attempt-history');
    Route::delete('/assignments/{assignment}', [\App\Http\Controllers\Training\TrainingComplianceController::class, 'deleteAssignment'])->name('assignments.destroy');
    Route::post('/assignments/cleanup-orphaned', [\App\Http\Controllers\Training\TrainingComplianceController::class, 'cleanupOrphaned'])->name('assignments.cleanup-orphaned');

    // Employee Skill Matrix Global Endpoints
    Route::get('/skill-matrix/users', [\App\Http\Controllers\Training\TrainingComplianceController::class, 'skillMatrixUsers'])->name('skill-matrix.users');
    Route::get('/skill-matrix/employees/{user}', [\App\Http\Controllers\Training\TrainingComplianceController::class, 'employeeSkillMatrix'])->name('skill-matrix.employee');
});

// Digital Asset Security Management Routes
Route::middleware(['auth'])->prefix('digital-assets')->name('digital-assets.')->group(function () {
    // Accounts
    Route::get('/accounts', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'index'])->name('accounts.index');
    Route::post('/accounts', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'store'])->name('accounts.store');
    Route::get('/accounts/{account}', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'show'])->name('accounts.show');
    Route::put('/accounts/{account}', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'update'])->name('accounts.update');
    Route::delete('/accounts/{account}', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'destroy'])->name('accounts.destroy');
    Route::post('/accounts/{account}/properties', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'updateProperty'])->name('accounts.properties.update');
    Route::post('/property-histories/{history}/approve', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'approveProperty'])->name('accounts.properties.approve');
    Route::post('/property-histories/{history}/reject', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'rejectProperty'])->name('accounts.properties.reject');
    Route::post('/accounts/{account}/emails', [\App\Http\Controllers\DigitalAsset\SoftwareAccountController::class, 'linkEmail'])->name('accounts.emails.store');

    // Platforms
    Route::get('/platforms', [\App\Http\Controllers\DigitalAsset\SoftwarePlatformController::class, 'index'])->name('platforms.index');
    Route::post('/platforms', [\App\Http\Controllers\DigitalAsset\SoftwarePlatformController::class, 'store'])->name('platforms.store');
    Route::put('/platforms/{platform}', [\App\Http\Controllers\DigitalAsset\SoftwarePlatformController::class, 'update'])->name('platforms.update');

    // Property Definitions
    Route::get('/property-definitions', [\App\Http\Controllers\DigitalAsset\SoftwarePropertyDefinitionController::class, 'index'])->name('properties.index');
    Route::post('/property-definitions', [\App\Http\Controllers\DigitalAsset\SoftwarePropertyDefinitionController::class, 'store'])->name('properties.store');
    Route::put('/property-definitions/{definition}', [\App\Http\Controllers\DigitalAsset\SoftwarePropertyDefinitionController::class, 'update'])->name('properties.update');

    // PIC Assignments
    Route::post('/accounts/{account}/pics', [\App\Http\Controllers\DigitalAsset\SoftwareAccountPicController::class, 'assign'])->name('pics.assign');
    Route::post('/pics/{pic}/revoke', [\App\Http\Controllers\DigitalAsset\SoftwareAccountPicController::class, 'revoke'])->name('pics.revoke');
    Route::post('/pics/{pic}/reactivate', [\App\Http\Controllers\DigitalAsset\SoftwareAccountPicController::class, 'reactivate'])->name('pics.reactivate');

    // Evidence
    Route::post('/accounts/{account}/evidence', [\App\Http\Controllers\DigitalAsset\SoftwareAccountEvidenceController::class, 'upload'])->name('evidence.upload');
    Route::post('/evidence/{evidence}/verify', [\App\Http\Controllers\DigitalAsset\SoftwareAccountEvidenceController::class, 'verify'])->name('evidence.verify');
    Route::get('/evidence/{evidence}/download', [\App\Http\Controllers\DigitalAsset\SoftwareAccountEvidenceController::class, 'download'])->name('evidence.download');
    Route::get('/evidence/{evidence}/preview', [\App\Http\Controllers\DigitalAsset\SoftwareAccountEvidenceController::class, 'preview'])->name('evidence.preview');

    // Reviews
    Route::get('/reviews', [\App\Http\Controllers\DigitalAsset\SoftwareAccountReviewController::class, 'index'])->name('reviews.index');
    Route::post('/accounts/{account}/reviews', [\App\Http\Controllers\DigitalAsset\SoftwareAccountReviewController::class, 'schedule'])->name('reviews.schedule');
    Route::post('/reviews/{review}/start', [\App\Http\Controllers\DigitalAsset\SoftwareAccountReviewController::class, 'start'])->name('reviews.start');
    Route::post('/reviews/{review}/complete', [\App\Http\Controllers\DigitalAsset\SoftwareAccountReviewController::class, 'complete'])->name('reviews.complete');
    Route::post('/reviews/{review}/todos', [\App\Http\Controllers\DigitalAsset\SoftwareAccountReviewController::class, 'createTodo'])->name('reviews.todos.create');

    // Devices
    Route::get('/devices', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'index'])->name('devices.index');
    Route::post('/devices', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'store'])->name('devices.store');
    Route::put('/devices/{device}', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'update'])->name('devices.update');
    Route::delete('/devices/{device}', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'destroy'])->name('devices.destroy');
    Route::post('/accounts/{account}/devices', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'link'])->name('devices.link');
    Route::post('/account-devices/{link}/verify', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'verifyLink'])->name('devices.verify');
    Route::delete('/account-devices/{link}', [\App\Http\Controllers\DigitalAsset\SoftwareDeviceController::class, 'unlink'])->name('devices.unlink');


    // Audit Logs
    Route::get('/audit-logs', [\App\Http\Controllers\DigitalAsset\SoftwareAccountAuditLogController::class, 'index'])->name('audit.index');
});

/*
|--------------------------------------------------------------------------
| STT AI Assistant Workspace (Inertia)
|--------------------------------------------------------------------------
*/
Route::middleware(['auth', \App\Http\Middleware\EnsureAIAccess::class])
    ->get('/ai', [\App\Http\Controllers\AI\AIChatController::class, 'index'])
    ->name('ai.index');

Route::middleware(['auth', \App\Http\Middleware\EnsureAIAdmin::class])
    ->get('/ai/usage-dashboard', [\App\Http\Controllers\AI\AIUsageDashboardController::class, 'index'])
    ->name('ai.usage-dashboard');

Route::middleware(['auth', \App\Http\Middleware\EnsureAIAdmin::class])
    ->get('/ai/learning-center', [\App\Http\Controllers\AI\AILearningCenterController::class, 'index'])
    ->name('ai.learning-center');

Route::middleware(['auth', \App\Http\Middleware\EnsureAIAccess::class])
    ->prefix('ai/meetings')
    ->name('ai.meetings.')
    ->group(function () {
        Route::get('/', [\App\Http\Controllers\AI\MeetingRecorderPageController::class, 'index'])
            ->name('index');
        Route::get('/record', [\App\Http\Controllers\AI\MeetingRecorderPageController::class, 'record'])
            ->name('record');
        Route::get('/{uuid}', [\App\Http\Controllers\AI\MeetingRecorderPageController::class, 'show'])
            ->whereUuid('uuid')
            ->name('show');
    });

Route::prefix('drive/share')
    ->name('di.share.')
    ->group(function () {
        Route::get('/{token}', [\App\Http\Controllers\DocumentIntelligence\DriveShareLinkController::class, 'show'])
            ->where('token', '[A-Za-z0-9]+')
            ->name('show');
        Route::post('/{token}/unlock', [\App\Http\Controllers\DocumentIntelligence\DriveShareLinkController::class, 'unlock'])
            ->where('token', '[A-Za-z0-9]+')
            ->name('unlock');
        Route::get('/{token}/preview', [\App\Http\Controllers\DocumentIntelligence\DriveShareLinkController::class, 'preview'])
            ->where('token', '[A-Za-z0-9]+')
            ->name('preview');
        Route::get('/{token}/download', [\App\Http\Controllers\DocumentIntelligence\DriveShareLinkController::class, 'download'])
            ->where('token', '[A-Za-z0-9]+')
            ->name('download');
    });

Route::middleware(['auth'])
    ->prefix('document-intelligence')
    ->name('di.')
    ->group(function () {
        Route::get('/', [\App\Http\Controllers\DocumentIntelligence\DocumentIntelligencePageController::class, 'index'])
            ->name('index');
        Route::get('/sheets/{uuid}', [\App\Http\Controllers\DocumentIntelligence\KnowledgeSheetPageController::class, 'show'])
            ->whereUuid('uuid')
            ->name('sheets.show');
        Route::get('/docs/{uuid}', [\App\Http\Controllers\DocumentIntelligence\WordDocumentPageController::class, 'show'])
            ->whereUuid('uuid')
            ->name('docs.show');
        Route::get('/{uuid}', [\App\Http\Controllers\DocumentIntelligence\DocumentIntelligencePageController::class, 'show'])
            ->whereUuid('uuid')
            ->name('show');
    });

/*
|--------------------------------------------------------------------------
| Excellent Dashboard (Management Reports)
|--------------------------------------------------------------------------
*/
Route::middleware(['auth'])
    ->prefix('excellent/dashboard')
    ->name('excellent.dashboard.')
    ->group(function () {
        Route::get('/', fn () => redirect()->route('excellent.dashboard.information-technology'))
            ->name('index');
        Route::get('/information-technology', [\App\Http\Controllers\Excellent\InformationTechnologyDashboardController::class, 'index'])
            ->name('information-technology');
        Route::post('/information-technology/ai-report', [\App\Http\Controllers\Excellent\InformationTechnologyDashboardController::class, 'generateAiReport'])
            ->name('information-technology.ai-report');
        Route::post('/information-technology/erp-ai-report', [\App\Http\Controllers\Excellent\InformationTechnologyDashboardController::class, 'generateErpAiReport'])
            ->name('information-technology.erp-ai-report');

        Route::get('/feedback', [\App\Http\Controllers\Excellent\ReportFeedbackController::class, 'index'])
            ->name('feedback.index');
        Route::post('/feedback', [\App\Http\Controllers\Excellent\ReportFeedbackController::class, 'store'])
            ->name('feedback.store');
        Route::patch('/feedback/{id}/status', [\App\Http\Controllers\Excellent\ReportFeedbackController::class, 'updateStatus'])
            ->name('feedback.status');
    });

/*
|--------------------------------------------------------------------------
| Dynamic Notification Center (Phase 1)
|--------------------------------------------------------------------------
*/
Route::middleware(['auth'])
    ->prefix('notifications')
    ->name('notifications.')
    ->group(function () {
        Route::get('/', [\App\Http\Controllers\NotificationController::class, 'index'])->name('index');
        Route::get('/feed', [\App\Http\Controllers\NotificationController::class, 'feed'])->name('feed');
        Route::get('/counts', [\App\Http\Controllers\NotificationController::class, 'counts'])->name('counts');
        Route::get('/summary', [\App\Http\Controllers\NotificationController::class, 'summary'])->name('summary');

        // Browser Web Push subscription endpoints (opt-in only; disable not permitted)
        Route::get('/push/status', [\App\Http\Controllers\WebPushSubscriptionController::class, 'status'])->name('push.status');
        Route::post('/push/subscribe', [\App\Http\Controllers\WebPushSubscriptionController::class, 'store'])->name('push.subscribe');
        Route::post('/push/test', [\App\Http\Controllers\WebPushSubscriptionController::class, 'test'])->name('push.test');
    });

// Route::get('/order/dashboard', Dashboard::class)->name('ord_dashboard')->middleware('auth');
// Route::get('/guest',AppLayout::class);

