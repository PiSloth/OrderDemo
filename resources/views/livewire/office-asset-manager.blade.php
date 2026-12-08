<div>
    <div class="mb-6 flex justify-between items-center">
        <h2 class="text-2xl font-semibold text-gray-800 dark:text-gray-200">Office Assets</h2>
        <div class="flex gap-2">
            <x-button flat label="Category" wire:click="openCategoryCrud" />
            <x-button flat label="Item" wire:click="openItemCrud" />
            <x-button flat label="Batch" wire:click="openBatchCrud" />
            <x-button positive label="Export Transactions" wire:click="openExportModal" icon="arrow-down-tray" />
            <x-button primary label="Create Asset" wire:click="createAsset" icon="plus" />
        </div>
    </div>

    <div class="bg-white dark:bg-gray-800 rounded-lg shadow p-6 mb-6">
        <div class="grid grid-cols-1 md:grid-cols-6 gap-4">
            <x-input wire:model.live="search" placeholder="Search assets..." icon="magnifying-glass" />
            <x-native-select wire:model.live="filterCategory">
                <option value="">All Categories</option>
                @foreach ($categories as $category)
                    <option value="{{ $category->id }}">{{ $category->name }}</option>
                @endforeach
            </x-native-select>
            <x-native-select wire:model.live="filterLevel">
                <option value="all">All Levels</option>
                <option value="low">Lower Minimum Cost Level</option>
                <option value="high">Over Maximum Cost Level</option>
                <option value="healthy">Healthy Cost Level</option>
            </x-native-select>
            <x-native-select wire:model.live="filterBranch">
                <option value="">All Branches</option>
                @foreach ($branches as $branch)
                    <option value="{{ $branch->id }}">{{ $branch->name }}</option>
                @endforeach
            </x-native-select>
            <x-native-select wire:model.live="filterDepartment">
                <option value="">All Departments</option>
                @foreach ($departments as $department)
                    <option value="{{ $department->id }}">{{ $department->name }}</option>
                @endforeach
            </x-native-select>
            <x-native-select wire:model.live="groupBy">
                <option value="none">No Group</option>
                <option value="category">Group By Category</option>
            </x-native-select>
        </div>
    </div>

    @if ($groupBy === 'category')
        @include('livewire.office-asset.partials.grouped-category-tree')
    @else
        <div class="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
            <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                <thead class="bg-gray-50 dark:bg-gray-700">
                    <tr>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Photo</th>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Name</th>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Category</th>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Batch</th>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Branch / Dept</th>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Balance</th>
                        <th
                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                            Actions</th>
                    </tr>
                </thead>
                <tbody class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                    @forelse($assets as $asset)
                        <tr>
                        <td class="px-6 py-4 whitespace-nowrap">
                            @if ($asset->photo)
                                <img src="{{ Storage::url($asset->photo) }}" alt="{{ $asset->name }}"
                                    class="h-10 w-10 rounded-full object-cover">
                            @else
                                <div
                                    class="h-10 w-10 rounded-full bg-gray-200 dark:bg-gray-600 flex items-center justify-center">
                                    <x-icon name="photo" class="h-6 w-6 text-gray-400" />
                                </div>
                            @endif
                        </td>
                        <td class="px-6 py-4 whitespace-nowrap">
                            <div class="text-sm font-medium text-gray-900 dark:text-gray-100">
                                {{ $asset->item->name ?? $asset->name }}</div>
                            <div class="text-sm text-gray-500 dark:text-gray-400">
                                Cost: {{ $asset->cost === null ? '-' : number_format($asset->cost, 2) }}
                            </div>
                        </td>
                        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                            {{ $asset->item->category->name ?? ($asset->category->name ?? '-') }}
                        </td>
                        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                            @if ($asset->batch)
                                <div class="flex items-center gap-2">
                                    <span class="font-medium">{{ $asset->batch->name }}</span>
                                    <x-mini-button rounded xs icon="pencil" wire:click="editBatch({{ $asset->batch->id }})"
                                        title="Edit Batch" />
                                </div>
                                <div class="text-xs">
                                    Dept: {{ $asset->batch->department->name ?? '-' }}
                                </div>
                                <div class="text-xs">
                                    Cost range: {{ number_format($asset->batch->minimum_cost, 2) }} -
                                    {{ number_format($asset->batch->maximum_cost, 2) }}
                                </div>
                                <div class="text-xs">
                                    Total cost: {{ number_format($asset->batch->total_cost, 2) }}
                                </div>
                                @php
                                    $batchStatus = 'healthy';
                                    if ($asset->batch->total_cost < $asset->batch->minimum_cost) {
                                        $batchStatus = 'low';
                                    } elseif ($asset->batch->total_cost > $asset->batch->maximum_cost) {
                                        $batchStatus = 'high';
                                    }
                                @endphp
                                <div class="mt-1">
                                    <span
                                        class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full {{ $batchStatus === 'high' ? 'bg-red-100 text-red-800' : ($batchStatus === 'low' ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800') }}">
                                        {{ strtoupper($batchStatus) }}
                                    </span>
                                </div>
                            @else
                                -
                            @endif
                        </td>
                        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                            <div>{{ $asset->branch->name ?? '-' }}</div>
                            <div class="text-xs">{{ $asset->department->name ?? '-' }}</div>
                        </td>
                        <td class="px-6 py-4 whitespace-nowrap">
                            <span
                                class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full {{ $asset->balance <= $asset->minimum_balance ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800' }}">
                                {{ $asset->balance }}
                            </span>
                            @if ($asset->minimum_balance)
                                <div class="text-xs text-gray-500 mt-1">Min: {{ $asset->minimum_balance }}</div>
                            @endif
                        </td>
                        <td class="px-6 py-4 whitespace-nowrap text-sm font-medium space-x-2">
                            <x-mini-button rounded positive icon="plus"
                                wire:click="createTransaction({{ $asset->id }}, 'in')" title="Asset In" />
                            <x-mini-button rounded negative icon="minus"
                                wire:click="createTransaction({{ $asset->id }}, 'out')" title="Asset Out" />
                            <x-mini-button rounded primary icon="pencil" wire:click="editAsset({{ $asset->id }})"
                                title="Edit" />
                        </td>
                        </tr>
                    @empty
                        <tr>
                            <td colspan="7" class="px-6 py-4 text-center text-gray-500 dark:text-gray-400">
                                No assets found.
                            </td>
                        </tr>
                    @endforelse
                </tbody>
            </table>
            <div class="px-6 py-4">
                {{ $assets->links() }}
            </div>
        </div>
    @endif

    <!-- Asset Modal -->
    <x-modal wire:model.defer="showAssetModal">
        <x-card title="{{ $assetId ? 'Edit Asset' : 'Create Asset' }}">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="md:col-span-2 flex gap-2 items-end">
                    <div class="flex-1">
                        <x-native-select label="Item" wire:model.defer="office_asset_item_id">
                            <option value="">Select Item</option>
                            @foreach ($items as $item)
                                <option value="{{ $item->id }}">{{ $item->name }}
                                    ({{ $item->category->name ?? '-' }})</option>
                            @endforeach
                        </x-native-select>
                    </div>
                    <div class="pb-1">
                        <x-button flat label="New Item" wire:click="createItem" />
                    </div>
                </div>
                <x-native-select label="Batch" wire:model.defer="asset_batch_id">
                    <option value="">No Batch</option>
                    @foreach ($batches as $batch)
                        <option value="{{ $batch->id }}">{{ $batch->name }}
                            ({{ $batch->department->name ?? '-' }})</option>
                    @endforeach
                </x-native-select>
                <x-native-select label="Branch" wire:model.defer="branch_id">
                    <option value="">Select Branch</option>
                    @foreach ($branches as $branch)
                        <option value="{{ $branch->id }}">{{ $branch->name }}</option>
                    @endforeach
                </x-native-select>
                <x-native-select label="Department" wire:model.defer="department_id">
                    <option value="">Select Department</option>
                    @foreach ($departments as $department)
                        <option value="{{ $department->id }}">{{ $department->name }}</option>
                    @endforeach
                </x-native-select>
                <x-input label="Cost" wire:model.defer="cost" type="number" step="0.01" />
                <x-input label="Initial Balance" wire:model.defer="balance" type="number" />
                <x-input label="Minimum Balance" wire:model.defer="minimum_balance" type="number" />
                <div class="col-span-1 md:col-span-2">
                    <x-input label="Photo" wire:model="photo" type="file" accept="image/*" />
                    @if ($photo)
                        <div class="mt-2">
                            <img src="{{ $photo->temporaryUrl() }}" class="h-20 w-20 object-cover rounded">
                        </div>
                    @endif
                </div>
            </div>
            <x-slot name="footer">
                <div class="flex justify-end gap-x-4">
                    <x-button flat label="Cancel" x-on:click="close" />
                    <x-button primary label="Save" wire:click="saveAsset" />
                </div>
            </x-slot>
        </x-card>
    </x-modal>

    <x-modal wire:model.defer="showCategoryCrudModal">
        <x-card title="Category Management">
            <div class="mb-3 flex justify-end">
                <x-button sm primary label="Create Category" wire:click="createCategory" />
            </div>
            <div class="max-h-96 overflow-auto">
                <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead class="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                                Name</th>
                            <th class="px-4 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                                Actions</th>
                        </tr>
                    </thead>
                    <tbody class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        @forelse($categories as $category)
                            <tr>
                                <td class="px-4 py-2 text-sm text-gray-700 dark:text-gray-200">
                                    <div class="font-medium">{{ $category->name }}</div>
                                    @if ($category->description)
                                        <div class="text-xs text-gray-500 dark:text-gray-400">{{ $category->description }}</div>
                                    @endif
                                </td>
                                <td class="px-4 py-2 text-right whitespace-nowrap">
                                    <x-mini-button rounded xs primary icon="pencil"
                                        wire:click="editCategory({{ $category->id }})" />
                                    <x-mini-button rounded xs negative icon="trash"
                                        onclick="confirm('Delete this category?') || event.stopImmediatePropagation()"
                                        wire:click="deleteCategory({{ $category->id }})" />
                                </td>
                            </tr>
                        @empty
                            <tr>
                                <td colspan="2" class="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 text-center">
                                    No categories
                                </td>
                            </tr>
                        @endforelse
                    </tbody>
                </table>
            </div>
        </x-card>
    </x-modal>

    <x-modal wire:model.defer="showItemCrudModal">
        <x-card title="Item Management">
            <div class="mb-3 flex justify-end">
                <x-button sm primary label="Create Item" wire:click="createItem" />
            </div>
            <div class="max-h-96 overflow-auto">
                <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead class="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                                Name</th>
                            <th class="px-4 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                                Actions</th>
                        </tr>
                    </thead>
                    <tbody class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        @forelse($items as $item)
                            <tr>
                                <td class="px-4 py-2 text-sm text-gray-700 dark:text-gray-200">
                                    <div class="font-medium">{{ $item->name }}</div>
                                    <div class="text-xs text-gray-500 dark:text-gray-400">
                                        {{ $item->category->name ?? '-' }}
                                    </div>
                                </td>
                                <td class="px-4 py-2 text-right whitespace-nowrap">
                                    <x-mini-button rounded xs primary icon="pencil" wire:click="editItem({{ $item->id }})" />
                                    <x-mini-button rounded xs negative icon="trash"
                                        onclick="confirm('Delete this item?') || event.stopImmediatePropagation()"
                                        wire:click="deleteItem({{ $item->id }})" />
                                </td>
                            </tr>
                        @empty
                            <tr>
                                <td colspan="2" class="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 text-center">
                                    No items
                                </td>
                            </tr>
                        @endforelse
                    </tbody>
                </table>
            </div>
        </x-card>
    </x-modal>

    <x-modal wire:model.defer="showBatchCrudModal">
        <x-card title="Batch Management">
            <div class="mb-3 flex justify-end">
                <x-button sm primary label="Create Batch" wire:click="createBatch" />
            </div>
            <div class="max-h-96 overflow-auto">
                <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead class="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                                Name</th>
                            <th class="px-4 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                                Actions</th>
                        </tr>
                    </thead>
                    <tbody class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        @forelse($batches as $batch)
                            <tr>
                                <td class="px-4 py-2 text-sm text-gray-700 dark:text-gray-200">
                                    <div class="font-medium">{{ $batch->name }}</div>
                                    <div class="text-xs text-gray-500 dark:text-gray-400">
                                        {{ $batch->department->name ?? '-' }}
                                    </div>
                                </td>
                                <td class="px-4 py-2 text-right whitespace-nowrap">
                                    <x-mini-button rounded xs primary icon="pencil" wire:click="editBatch({{ $batch->id }})" />
                                    <x-mini-button rounded xs negative icon="trash"
                                        onclick="confirm('Delete this batch?') || event.stopImmediatePropagation()"
                                        wire:click="deleteBatch({{ $batch->id }})" />
                                </td>
                            </tr>
                        @empty
                            <tr>
                                <td colspan="2" class="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 text-center">
                                    No batches
                                </td>
                            </tr>
                        @endforelse
                    </tbody>
                </table>
            </div>
        </x-card>
    </x-modal>

    <!-- Item Modal -->
    <x-modal wire:model.defer="showItemModal">
        <x-card title="{{ $itemId ? 'Edit Item' : 'Create Item' }}">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <x-input label="Item Name" wire:model.defer="item_name" />
                <div class="flex gap-2 items-end">
                    <div class="flex-1">
                        <x-native-select label="Category" wire:model.defer="item_asset_category_id">
                            <option value="">Select Category</option>
                            @foreach ($categories as $category)
                                <option value="{{ $category->id }}">{{ $category->name }}</option>
                            @endforeach
                        </x-native-select>
                    </div>
                    <div class="pb-1">
                        <x-button flat label="New Category" wire:click="createCategory" />
                    </div>
                </div>
                <div class="md:col-span-2">
                    <x-input label="Item Photo" wire:model="item_photo" type="file" accept="image/*" />
                    @if ($item_photo)
                        <div class="mt-2">
                            <img src="{{ $item_photo->temporaryUrl() }}" class="h-20 w-20 object-cover rounded">
                        </div>
                    @endif
                </div>
            </div>
            <x-slot name="footer">
                <div class="flex justify-end gap-x-4">
                    <x-button flat label="Cancel" x-on:click="close" />
                    <x-button primary label="Save" wire:click="saveItem" />
                </div>
            </x-slot>
        </x-card>
    </x-modal>

    <!-- Category Modal -->
    <x-modal wire:model.defer="showCategoryModal">
        <x-card title="{{ $categoryId ?? null ? 'Edit Category' : 'Create Category' }}">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <x-input label="Category Name" wire:model.defer="category_name" />
                <div class="md:col-span-2">
                    <x-textarea label="Description" wire:model.defer="category_description" />
                </div>
            </div>
            <x-slot name="footer">
                <div class="flex justify-end gap-x-4">
                    <x-button flat label="Cancel" x-on:click="close" />
                    <x-button primary label="Save" wire:click="saveCategory" />
                </div>
            </x-slot>
        </x-card>
    </x-modal>

    <!-- Batch Modal -->
    <x-modal wire:model.defer="showBatchModal">
        <x-card title="{{ $batchId ? 'Edit Batch' : 'Create Batch' }}">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <x-input label="Batch Name" wire:model.defer="batch_name" />
                <x-native-select label="Department" wire:model.defer="batch_department_id">
                    <option value="">Select Department</option>
                    @foreach ($departments as $department)
                        <option value="{{ $department->id }}">{{ $department->name }}</option>
                    @endforeach
                </x-native-select>
                <x-input label="Minimum Cost" wire:model.defer="batch_minimum_cost" type="number" step="0.01" />
                <x-input label="Maximum Cost" wire:model.defer="batch_maximum_cost" type="number" step="0.01" />
            </div>
            <x-slot name="footer">
                <div class="flex justify-end gap-x-4">
                    <x-button flat label="Cancel" x-on:click="close" />
                    <x-button primary label="Save" wire:click="saveBatch" />
                </div>
            </x-slot>
        </x-card>
    </x-modal>

    <!-- Transaction Modal -->
    <x-modal wire:model.defer="showTransactionModal">
        <x-card title="Record Transaction ({{ ucfirst($transactionType) }})">
            <div class="grid grid-cols-1 gap-4">
                <x-input label="Quantity" wire:model.defer="transactionQuantity" type="number" min="1" />
                <x-input label="Date" wire:model.defer="transactionDate" type="date" />
                <x-textarea label="Remark" wire:model.defer="transactionRemark" />
                <x-input label="Attach Image" wire:model="transactionImage" type="file" accept="image/*" />
                @if ($transactionImage)
                    <div class="mt-2">
                        <img src="{{ $transactionImage->temporaryUrl() }}" class="h-20 w-20 object-cover rounded">
                    </div>
                @endif
            </div>
            <x-slot name="footer">
                <div class="flex justify-end gap-x-4">
                    <x-button flat label="Cancel" x-on:click="close" />
                    <x-button primary label="Save" wire:click="saveTransaction" />
                </div>
            </x-slot>
        </x-card>
    </x-modal>

    <!-- Export Modal -->
    <x-modal wire:model.defer="showExportModal">
        <x-card title="Export Transaction History Report">
            <div class="space-y-4">
                <p class="text-sm text-gray-500 dark:text-gray-400">
                    Filter and export office asset transaction history (Stock In / Stock Out) with branch name, product name, quantities, and dates.
                </p>

                <div>
                    <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Date Range Filter</label>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <x-input label="From Date" wire:model.live="exportStartDate" type="date" />
                        <x-input label="To Date" wire:model.live="exportEndDate" type="date" />
                    </div>
                    <div class="flex flex-wrap gap-2 mt-2">
                        <button type="button" wire:click="setDateRangePreset('this_month')"
                            class="px-2 py-1 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200">This Month</button>
                        <button type="button" wire:click="setDateRangePreset('last_month')"
                            class="px-2 py-1 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200">Last Month</button>
                        <button type="button" wire:click="setDateRangePreset('last_30_days')"
                            class="px-2 py-1 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200">Last 30 Days</button>
                        <button type="button" wire:click="setDateRangePreset('this_year')"
                            class="px-2 py-1 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200">This Year</button>
                        <button type="button" wire:click="setDateRangePreset('all')"
                            class="px-2 py-1 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200">All Time</button>
                    </div>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-200 dark:border-gray-700">
                    <x-native-select label="Branch" wire:model.live="exportBranchId">
                        <option value="">All Branches</option>
                        @foreach ($branches as $branch)
                            <option value="{{ $branch->id }}">{{ $branch->name }}</option>
                        @endforeach
                    </x-native-select>
                    <x-native-select label="Category" wire:model.live="exportCategoryId">
                        <option value="">All Categories</option>
                        @foreach ($categories as $category)
                            <option value="{{ $category->id }}">{{ $category->name }}</option>
                        @endforeach
                    </x-native-select>
                    <x-native-select label="Transaction Type" wire:model.live="exportType">
                        <option value="all">All Types (In & Out)</option>
                        <option value="in">In (Stock In)</option>
                        <option value="out">Out (Stock Out)</option>
                    </x-native-select>
                    <x-native-select label="File Format" wire:model.defer="exportFormat">
                        <option value="xlsx">Excel (.xlsx)</option>
                        <option value="csv">CSV (.csv)</option>
                    </x-native-select>
                </div>

                <div class="bg-gray-50 dark:bg-gray-700/50 p-3 rounded-lg flex items-center justify-between text-sm">
                    <span class="text-gray-600 dark:text-gray-300 font-medium">Matching Transactions:</span>
                    <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold {{ $this->exportCount > 0 ? 'bg-green-100 text-green-800 dark:bg-green-800 dark:text-green-100' : 'bg-gray-100 text-gray-800 dark:bg-gray-600 dark:text-gray-200' }}">
                        {{ number_format($this->exportCount) }} record(s) found
                    </span>
                </div>
            </div>

            <x-slot name="footer">
                <div class="flex justify-end gap-x-4">
                    <x-button flat label="Cancel" x-on:click="close" />
                    <x-button positive label="Download Report" wire:click="exportTransactions" icon="arrow-down-tray" wire:loading.attr="disabled" />
                </div>
            </x-slot>
        </x-card>
    </x-modal>
</div>
