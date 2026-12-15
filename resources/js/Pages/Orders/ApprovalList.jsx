import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { router } from '@inertiajs/react';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';
import { SearchableFilterSelect } from '../../Components/UI/ProductSelect';
import { ArrowRight, Package, RefreshCw, Scale, Truck } from 'lucide-react';

const GROUP_OPTIONS = [
    { key: 'supplier', label: 'Supplier', icon: Truck },
    { key: 'product', label: 'Product', icon: Package },
    { key: 'gram', label: 'Gram', icon: Scale },
];

export default function ApprovalList({
    queue = [],
    groupBy = 'supplier',
    filterOptions = { gold_types: [], item_names: [], branch_names: [] },
    filters = {},
}) {
    const [search, setSearch] = useState(filters.search || '');
    const [goldType, setGoldType] = useState(filters.gold_type || '');
    const [itemName, setItemName] = useState(filters.item_name || '');
    const [branchName, setBranchName] = useState(filters.branch_name || '');
    const [openFilter, setOpenFilter] = useState(null);

    const visitWithParams = useCallback(
        (overrides = {}) => {
            const next = {
                group_by: overrides.group_by ?? groupBy,
                search: overrides.search ?? search,
                gold_type: overrides.gold_type ?? goldType,
                item_name: overrides.item_name ?? itemName,
                branch_name: overrides.branch_name ?? branchName,
            };
            const params = { group_by: next.group_by };
            if (next.search) params.search = next.search;
            if (next.gold_type) params.gold_type = next.gold_type;
            if (next.item_name) params.item_name = next.item_name;
            if (next.branch_name) params.branch_name = next.branch_name;

            router.get('/order/approvals', params, { preserveState: true, replace: true });
        },
        [groupBy, search, goldType, itemName, branchName]
    );

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            visitWithParams({ search });
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search, visitWithParams]);

    const handleGroupByChange = (nextGroup) => {
        if (nextGroup === groupBy) return;
        visitWithParams({ group_by: nextGroup });
    };

    const handleGoldTypeChange = (val) => {
        setGoldType(val);
        visitWithParams({ gold_type: val });
    };

    const handleItemNameChange = (val) => {
        setItemName(val);
        visitWithParams({ item_name: val });
    };

    const handleBranchNameChange = (val) => {
        setBranchName(val);
        visitWithParams({ branch_name: val });
    };

    const clearAllFilters = () => {
        setGoldType('');
        setItemName('');
        setBranchName('');
        setOpenFilter(null);
        visitWithParams({ gold_type: '', item_name: '', branch_name: '' });
    };

    const activeFilterChips = useMemo(() => {
        const chips = [];
        if (goldType) {
            chips.push({
                key: 'gold_type',
                label: 'Gold Type',
                value: goldType,
                onRemove: () => handleGoldTypeChange(''),
            });
        }
        if (itemName) {
            chips.push({
                key: 'item_name',
                label: 'Item Name',
                value: itemName,
                onRemove: () => handleItemNameChange(''),
            });
        }
        if (branchName) {
            chips.push({
                key: 'branch_name',
                label: 'Branch Name',
                value: branchName,
                onRemove: () => handleBranchNameChange(''),
            });
        }
        return chips;
    }, [goldType, itemName, branchName, visitWithParams]);

    const filterContent = (
        <>
            <SearchableFilterSelect
                label="Gold Type"
                value={goldType}
                options={filterOptions.gold_types || []}
                isOpen={openFilter === 'gold_type'}
                onToggle={(next) => setOpenFilter(next ? 'gold_type' : null)}
                onSelect={handleGoldTypeChange}
                portal
            />
            <SearchableFilterSelect
                label="Item Name"
                value={itemName}
                options={filterOptions.item_names || []}
                isOpen={openFilter === 'item_name'}
                onToggle={(next) => setOpenFilter(next ? 'item_name' : null)}
                onSelect={handleItemNameChange}
                portal
            />
            <SearchableFilterSelect
                label="Branch Name"
                value={branchName}
                options={filterOptions.branch_names || []}
                isOpen={openFilter === 'branch_name'}
                onToggle={(next) => setOpenFilter(next ? 'branch_name' : null)}
                onSelect={handleBranchNameChange}
                portal
            />
        </>
    );

    const totalGrams = useMemo(
        () => queue.reduce((sum, item) => sum + Number(item.total_grams || 0), 0),
        [queue]
    );
    const totalLines = useMemo(
        () => queue.reduce((sum, item) => sum + Number(item.line_count || 0), 0),
        [queue]
    );

    const groupHeaderLabel =
        groupBy === 'supplier' ? 'Supplier' : groupBy === 'gram' ? 'Weight Range (g)' : 'Product';
    const groupNoun =
        groupBy === 'supplier' ? 'supplier(s)' : groupBy === 'gram' ? 'weight group(s)' : 'product(s)';
    const searchPlaceholder =
        groupBy === 'supplier'
            ? 'Search supplier name...'
            : groupBy === 'gram'
              ? 'Search gram weight...'
              : 'Search Odoo ref or product...';

    const columns = useMemo(
        () => [
            {
                id: 'group_item',
                header: groupHeaderLabel,
                cell: ({ row }) => {
                    const item = row.original;
                    return (
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                            {item.image_path ? (
                                <img
                                    src={`/storage/${item.image_path}`}
                                    alt=""
                                    className="w-9 h-9 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                />
                            ) : (
                                <div
                                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                        groupBy === 'supplier'
                                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-300'
                                            : groupBy === 'gram'
                                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-300'
                                              : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300'
                                    }`}
                                >
                                    {groupBy === 'supplier' ? (
                                        <Truck className="w-4 h-4" />
                                    ) : groupBy === 'gram' ? (
                                        <Scale className="w-4 h-4" />
                                    ) : (
                                        <Package className="w-4 h-4" />
                                    )}
                                </div>
                            )}
                            <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                    {item.odoo_reference && (
                                        <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                            [{item.odoo_reference}]
                                        </span>
                                    )}
                                    {item.title}
                                </div>
                                {item.subtitle && (
                                    <div className="text-[11px] text-slate-500 truncate">
                                        {item.subtitle}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'order_count',
                header: 'Branch POs',
                meta: { align: 'center' },
                cell: ({ row }) => (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-stone-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {row.original.order_count} PO(s)
                    </span>
                ),
            },
            {
                accessorKey: 'line_count',
                header: 'Pending Lines',
                meta: { align: 'center' },
                cell: ({ row }) => (
                    <span className="font-semibold text-slate-900 dark:text-white">
                        {row.original.line_count}
                    </span>
                ),
            },
            {
                accessorKey: 'quote_count',
                header: 'Requested Quotes',
                meta: { align: 'center' },
                cell: ({ row }) => (
                    <span className="text-slate-600 dark:text-slate-300">
                        {row.original.quote_count}
                    </span>
                ),
            },
            {
                accessorKey: 'total_qty',
                header: 'Total Qty',
                meta: { align: 'right' },
                cell: ({ row }) => (
                    <span className="font-bold text-slate-900 dark:text-white">
                        {row.original.total_qty} pcs
                    </span>
                ),
            },
            {
                accessorKey: 'total_grams',
                header: 'Total Est. Grams',
                meta: { align: 'right' },
                cell: ({ row }) => (
                    <span className="font-extrabold text-amber-600 dark:text-amber-400">
                        {Number(row.original.total_grams || 0).toLocaleString()} g
                    </span>
                ),
            },
            {
                id: 'actions',
                header: '',
                meta: { align: 'right' },
                cell: () => (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        Approve
                        <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                ),
            },
        ],
        [groupBy, groupHeaderLabel]
    );

    const handleRowClick = (row) => {
        if (groupBy === 'product' && row.product_id) {
            router.visit(`/order/approvals/product/${row.product_id}`);
            return;
        }
        router.visit(`/order/approvals/group/${groupBy}/${encodeURIComponent(row.group_key)}`);
    };

    return (
        <AppListPage
            title="Approvals (Requested → Approved)"
            subtitle={`${queue.length} ${groupNoun} · ${totalLines} pending line(s) · ${Number(totalGrams).toLocaleString()} g`}
            columns={columns}
            data={queue}
            getRowId={(row) => `${row.group_by}:${row.group_key}`}
            onRowClick={handleRowClick}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={searchPlaceholder}
            emptyTitle="No Requested order lines waiting for approval"
            emptyDescription="Order lines appear here when their Branch PO reaches Requested (Status 3) and needs supplier selection & approval."
            filterContent={filterContent}
            activeFilterChips={activeFilterChips}
            onClearAllFilters={clearAllFilters}
            headerEndActions={
                <div className="flex items-center gap-2">
                    {/* Group By Switcher: Supplier (default) | Product | Gram */}
                    <div
                        role="group"
                        aria-label="Group approvals by"
                        className="inline-flex items-center rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shadow-2xs"
                    >
                        {GROUP_OPTIONS.map((opt) => {
                            const Icon = opt.icon;
                            const active = groupBy === opt.key;
                            return (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => handleGroupByChange(opt.key)}
                                    title={`Group by ${opt.label}`}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                                        active
                                            ? 'bg-indigo-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Icon className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">{opt.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Refresh"
                        aria-label="Refresh"
                        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                        onClick={() => router.reload()}
                    >
                        Refresh
                    </AppButton>
                </div>
            }
            footerLeft={
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                    <span>
                        {groupHeaderLabel}:{' '}
                        <strong className="text-slate-900 dark:text-white">{queue.length}</strong>
                    </span>
                    <span>
                        Lines: <strong className="text-slate-900 dark:text-white">{totalLines}</strong>
                    </span>
                    <span>
                        Total Est. Grams:{' '}
                        <strong className="text-amber-600 dark:text-amber-400">
                            {Number(totalGrams).toLocaleString()} g
                        </strong>
                    </span>
                </div>
            }
        />
    );
}
