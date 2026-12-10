import React, { useMemo, useState, useEffect } from 'react';
import { router } from '@inertiajs/react';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';
import { ArrowRight, Package, RefreshCw } from 'lucide-react';

export default function ApprovalList({
    productQueue = [],
    filters = {},
}) {
    const [search, setSearch] = useState(filters.search || '');

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            router.get(
                '/order/approvals',
                search ? { search } : {},
                { preserveState: true, replace: true }
            );
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search]);

    const totalGrams = useMemo(
        () => productQueue.reduce((sum, p) => sum + Number(p.total_grams || 0), 0),
        [productQueue]
    );
    const totalLines = useMemo(
        () => productQueue.reduce((sum, p) => sum + Number(p.line_count || 0), 0),
        [productQueue]
    );

    const columns = useMemo(
        () => [
            {
                id: 'product',
                header: 'Product',
                cell: ({ row }) => {
                    const p = row.original;
                    return (
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                            {p.image_path ? (
                                <img
                                    src={`/storage/${p.image_path}`}
                                    alt=""
                                    className="w-9 h-9 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                />
                            ) : (
                                <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                                    <Package className="w-4 h-4" />
                                </div>
                            )}
                            <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                    {p.odoo_reference && (
                                        <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                            [{p.odoo_reference}]
                                        </span>
                                    )}
                                    {p.product_name}
                                </div>
                                {(p.category || p.gold_type) && (
                                    <div className="text-[11px] text-slate-500 truncate">
                                        {[p.category, p.gold_type].filter(Boolean).join(' · ')}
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
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        Approve
                        <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                ),
            },
        ],
        []
    );

    return (
        <AppListPage
            title="Approvals (Requested → Approved)"
            subtitle={`${productQueue.length} product(s) · ${totalLines} pending line(s) · ${Number(totalGrams).toLocaleString()} g`}
            columns={columns}
            data={productQueue}
            getRowId={(row) => String(row.product_id)}
            onRowClick={(row) => router.visit(`/order/approvals/product/${row.product_id}`)}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search Odoo ref or product..."
            emptyTitle="No Requested order lines waiting for approval"
            emptyDescription="Order lines appear here when their Branch PO reaches Requested (Status 3) and needs supplier selection & approval."
            actions={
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
            }
            footerLeft={
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                    <span>
                        Products: <strong className="text-slate-900 dark:text-white">{productQueue.length}</strong>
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
