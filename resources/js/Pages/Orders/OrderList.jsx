import React, { useState, useMemo, useEffect } from 'react';
import { router } from '@inertiajs/react';
import { CalendarClock, Plus } from 'lucide-react';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';

const ORDER_LIST_STATE_KEY = 'order_list_return_state';

const STATUS_BADGE = {
    1: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    2: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
    3: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200',
    4: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200',
    5: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
    6: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200',
    7: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
    8: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
};

export default function OrderList({
    orders = [],
    meta = { current_page: 1, per_page: 20, total: 0 },
    summary = { page_grams: 0, total_orders: 0 },
    filters = {},
    statuses = [],
    departments = [],
    branches = [],
}) {
    const [search, setSearch] = useState(filters.search || '');

    // Restore previous scroll position when returning from an Order Detail page (via Back button or Orders button)
    useEffect(() => {
        try {
            const raw = sessionStorage.getItem(ORDER_LIST_STATE_KEY);
            if (!raw) return;
            const saved = JSON.parse(raw);
            const currentUrl = window.location.pathname + window.location.search;
            if (saved?.restorePending && saved.url === currentUrl) {
                const targetY = Number(saved.scrollY) || 0;
                sessionStorage.setItem(
                    ORDER_LIST_STATE_KEY,
                    JSON.stringify({ ...saved, restorePending: false })
                );
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        window.scrollTo({ top: targetY, behavior: 'auto' });
                    });
                });
            }
        } catch {
            // ignore storage errors
        }
    }, [meta.current_page, orders.length]);

    const handleOpenOrder = (row) => {
        try {
            sessionStorage.setItem(
                ORDER_LIST_STATE_KEY,
                JSON.stringify({
                    url: window.location.pathname + window.location.search,
                    scrollY: window.scrollY || document.documentElement.scrollTop || 0,
                    orderIds: orders.map((o) => o.id),
                    restorePending: true,
                })
            );
        } catch {
            // ignore storage errors
        }
        router.visit(`/order/orders/${row.id}`);
    };

    const visitWithFilters = (patch, resetPage = true) => {
        try {
            sessionStorage.removeItem(ORDER_LIST_STATE_KEY);
        } catch {
            // ignore
        }
        const next = {
            ...filters,
            ...patch,
            page: resetPage ? 1 : patch.page ?? meta.current_page,
        };
        // Strip empty values for clean URLs
        const query = {};
        Object.entries(next).forEach(([k, v]) => {
            if (v !== '' && v !== null && v !== undefined) {
                query[k] = v;
            }
        });
        router.get('/order/list', query, { preserveState: true, replace: true });
    };

    const handleSearchChange = (val) => {
        setSearch(val);
        visitWithFilters({ search: val });
    };

    const activeFilterChips = useMemo(() => {
        const chips = [];
        if (filters.status_id) {
            const st = statuses.find((s) => String(s.id) === String(filters.status_id));
            chips.push({
                key: 'status_id',
                label: `Status: ${st?.name || filters.status_id}`,
                onRemove: () => visitWithFilters({ status_id: '' }),
            });
        }
        if (filters.department_id) {
            const d = departments.find((x) => String(x.id) === String(filters.department_id));
            chips.push({
                key: 'department_id',
                label: `Dept: ${d?.name || filters.department_id}`,
                onRemove: () => visitWithFilters({ department_id: '' }),
            });
        }
        if (filters.branch_id) {
            const b = branches.find((x) => String(x.id) === String(filters.branch_id));
            chips.push({
                key: 'branch_id',
                label: `Branch: ${b?.name || filters.branch_id}`,
                onRemove: () => visitWithFilters({ branch_id: '' }),
            });
        }
        if (filters.scheduled && filters.scheduled !== 'active') {
            chips.push({
                key: 'scheduled',
                label: `Queue: ${filters.scheduled}`,
                onRemove: () => visitWithFilters({ scheduled: 'active' }),
            });
        }
        if (filters.date_from) {
            chips.push({
                key: 'date_from',
                label: `From: ${filters.date_from}`,
                onRemove: () => visitWithFilters({ date_from: '' }),
            });
        }
        if (filters.date_to) {
            chips.push({
                key: 'date_to',
                label: `To: ${filters.date_to}`,
                onRemove: () => visitWithFilters({ date_to: '' }),
            });
        }
        return chips;
    }, [filters, statuses, departments, branches]);

    const clearAllFilters = () => {
        setSearch('');
        router.get('/order/list', {}, { preserveState: true, replace: true });
    };

    const columns = useMemo(
        () => [
            {
                accessorKey: 'order_number',
                header: 'Order Number',
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        <span>{row.original.order_number || `#${row.original.id}`}</span>
                        {row.original.is_scheduled && (
                            <span
                                title={`Scheduled for ${row.original.scheduled_for}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800"
                            >
                                <CalendarClock className="h-3 w-3" />
                                {row.original.scheduled_for}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                accessorKey: 'product_summary',
                header: 'Product(s)',
                cell: ({ row }) => (
                    <div className="max-w-[280px] truncate font-medium text-slate-900 dark:text-white">
                        {row.original.product_summary}
                    </div>
                ),
            },
            {
                accessorKey: 'branch_name',
                header: 'Branch / Dept',
                cell: ({ row }) => (
                    <div className="text-xs">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                            {row.original.branch_name}
                        </div>
                        <div className="text-[11px] text-slate-400">{row.original.department_name}</div>
                    </div>
                ),
            },
            {
                accessorKey: 'status_name',
                header: 'Status',
                cell: ({ row }) =>
                    row.original.is_partial_request ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200 whitespace-nowrap">
                            Partial Request ({row.original.requested_lines_count}/{row.original.active_lines_count})
                        </span>
                    ) : (
                        <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                STATUS_BADGE[row.original.status_id] || STATUS_BADGE[1]
                            }`}
                        >
                            {row.original.status_name}
                        </span>
                    ),
            },
            {
                accessorKey: 'lines_count',
                header: 'Lines',
                cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
            },
            {
                accessorKey: 'total_qty',
                header: 'Qty',
                cell: ({ getValue }) => <span className="font-semibold tabular-nums">{getValue()}</span>,
            },
            {
                accessorKey: 'estimated_grams',
                header: 'Est. Grams',
                cell: ({ getValue }) => (
                    <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                        {Number(getValue() || 0).toLocaleString()} g
                    </span>
                ),
            },
            {
                accessorKey: 'validator_remark',
                header: 'Validator Remark',
                cell: ({ getValue }) => (
                    <span className="text-xs text-slate-500 max-w-[200px] truncate block">
                        {getValue() || '—'}
                    </span>
                ),
            },
            {
                accessorKey: 'created_at',
                header: 'Created',
                cell: ({ getValue }) => (
                    <span className="text-xs text-slate-500 whitespace-nowrap tabular-nums">{getValue()}</span>
                ),
            },
        ],
        []
    );

    const filterContent = (
        <>
            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Order Status
                </label>
                <select
                    value={filters.status_id || ''}
                    onChange={(e) => visitWithFilters({ status_id: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                    <option value="">All Statuses</option>
                    {statuses.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.name}
                        </option>
                    ))}
                </select>
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Queue Mode
                </label>
                <select
                    value={filters.scheduled || 'active'}
                    onChange={(e) => visitWithFilters({ scheduled: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                    <option value="active">Active Orders</option>
                    <option value="scheduled">Scheduled Reorders (+2w)</option>
                    <option value="all">All (Active + Scheduled)</option>
                </select>
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Department
                </label>
                <select
                    value={filters.department_id || ''}
                    onChange={(e) => visitWithFilters({ department_id: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                    <option value="">All Departments</option>
                    {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                            {d.name}
                        </option>
                    ))}
                </select>
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Branch
                </label>
                <select
                    value={filters.branch_id || ''}
                    onChange={(e) => visitWithFilters({ branch_id: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                            {b.name}
                        </option>
                    ))}
                </select>
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Date From
                </label>
                <input
                    type="date"
                    value={filters.date_from || ''}
                    onChange={(e) => visitWithFilters({ date_from: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                />
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Date To
                </label>
                <input
                    type="date"
                    value={filters.date_to || ''}
                    onChange={(e) => visitWithFilters({ date_to: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                />
            </div>
        </>
    );

    return (
        <AppListPage
            title="Product Orders"
            subtitle="Track multi-line orders, Todo workflow statuses, validator remarks, and scheduled reorders."
            headerEndActions={
                <AppButton
                    variant="primary"
                    size="sm"
                    iconOnlyOnMobile
                    title="Add New Order"
                    aria-label="Add New Order"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => router.visit('/order/add-order')}
                >
                    Add New Order
                </AppButton>
            }
            filterContent={filterContent}
            activeFilterChips={activeFilterChips}
            onClearAllFilters={clearAllFilters}
            data={orders}
            columns={columns}
            searchValue={search}
            onSearchChange={handleSearchChange}
            searchPlaceholder="Search Order #, Odoo ref, product, remark..."
            onRowClick={handleOpenOrder}
            emptyMessage="No orders match the selected filters."
            pagination={{
                currentPage: meta.current_page,
                perPage: meta.per_page,
                total: meta.total,
            }}
            onPageChange={(page, perPage) => visitWithFilters({ page, per_page: perPage }, false)}
            summary={{
                leftLabel: 'Total Matching Orders',
                leftValue: summary.total_orders,
                centerLabel: 'Page Est. Grams',
                centerValue: `${Number(summary.page_grams || 0).toLocaleString()} g`,
            }}
        />
    );
}
