<?php

namespace App\Livewire;

use App\Models\AssetCategory;
use App\Models\AssetBatch;
use App\Models\Branch;
use App\Models\Department;
use App\Models\OfficeAsset;
use App\Models\OfficeAssetItem;
use App\Models\OfficeAssetTransaction;
use Livewire\Component;
use Livewire\WithFileUploads;
use Livewire\WithPagination;
use WireUi\Traits\WireUiActions;
use Illuminate\Validation\Rule;
use Carbon\Carbon;
use Illuminate\Support\Facades\Response;
use Spatie\SimpleExcel\SimpleExcelWriter;

class OfficeAssetManager extends Component
{
    use WithFileUploads, WithPagination, WireUiActions;

    public $search = '';
    public $filterBranch = '';
    public $filterDepartment = '';
    public $filterCategory = '';
    public $groupBy = 'none';
    public $collapsedCategories = [];
    public $collapsedBranches = [];
    public $collapsedItems = [];
    public $collapseDefaultsInitialized = false;

    public $filterLevel = 'all';

    // Asset Form
    public $showAssetModal = false;
    public $assetId;
    public $asset_batch_id;
    public $office_asset_item_id;
    public $asset_category_id;
    public $branch_id;
    public $department_id;
    public $name;
    public $photo;
    public $cost;
    public $balance = 0;
    public $minimum_balance;

    // Item Form
    public $showItemCrudModal = false;
    public $showItemModal = false;
    public $itemId;
    public $item_asset_category_id;
    public $item_name;
    public $item_photo;

    // Category Form
    public $showCategoryCrudModal = false;
    public $showCategoryModal = false;
    public $categoryId = null;
    public $category_name = '';
    public $category_description = '';

    // Batch Form
    public $showBatchCrudModal = false;
    public $showBatchModal = false;
    public $batchId;
    public $batch_name;
    public $batch_department_id;
    public $batch_minimum_cost;
    public $batch_maximum_cost;

    // Transaction Form
    public $showTransactionModal = false;
    public $transactionAssetId;
    public $transactionType = 'in';
    public $transactionQuantity;
    public $transactionDate;
    public $transactionRemark;
    public $transactionImage;

    // Export Form
    public $showExportModal = false;
    public $exportStartDate = '';
    public $exportEndDate = '';
    public $exportBranchId = '';
    public $exportCategoryId = '';
    public $exportType = 'all';
    public $exportFormat = 'xlsx';

    public function mount()
    {
        $this->transactionDate = date('Y-m-d');
        $groupBy = request()->query('groupBy');
        if (in_array($groupBy, ['none', 'category'], true)) {
            $this->groupBy = $groupBy;
        }
    }

    public function rules()
    {
        return [
            'asset_batch_id' => 'nullable|exists:asset_batches,id',
            'office_asset_item_id' => 'required|exists:office_asset_items,id',
            // kept for backward compatibility, but UI should rely on item
            'asset_category_id' => 'nullable|exists:asset_categories,id',
            'branch_id' => 'required|exists:branches,id',
            'department_id' => 'required|exists:departments,id',
            // name comes from item; keep nullable here
            'name' => 'nullable|string|max:255',
            'photo' => 'nullable|image|max:2048',
            'cost' => 'nullable|numeric|min:0',
            'balance' => 'required|integer|min:0',
            'minimum_balance' => 'nullable|integer|min:0',
        ];
    }

    protected function locationUniqueRule()
    {
        return Rule::unique('office_assets', 'office_asset_item_id')
            ->where(
                fn($q) => $q
                    ->where('office_asset_item_id', $this->office_asset_item_id)
                    ->where('branch_id', $this->branch_id)
                    ->where('department_id', $this->department_id)
            )
            ->ignore($this->assetId);
    }

    public function itemRules()
    {
        return [
            'item_asset_category_id' => 'required|exists:asset_categories,id',
            'item_name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('office_asset_items', 'name')
                    ->where(fn($q) => $q->where('asset_category_id', $this->item_asset_category_id))
                    ->ignore($this->itemId),
            ],
            'item_photo' => 'nullable|image|max:2048',
        ];
    }

    public function batchRules()
    {
        return [
            'batch_name' => 'required|string|max:255',
            'batch_department_id' => 'required|exists:departments,id',
            'batch_minimum_cost' => 'required|numeric|min:0',
            'batch_maximum_cost' => 'required|numeric|min:0|gte:batch_minimum_cost',
        ];
    }

    public function categoryRules()
    {
        return [
            'category_name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('asset_categories', 'name')->ignore($this->categoryId),
            ],
            'category_description' => 'nullable|string',
        ];
    }

    public function createCategory()
    {
        $this->resetCategoryForm();
        $this->showCategoryModal = true;
    }

    public function openCategoryCrud()
    {
        $this->showCategoryCrudModal = true;
    }

    public function editCategory($id)
    {
        $this->resetCategoryForm();
        $category = AssetCategory::findOrFail($id);
        $this->categoryId = $category->id;
        $this->category_name = $category->name;
        $this->category_description = $category->description;
        $this->showCategoryModal = true;
    }

    public function saveCategory()
    {
        $this->validate($this->categoryRules());

        if ($this->categoryId) {
            $category = AssetCategory::findOrFail($this->categoryId);
            $category->update([
                'name' => $this->category_name,
                'description' => $this->category_description,
            ]);
            $this->notification()->success('Category updated successfully.');
        } else {
            $category = AssetCategory::create([
                'name' => $this->category_name,
                'description' => $this->category_description,
            ]);
            $this->notification()->success('Category created successfully.');
        }

        // If user is in Item modal, preselect the newly saved category
        if ($category?->id) {
            $this->item_asset_category_id = $category->id;
        }

        $this->showCategoryModal = false;
        $this->resetCategoryForm();
    }

    public function resetCategoryForm()
    {
        $this->reset(['categoryId', 'category_name', 'category_description']);
        $this->resetValidation();
    }

    public function deleteCategory($id)
    {
        $category = AssetCategory::findOrFail($id);

        $itemCount = OfficeAssetItem::where('asset_category_id', $category->id)->count();
        $assetCount = OfficeAsset::where('asset_category_id', $category->id)->count();
        if ($itemCount > 0 || $assetCount > 0) {
            $this->notification()->error('Cannot delete category because it is in use.');
            return;
        }

        $category->delete();
        $this->notification()->success('Category deleted successfully.');
    }

    public function createAsset()
    {
        $this->resetAssetForm();
        $this->showAssetModal = true;
    }

    public function editAsset($id)
    {
        $this->resetAssetForm();
        $asset = OfficeAsset::with('item')->findOrFail($id);
        $this->assetId = $asset->id;
        $this->asset_batch_id = $asset->asset_batch_id;
        $this->office_asset_item_id = $asset->office_asset_item_id;
        $this->asset_category_id = $asset->asset_category_id;
        $this->branch_id = $asset->branch_id;
        $this->department_id = $asset->department_id;
        $this->name = $asset->item->name ?? $asset->name;
        $this->cost = $asset->cost;
        $this->balance = $asset->balance;
        $this->minimum_balance = $asset->minimum_balance;
        $this->showAssetModal = true;
    }

    public function saveAsset()
    {
        $this->validate();
        $this->validate([
            'office_asset_item_id' => [$this->locationUniqueRule()],
        ]);

        $previousBatchId = null;
        if ($this->assetId) {
            $previousBatchId = OfficeAsset::whereKey($this->assetId)->value('asset_batch_id');
        }

        $photoPath = null;
        if ($this->photo) {
            $photoPath = $this->photo->store('office_assets', 'public');
        }

        $item = OfficeAssetItem::with('category')->findOrFail($this->office_asset_item_id);

        if ($this->assetId) {
            $asset = OfficeAsset::findOrFail($this->assetId);
            $data = [
                'asset_batch_id' => $this->asset_batch_id,
                'office_asset_item_id' => $this->office_asset_item_id,
                'branch_id' => $this->branch_id,
                'department_id' => $this->department_id,
                // denormalized copy for backward compatibility
                'name' => $item->name,
                'asset_category_id' => $item->asset_category_id,
                'cost' => $this->cost,
                'balance' => $this->balance,
                'minimum_balance' => $this->minimum_balance,
            ];
            if ($photoPath) {
                $data['photo'] = $photoPath;
            }
            $asset->update($data);

            $this->recalculateBatchTotalCost($asset->asset_batch_id);
            if ($previousBatchId && $previousBatchId !== $asset->asset_batch_id) {
                $this->recalculateBatchTotalCost($previousBatchId);
            }

            $this->notification()->success('Asset updated successfully.');
        } else {
            $asset = OfficeAsset::create([
                'asset_batch_id' => $this->asset_batch_id,
                'office_asset_item_id' => $this->office_asset_item_id,
                'branch_id' => $this->branch_id,
                'department_id' => $this->department_id,
                'name' => $item->name,
                'asset_category_id' => $item->asset_category_id,
                'photo' => $photoPath,
                'cost' => $this->cost,
                'balance' => $this->balance,
                'minimum_balance' => $this->minimum_balance,
            ]);

            $this->recalculateBatchTotalCost($asset->asset_batch_id);

            $this->notification()->success('Asset created successfully.');
        }

        $this->showAssetModal = false;
        $this->resetAssetForm();
    }

    public function resetAssetForm()
    {
        $this->reset(['assetId', 'asset_batch_id', 'office_asset_item_id', 'asset_category_id', 'branch_id', 'department_id', 'name', 'photo', 'cost', 'balance', 'minimum_balance']);
        $this->resetValidation();
    }

    public function createItem()
    {
        $this->resetItemForm();
        $this->showItemModal = true;
    }

    public function openItemCrud()
    {
        $this->showItemCrudModal = true;
    }

    public function editItem($id)
    {
        $this->resetItemForm();
        $item = OfficeAssetItem::findOrFail($id);
        $this->itemId = $item->id;
        $this->item_asset_category_id = $item->asset_category_id;
        $this->item_name = $item->name;
        $this->showItemModal = true;
    }

    public function saveItem()
    {
        $this->validate($this->itemRules());

        $photoPath = null;
        if ($this->item_photo) {
            $photoPath = $this->item_photo->store('office_asset_items', 'public');
        }

        if ($this->itemId) {
            $item = OfficeAssetItem::findOrFail($this->itemId);
            $data = [
                'asset_category_id' => $this->item_asset_category_id,
                'name' => $this->item_name,
            ];
            if ($photoPath) {
                $data['photo'] = $photoPath;
            }
            $item->update($data);
            $this->notification()->success('Item updated successfully.');
            $this->office_asset_item_id = $item->id;
        } else {
            $item = OfficeAssetItem::create([
                'asset_category_id' => $this->item_asset_category_id,
                'name' => $this->item_name,
                'photo' => $photoPath,
            ]);
            $this->notification()->success('Item created successfully.');
            $this->office_asset_item_id = $item->id;
        }

        $this->showItemModal = false;
        $this->resetItemForm();
    }

    public function resetItemForm()
    {
        $this->reset(['itemId', 'item_asset_category_id', 'item_name', 'item_photo']);
        $this->resetValidation();
    }

    public function deleteItem($id)
    {
        $item = OfficeAssetItem::findOrFail($id);

        $assetCount = OfficeAsset::where('office_asset_item_id', $item->id)->count();
        if ($assetCount > 0) {
            $this->notification()->error('Cannot delete item because it is in use.');
            return;
        }

        $item->delete();
        $this->notification()->success('Item deleted successfully.');
    }

    public function createBatch()
    {
        $this->resetBatchForm();
        $this->showBatchModal = true;
    }

    public function openBatchCrud()
    {
        $this->showBatchCrudModal = true;
    }

    public function toggleCategoryCollapse($key)
    {
        if (in_array($key, $this->collapsedCategories, true)) {
            $this->collapsedCategories = array_values(array_diff($this->collapsedCategories, [$key]));
            return;
        }

        $this->collapsedCategories[] = $key;
    }

    public function toggleBranchCollapse($key)
    {
        if (in_array($key, $this->collapsedBranches, true)) {
            $this->collapsedBranches = array_values(array_diff($this->collapsedBranches, [$key]));
            return;
        }

        $this->collapsedBranches[] = $key;
    }

    public function toggleItemCollapse($key)
    {
        if (in_array($key, $this->collapsedItems, true)) {
            $this->collapsedItems = array_values(array_diff($this->collapsedItems, [$key]));
            return;
        }

        $this->collapsedItems[] = $key;
    }

    public function editBatch($id)
    {
        $this->resetBatchForm();
        $batch = AssetBatch::findOrFail($id);
        $this->batchId = $batch->id;
        $this->batch_name = $batch->name;
        $this->batch_department_id = $batch->department_id;
        $this->batch_minimum_cost = $batch->minimum_cost;
        $this->batch_maximum_cost = $batch->maximum_cost;
        $this->showBatchModal = true;
    }

    public function saveBatch()
    {
        $this->validate($this->batchRules());

        if ($this->batchId) {
            $batch = AssetBatch::findOrFail($this->batchId);
            $batch->update([
                'name' => $this->batch_name,
                'department_id' => $this->batch_department_id,
                'minimum_cost' => $this->batch_minimum_cost,
                'maximum_cost' => $this->batch_maximum_cost,
            ]);
            $this->notification()->success('Batch updated successfully.');
        } else {
            AssetBatch::create([
                'name' => $this->batch_name,
                'department_id' => $this->batch_department_id,
                'minimum_cost' => $this->batch_minimum_cost,
                'maximum_cost' => $this->batch_maximum_cost,
                'total_cost' => 0,
            ]);
            $this->notification()->success('Batch created successfully.');
        }

        $this->showBatchModal = false;
        $this->resetBatchForm();
    }

    public function resetBatchForm()
    {
        $this->reset(['batchId', 'batch_name', 'batch_department_id', 'batch_minimum_cost', 'batch_maximum_cost']);
        $this->resetValidation();
    }

    public function deleteBatch($id)
    {
        $batch = AssetBatch::findOrFail($id);

        $assetCount = OfficeAsset::where('asset_batch_id', $batch->id)->count();
        if ($assetCount > 0) {
            $this->notification()->error('Cannot delete batch because it is in use.');
            return;
        }

        $batch->delete();
        $this->notification()->success('Batch deleted successfully.');
    }

    public function createTransaction($assetId, $type)
    {
        $this->resetTransactionForm();
        $this->transactionAssetId = $assetId;
        $this->transactionType = $type;
        $this->showTransactionModal = true;
    }

    public function saveTransaction()
    {
        $this->validate([
            'transactionAssetId' => 'required|exists:office_assets,id',
            'transactionType' => 'required|in:in,out',
            'transactionQuantity' => 'required|integer|min:1',
            'transactionDate' => 'required|date',
            'transactionRemark' => 'nullable|string',
            'transactionImage' => 'nullable|image|max:2048',
        ]);

        $asset = OfficeAsset::findOrFail($this->transactionAssetId);

        if ($this->transactionType === 'out' && $asset->balance < $this->transactionQuantity) {
            $this->notification()->error('Insufficient balance.');
            return;
        }

        $imagePath = null;
        if ($this->transactionImage) {
            $imagePath = $this->transactionImage->store('office_asset_transactions', 'public');
        }

        OfficeAssetTransaction::create([
            'office_asset_id' => $this->transactionAssetId,
            'type' => $this->transactionType,
            'quantity' => $this->transactionQuantity,
            'date' => $this->transactionDate,
            'remark' => $this->transactionRemark,
            'image' => $imagePath,
            'user_id' => auth()->id(),
        ]);

        if ($this->transactionType === 'in') {
            $asset->increment('balance', $this->transactionQuantity);
        } else {
            $asset->decrement('balance', $this->transactionQuantity);
        }

        $this->recalculateBatchTotalCost($asset->asset_batch_id);

        $this->notification()->success('Transaction recorded successfully.');
        $this->showTransactionModal = false;
        $this->resetTransactionForm();
    }

    public function resetTransactionForm()
    {
        $this->reset(['transactionAssetId', 'transactionType', 'transactionQuantity', 'transactionRemark', 'transactionImage']);
        $this->transactionDate = date('Y-m-d');
        $this->resetValidation();
    }

    protected function recalculateBatchTotalCost($batchId): void
    {
        if (!$batchId) {
            return;
        }

        $total = OfficeAsset::query()
            ->where('asset_batch_id', $batchId)
            ->selectRaw('COALESCE(SUM(COALESCE(cost, 0) * balance), 0) as total_cost')
            ->value('total_cost');

        AssetBatch::whereKey($batchId)->update([
            'total_cost' => $total ?? 0,
        ]);
    }

    public function openExportModal()
    {
        $this->resetExportForm();
        $this->exportStartDate = Carbon::now()->startOfMonth()->format('Y-m-d');
        $this->exportEndDate = Carbon::now()->format('Y-m-d');
        $this->exportBranchId = $this->filterBranch ?: '';
        $this->exportCategoryId = $this->filterCategory ?: '';
        $this->showExportModal = true;
    }

    public function resetExportForm()
    {
        $this->reset(['exportStartDate', 'exportEndDate', 'exportBranchId', 'exportCategoryId', 'exportType', 'exportFormat']);
        $this->exportType = 'all';
        $this->exportFormat = 'xlsx';
        $this->resetValidation();
    }

    public function setDateRangePreset(string $preset): void
    {
        switch ($preset) {
            case 'this_month':
                $this->exportStartDate = Carbon::now()->startOfMonth()->format('Y-m-d');
                $this->exportEndDate = Carbon::now()->format('Y-m-d');
                break;
            case 'last_month':
                $this->exportStartDate = Carbon::now()->subMonth()->startOfMonth()->format('Y-m-d');
                $this->exportEndDate = Carbon::now()->subMonth()->endOfMonth()->format('Y-m-d');
                break;
            case 'last_30_days':
                $this->exportStartDate = Carbon::now()->subDays(30)->format('Y-m-d');
                $this->exportEndDate = Carbon::now()->format('Y-m-d');
                break;
            case 'this_year':
                $this->exportStartDate = Carbon::now()->startOfYear()->format('Y-m-d');
                $this->exportEndDate = Carbon::now()->format('Y-m-d');
                break;
            case 'all':
                $this->exportStartDate = '';
                $this->exportEndDate = '';
                break;
        }
    }

    public function getExportCountProperty(): int
    {
        try {
            if ($this->exportStartDate && $this->exportEndDate && $this->exportStartDate > $this->exportEndDate) {
                return 0;
            }
            return $this->getExportQuery()->count();
        } catch (\Throwable $e) {
            return 0;
        }
    }

    protected function getExportQuery()
    {
        return OfficeAssetTransaction::query()
            ->with([
                'asset.item.category',
                'asset.category',
                'asset.branch',
                'asset.department',
                'user',
            ])
            ->when($this->exportStartDate, fn($q) => $q->whereDate('date', '>=', $this->exportStartDate))
            ->when($this->exportEndDate, fn($q) => $q->whereDate('date', '<=', $this->exportEndDate))
            ->when($this->exportBranchId, function ($q) {
                $q->whereHas('asset', fn($aq) => $aq->where('branch_id', $this->exportBranchId));
            })
            ->when($this->exportCategoryId, function ($q) {
                $q->whereHas('asset', function ($aq) {
                    $aq->where(function ($sub) {
                        $sub->whereHas('item', fn($iq) => $iq->where('asset_category_id', $this->exportCategoryId))
                            ->orWhere('asset_category_id', $this->exportCategoryId);
                    });
                });
            })
            ->when($this->exportType && $this->exportType !== 'all', fn($q) => $q->where('type', $this->exportType));
    }

    public function exportTransactions()
    {
        $this->validate([
            'exportStartDate' => 'nullable|date',
            'exportEndDate' => 'nullable|date' . ($this->exportStartDate ? '|after_or_equal:exportStartDate' : ''),
            'exportBranchId' => 'nullable|exists:branches,id',
            'exportCategoryId' => 'nullable|exists:asset_categories,id',
            'exportType' => 'required|in:all,in,out',
            'exportFormat' => 'required|in:xlsx,csv',
        ], [
            'exportEndDate.after_or_equal' => 'The To Date must be after or equal to From Date.',
        ]);

        $query = $this->getExportQuery()
            ->orderBy('date', 'desc')
            ->orderBy('id', 'desc');

        if ($query->count() === 0) {
            $this->notification()->warning('No Transactions Found', 'There are no transactions matching the selected date range and filter criteria.');
            return null;
        }

        $extension = $this->exportFormat === 'csv' ? 'csv' : 'xlsx';
        $tempFilePath = tempnam(sys_get_temp_dir(), 'office_asset_tx_') . '.' . $extension;

        $headers = [
            'Date',
            'Branch',
            'Product Name',
            'Category',
            'Department',
            'Type',
            'Quantity',
            'Unit Cost',
            'Total Cost',
            'Remark',
            'Recorded By',
        ];

        $writer = SimpleExcelWriter::create($tempFilePath)->addHeader($headers);

        foreach ($query->lazy(250) as $transaction) {
            $asset = $transaction->asset;
            $productName = $asset?->item?->name ?? $asset?->name ?? 'Unnamed';
            $categoryName = $asset?->item?->category?->name ?? ($asset?->category?->name ?? '-');
            $branchName = $asset?->branch?->name ?? '-';
            $departmentName = $asset?->department?->name ?? '-';
            $cost = $asset?->cost;
            $totalCost = ($cost !== null && $cost !== '') ? ((float) $cost * (int) $transaction->quantity) : null;

            $dateFormatted = $transaction->date
                ? Carbon::parse($transaction->date)->format('Y-m-d')
                : ($transaction->created_at ? $transaction->created_at->format('Y-m-d') : '-');

            $writer->addRow([
                'Date' => $dateFormatted,
                'Branch' => $branchName,
                'Product Name' => $productName,
                'Category' => $categoryName,
                'Department' => $departmentName,
                'Type' => strtoupper($transaction->type ?? ''),
                'Quantity' => (int) $transaction->quantity,
                'Unit Cost' => $cost !== null ? number_format((float) $cost, 2, '.', '') : '-',
                'Total Cost' => $totalCost !== null ? number_format((float) $totalCost, 2, '.', '') : '-',
                'Remark' => $transaction->remark ?? '-',
                'Recorded By' => $transaction->user?->name ?? '-',
            ]);
        }

        $writer->close();

        $dateSuffix = '';
        if ($this->exportStartDate && $this->exportEndDate) {
            $dateSuffix = '_' . $this->exportStartDate . '_to_' . $this->exportEndDate;
        } elseif ($this->exportStartDate) {
            $dateSuffix = '_from_' . $this->exportStartDate;
        } elseif ($this->exportEndDate) {
            $dateSuffix = '_until_' . $this->exportEndDate;
        }

        $downloadFilename = 'office-asset-transactions' . $dateSuffix . '.' . $extension;

        $this->showExportModal = false;

        return Response::download($tempFilePath, $downloadFilename, [
            'Content-Type' => $extension === 'csv'
                ? 'text/csv'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend(true);
    }

    public function render()
    {
        $assetQuery = OfficeAsset::with(['item.category', 'category', 'branch', 'department', 'batch.department'])
            ->when($this->search, function ($query) {
                $query->where(function ($q) {
                    $q->whereHas('item', function ($iq) {
                        $iq->where('name', 'like', '%' . $this->search . '%');
                    })->orWhere('name', 'like', '%' . $this->search . '%');
                });
            })
            ->when($this->filterBranch, function ($query) {
                $query->where('branch_id', $this->filterBranch);
            })
            ->when($this->filterDepartment, function ($query) {
                $query->where('department_id', $this->filterDepartment);
            })
            ->when($this->filterCategory, function ($query) {
                $query->where(function ($q) {
                    $q->whereHas('item', function ($iq) {
                        $iq->where('asset_category_id', $this->filterCategory);
                    })->orWhere('asset_category_id', $this->filterCategory);
                });
            })
            ->when($this->filterLevel !== 'all', function ($query) {
                if ($this->filterLevel === 'low') {
                    $query->whereHas('batch', function ($bq) {
                        $bq->whereColumn('total_cost', '<', 'minimum_cost');
                    });
                }
                if ($this->filterLevel === 'high') {
                    $query->whereHas('batch', function ($bq) {
                        $bq->whereColumn('total_cost', '>', 'maximum_cost');
                    });
                }
                if ($this->filterLevel === 'healthy') {
                    $query->whereHas('batch', function ($bq) {
                        $bq->whereColumn('total_cost', '>=', 'minimum_cost')
                            ->whereColumn('total_cost', '<=', 'maximum_cost');
                    });
                }
            });

        $assets = null;
        $groupedAssets = [];

        if ($this->groupBy === 'category') {
            $rawAssets = $assetQuery->get();

            $groupedAssets = $rawAssets
                ->groupBy(fn($asset) => $asset->item->category->name ?? ($asset->category->name ?? 'Uncategorized'))
                ->map(function ($categoryAssets, $categoryName) {
                    $categoryTotalCost = $categoryAssets->sum(fn($asset) => ((float) ($asset->cost ?? 0)) * ((int) ($asset->balance ?? 0)));
                    $categoryTotalBalance = $categoryAssets->sum(fn($asset) => (int) ($asset->balance ?? 0));

                    $branches = $categoryAssets
                        ->groupBy(fn($asset) => $asset->branch->name ?? 'Unassigned Branch')
                        ->map(function ($branchAssets, $branchName) use ($categoryName) {
                            $branchTotalCost = $branchAssets->sum(fn($asset) => ((float) ($asset->cost ?? 0)) * ((int) ($asset->balance ?? 0)));
                            $branchTotalBalance = $branchAssets->sum(fn($asset) => (int) ($asset->balance ?? 0));

                            $items = $branchAssets
                                ->groupBy(fn($asset) => $asset->item->name ?? $asset->name ?? 'Unnamed Item')
                                ->map(function ($itemAssets, $itemName) use ($categoryName, $branchName) {
                                    $itemTotalCost = $itemAssets->sum(fn($asset) => ((float) ($asset->cost ?? 0)) * ((int) ($asset->balance ?? 0)));
                                    $itemTotalBalance = $itemAssets->sum(fn($asset) => (int) ($asset->balance ?? 0));

                                    return [
                                        'key' => md5($categoryName . '|' . $branchName . '|' . $itemName),
                                        'name' => $itemName,
                                        'total_cost' => $itemTotalCost,
                                        'total_balance' => $itemTotalBalance,
                                        'assets' => $itemAssets->sortBy(fn($asset) => ($asset->department->name ?? '') . '|' . ($asset->batch->name ?? ''))->values(),
                                    ];
                                })
                                ->sortKeys(SORT_NATURAL | SORT_FLAG_CASE)
                                ->values();

                            return [
                                'key' => md5($categoryName . '|' . $branchName),
                                'name' => $branchName,
                                'total_cost' => $branchTotalCost,
                                'total_balance' => $branchTotalBalance,
                                'items' => $items,
                            ];
                        })
                        ->sortKeys(SORT_NATURAL | SORT_FLAG_CASE)
                        ->values();

                    return [
                        'key' => md5($categoryName),
                        'name' => $categoryName,
                        'total_cost' => $categoryTotalCost,
                        'total_balance' => $categoryTotalBalance,
                        'branches' => $branches,
                    ];
                })
                ->sortKeys(SORT_NATURAL | SORT_FLAG_CASE)
                ->values();

            if (!$this->collapseDefaultsInitialized) {
                $this->collapsedCategories = collect($groupedAssets)->pluck('key')->all();
                $this->collapsedBranches = collect($groupedAssets)
                    ->flatMap(fn($category) => collect($category['branches'])->pluck('key'))
                    ->values()
                    ->all();
                $this->collapsedItems = collect($groupedAssets)
                    ->flatMap(
                        fn($category) => collect($category['branches'])
                            ->flatMap(fn($branch) => collect($branch['items'])->pluck('key'))
                    )
                    ->values()
                    ->all();
                $this->collapseDefaultsInitialized = true;
            }
        } else {
            $assets = $assetQuery->paginate(10);
        }

        return view('livewire.office-asset-manager', [
            'assets' => $assets,
            'groupedAssets' => $groupedAssets,
            'categories' => AssetCategory::all(),
            'items' => OfficeAssetItem::with('category')->orderBy('name')->get(),
            'batches' => AssetBatch::with('department')->orderBy('name')->get(),
            'branches' => Branch::all(),
            'departments' => Department::all(),
        ]);
    }
}
