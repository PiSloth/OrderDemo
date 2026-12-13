import React, { useState, useEffect, useMemo } from 'react';
import { Link, router } from '@inertiajs/react';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import {
    ArrowRight,
    CalendarClock,
    FileCheck2,
    Package,
    RefreshCw,
    Scale,
    Search,
    Truck,
    X,
} from 'lucide-react';

export default function PurchaseList({
    supplierQueue = [],
    issuedSpos = [],
    orderedSummary = { spo_count: 0, total_qty: 0, total_grams: 0 },
    estimatedArrivalsByDate = [],
    filters = {},
}) {
    const [activeTab, setActiveTab] = useState(filters.tab === 'issued' ? 'issued' : 'pending'); // 'pending' | 'issued'
    const [search, setSearch] = useState(filters.search || '');
    const [selectedEtaDateKey, setSelectedEtaDateKey] = useState(null);

    const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

    const filteredIssuedSpos = useMemo(() => {
        if (!selectedEtaDateKey) return issuedSpos;
        return issuedSpos.filter((spo) => {
            const key = spo.resolved_eta_date || (spo.expected_arrival_date ? String(spo.expected_arrival_date).slice(0, 10) : 'unscheduled');
            return key === selectedEtaDateKey;
        });
    }, [issuedSpos, selectedEtaDateKey]);

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            router.get(
                '/order/purchases',
                search ? { search } : {},
                { preserveState: true, replace: true }
            );
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search]);

    const totalPendingGrams = useMemo(
        () => supplierQueue.reduce((sum, s) => sum + Number(s.total_grams || 0), 0),
        [supplierQueue]
    );
    const totalPendingLines = useMemo(
        () => supplierQueue.reduce((sum, s) => sum + Number(s.line_count || 0), 0),
        [supplierQueue]
    );

    return (
        <AppLayout
            title="Purchases"
            fullWidth
            header={
                <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                        Purchases (Approved → Ordered)
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Consolidated by supplier across all Approved branch order lines.
                    </p>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <div className="relative hidden sm:block w-56 lg:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search supplier or SPO..."
                            className="w-full h-9 pl-8 pr-7 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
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
        >
            <div className="space-y-5">
                {/* Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Truck className="w-4 h-4 text-indigo-500" />
                            Suppliers Ready to Order
                        </div>
                        <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                            {supplierQueue.length}
                        </div>
                    </div>
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Package className="w-4 h-4 text-sky-500" />
                            Approved Lines Pending
                        </div>
                        <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                            {totalPendingLines}
                        </div>
                    </div>
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Scale className="w-4 h-4 text-amber-500" />
                            Total Grams to Order
                        </div>
                        <div className="mt-1.5 text-2xl font-bold text-amber-600 tabular-nums">
                            {Number(totalPendingGrams).toLocaleString()} g
                        </div>
                    </div>
                    <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <FileCheck2 className="w-4 h-4 text-emerald-600" />
                            Ordered Total Grams
                        </div>
                        <div className="mt-1.5 flex items-baseline justify-between gap-2">
                            <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {Number(orderedSummary.total_grams || 0).toLocaleString()} g
                            </span>
                            <span className="text-[11px] font-medium text-slate-400">
                                {orderedSummary.spo_count} SPO · {orderedSummary.total_qty} pcs
                            </span>
                        </div>
                    </div>
                </div>

                {/* Estimated Arrival Schedule by Date */}
                {estimatedArrivalsByDate.length > 0 && (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                <CalendarClock className="w-4 h-4 text-indigo-500" />
                                <span>Estimated Arrival Dates &amp; Total Grams</span>
                            </div>
                            {selectedEtaDateKey && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedEtaDateKey(null)}
                                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                    Show All Dates ({issuedSpos.length})
                                </button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                            {estimatedArrivalsByDate.map((bucket) => {
                                const isActive = selectedEtaDateKey === bucket.date_key;
                                const isOverdue = bucket.date && bucket.date < todayStr;
                                return (
                                    <button
                                        key={bucket.date_key}
                                        type="button"
                                        onClick={() => {
                                            setActiveTab('issued');
                                            setSelectedEtaDateKey((prev) =>
                                                prev === bucket.date_key ? null : bucket.date_key
                                            );
                                        }}
                                        className={`text-left rounded-xl border p-3 transition ${
                                            isActive
                                                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-2 ring-indigo-500/20'
                                                : isOverdue
                                                  ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 hover:border-rose-300'
                                                  : 'border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/40 hover:border-indigo-300'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span
                                                className={`text-xs font-bold tabular-nums ${
                                                    isOverdue
                                                        ? 'text-rose-700 dark:text-rose-300'
                                                        : bucket.date
                                                          ? 'text-slate-900 dark:text-white'
                                                          : 'text-slate-500'
                                                }`}
                                            >
                                                {bucket.date || 'No ETA Set'}
                                            </span>
                                            {isOverdue && (
                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300">
                                                    Late
                                                </span>
                                            )}
                                        </div>
                                        <div className="mt-1 text-base font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                                            {Number(bucket.total_grams || 0).toLocaleString()} g
                                        </div>
                                        <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                                            {bucket.spo_count} SPO · {bucket.total_qty} pcs
                                            {bucket.suppliers?.length > 0
                                                ? ` · ${bucket.suppliers.slice(0, 2).join(', ')}${bucket.suppliers.length > 2 ? ` +${bucket.suppliers.length - 2}` : ''}`
                                                : ''}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Tabs */}
                <div className="flex items-center gap-2 border-b border-stone-200 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={() => setActiveTab('pending')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                            activeTab === 'pending'
                                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        Pending by Supplier ({supplierQueue.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('issued')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                            activeTab === 'issued'
                                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        Issued Supplier POs ({issuedSpos.length})
                    </button>
                </div>

                {activeTab === 'pending' ? (
                    supplierQueue.length === 0 ? (
                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
                            <Truck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                No Approved order lines waiting for purchase
                            </h3>
                            <p className="text-xs text-slate-500">
                                Order lines appear here once their Branch Order is in Approved status and has an approved supplier assigned.
                            </p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {supplierQueue.map((s) => (
                                <Link
                                    key={s.supplier_id}
                                    href={`/order/purchases/supplier/${s.supplier_id}`}
                                    className="group rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs hover:border-indigo-400 hover:shadow-md transition flex flex-col justify-between gap-4"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                                                    <Truck className="w-4 h-4" />
                                                </span>
                                                <div className="min-w-0">
                                                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                                        {s.supplier_name}
                                                    </h3>
                                                    <p className="text-[11px] text-slate-500">
                                                        {s.line_count} line(s) · {s.order_count} branch order(s)
                                                    </p>
                                                </div>
                                            </div>
                                        </div>
                                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition shrink-0">
                                            Open
                                            <ArrowRight className="w-3.5 h-3.5" />
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-between pt-3 border-t border-stone-100 dark:border-slate-800 text-xs">
                                        <div>
                                            <span className="text-slate-500 block text-[11px]">Total Qty</span>
                                            <span className="font-bold text-slate-900 dark:text-white text-sm">
                                                {s.total_qty} pcs
                                            </span>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-slate-500 block text-[11px]">Total Grams</span>
                                            <span className="font-extrabold text-amber-600 dark:text-amber-400 text-base">
                                                {Number(s.total_grams).toLocaleString()} g
                                            </span>
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )
                ) : (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                    <tr>
                                        <th className="px-4 py-3 text-left font-semibold">SPO Number</th>
                                        <th className="px-4 py-3 text-left font-semibold">Supplier</th>
                                        <th className="px-3 py-3 text-right font-semibold">Lines</th>
                                        <th className="px-3 py-3 text-right font-semibold">Total Qty</th>
                                        <th className="px-3 py-3 text-right font-semibold">Total Grams</th>
                                        <th className="px-3 py-3 text-left font-semibold">Ordered Date</th>
                                        <th className="px-3 py-3 text-left font-semibold">Expected ETA</th>
                                        <th className="px-3 py-3 text-left font-semibold">Created By</th>
                                        <th className="px-3 py-3 text-left font-semibold">Status</th>
                                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {filteredIssuedSpos.map((spo) => {
                                        const displayEta =
                                            spo.resolved_eta_date ||
                                            (spo.expected_arrival_date
                                                ? String(spo.expected_arrival_date).slice(0, 10)
                                                : null);
                                        return (
                                        <tr key={spo.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                            <td className="px-4 py-3 font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                                                <Link
                                                    href={`/order/purchases/spo/${spo.id}`}
                                                    className="inline-flex items-center gap-1.5 hover:underline"
                                                >
                                                    <FileCheck2 className="w-3.5 h-3.5" />
                                                    {spo.spo_number}
                                                </Link>
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                                {spo.supplier?.name || '-'}
                                            </td>
                                            <td className="px-3 py-3 text-right">{spo.lines_count ?? 0}</td>
                                            <td className="px-3 py-3 text-right font-semibold">{spo.total_qty}</td>
                                            <td className="px-3 py-3 text-right font-bold text-amber-600">
                                                {Number(spo.total_grams || 0).toLocaleString()} g
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                {spo.ordered_at ? new Date(spo.ordered_at).toLocaleDateString() : '-'}
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap text-emerald-700 dark:text-emerald-400 font-medium">
                                                {displayEta || '—'}
                                            </td>
                                            <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                                                {spo.created_by?.name || '-'}
                                            </td>
                                            <td className="px-3 py-3">
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                                                        spo.status === 'arrived'
                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                            : spo.status === 'partial_arrived'
                                                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                    }`}
                                                >
                                                    {String(spo.status || 'ordered').replace('_', ' ')}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <Link
                                                    href={`/order/purchases/spo/${spo.id}`}
                                                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                >
                                                    Receive / Return
                                                    <ArrowRight className="w-3.5 h-3.5" />
                                                </Link>
                                            </td>
                                        </tr>
                                        );
                                    })}
                                    {filteredIssuedSpos.length === 0 && (
                                        <tr>
                                            <td colSpan={10} className="py-10 text-center text-slate-400">
                                                No Supplier Purchase Orders issued yet.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </AppLayout>
    );
}
