import React, { useMemo, useState } from 'react';
import { Link, router } from '@inertiajs/react';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { AppFilterPopover } from '../../Components/UI/AppFilterPopover';
import {
    AlertTriangle,
    CalendarClock,
    Clock,
    Layers,
    PackageCheck,
    RefreshCw,
    Scale,
    Timer,
    X,
} from 'lucide-react';

export default function OrderAnalysis({
    analysis = {},
    filters = {},
    departments = [],
    branches = [],
}) {
    const summary = analysis.summary || {};
    const queueByState = analysis.queue_by_state || [];
    const payableByMonth = analysis.payable_by_month || [];
    const demandSupplyDiff = analysis.demand_supply_diff || [];
    const supplierErrorRates = analysis.supplier_error_rates || [];
    const stepLeadTimes = analysis.step_lead_times || [];
    const todoLeadTimes = analysis.todo_lead_times || [];
    const productMovements = analysis.product_movements || [];
    const arrivalMismatchOrders = analysis.arrival_mismatch_orders || [];
    const supplierArrivalMismatches = analysis.supplier_arrival_mismatches || [];
    const [expandedPayableMonth, setExpandedPayableMonth] = useState(null);

    const visitWithFilters = (patch) => {
        const next = { ...filters, ...patch };
        const query = {};
        Object.entries(next).forEach(([k, v]) => {
            if (v !== '' && v !== null && v !== undefined) query[k] = v;
        });
        router.get('/order/analysis', query, { preserveState: true, replace: true });
    };

    const activeFilterChips = useMemo(() => {
        const chips = [];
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
    }, [filters, departments, branches]);

    const clearAll = () => router.get('/order/analysis', {}, { preserveState: true, replace: true });

    return (
        <AppLayout
            title="Order Analysis"
            fullWidth
            header={
                <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                        Order &amp; Supply Chain Analysis
                    </h1>
                    <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Queue states, grams stuck, payable grams by month, demand vs. supply-chain diff, supplier error
                        rates, and lead times.
                    </p>
                </div>
            }
            actions={
                <>
                    <AppFilterPopover activeCount={activeFilterChips.length} onClearAll={clearAll}>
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
                                From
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
                                To
                            </label>
                            <input
                                type="date"
                                value={filters.date_to || ''}
                                onChange={(e) => visitWithFilters({ date_to: e.target.value })}
                                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                            />
                        </div>
                    </AppFilterPopover>
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Refresh"
                        aria-label="Refresh"
                        leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                        onClick={() => router.reload()}
                    >
                        Refresh
                    </AppButton>
                </>
            }
            subHeader={
                activeFilterChips.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-slate-500">Active filters:</span>
                        {activeFilterChips.map((chip) => (
                            <span
                                key={chip.key}
                                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800"
                            >
                                {chip.label}
                                <button
                                    type="button"
                                    onClick={chip.onRemove}
                                    className="rounded-full p-0.5 hover:bg-indigo-200/60"
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </span>
                        ))}
                        <button
                            type="button"
                            onClick={clearAll}
                            className="ml-1 font-medium text-slate-500 hover:text-slate-900 hover:underline"
                        >
                            Clear all
                        </button>
                    </div>
                ) : null
            }
        >
            <div className="space-y-6">

                {/* KPI Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Layers className="w-4 h-4 text-indigo-500" />
                            Active Order Queue
                        </div>
                        <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                            {summary.active_queue_count ?? 0}
                        </div>
                        <div className="text-[11px] text-slate-400">of {summary.total_orders ?? 0} total orders</div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Scale className="w-4 h-4 text-amber-500" />
                            Total Grams Stuck
                        </div>
                        <div className="mt-2 text-2xl font-bold text-amber-600">
                            {Number(summary.total_grams_stuck ?? 0).toLocaleString()} g
                        </div>
                        <div className="text-[11px] text-slate-400">excluding closed &amp; canceled orders</div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <CalendarClock className="w-4 h-4 text-sky-500" />
                            Scheduled Reorders
                        </div>
                        <div className="mt-2 text-2xl font-bold text-sky-600">
                            {summary.scheduled_reorders_count ?? 0}
                        </div>
                        <div className="text-[11px] text-slate-400">waiting 2-week activation</div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Timer className="w-4 h-4 text-emerald-500" />
                            Avg Todo Handle Time
                        </div>
                        <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                            {summary.avg_todo_handle_hours ?? 0} h
                        </div>
                        <div className="text-[11px] text-slate-400">created → closed</div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-emerald-500" />
                            Todo SLA On-Time
                        </div>
                        <div className="mt-2 text-2xl font-bold text-emerald-600">
                            {summary.todo_sla_on_time_rate ?? 100}%
                        </div>
                        <div className="text-[11px] text-slate-400">closed within due time</div>
                    </div>
                </div>

                {/* Queue by State & Payable Grams by Month */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                        <h2 className="text-sm font-bold mb-3">Order Queue &amp; Grams Stuck by State</h2>
                        <div className="space-y-2.5">
                            {queueByState.map((st) => (
                                <div
                                    key={st.status_id}
                                    className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-xs"
                                >
                                    <div>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                            {st.status_id}. {st.status_name}
                                        </span>
                                        <span className="ml-2 text-slate-500">{st.order_count} order(s)</span>
                                    </div>
                                    <span className="font-bold text-amber-600">
                                        {Number(st.grams_stuck).toLocaleString()} g
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                        <h2 className="text-sm font-bold mb-1">Estimated Arrivals &amp; Payable Grams by Month</h2>
                        <p className="text-[11px] text-slate-400 mb-3">
                            Calculated from Ordered Date + Supplier Lead Time (Days). Click a month to view arriving products.
                        </p>
                        {payableByMonth.length > 0 ? (
                            <div className="space-y-2.5">
                                {payableByMonth.map((m) => {
                                    const isExpanded = expandedPayableMonth === m.month;
                                    const items = m.items || [];
                                    return (
                                        <div
                                            key={m.month}
                                            className="rounded-xl border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/25 overflow-hidden"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => setExpandedPayableMonth(isExpanded ? null : m.month)}
                                                className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs hover:bg-indigo-100/50 dark:hover:bg-indigo-950/50 transition"
                                            >
                                                <span className="font-bold text-indigo-900 dark:text-indigo-200">
                                                    {m.month} · {m.order_count} line(s)
                                                </span>
                                                <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                                    {Number(m.payable_grams).toLocaleString()} g {isExpanded ? '▴' : '▾'}
                                                </span>
                                            </button>
                                            {isExpanded && items.length > 0 && (
                                                <div className="border-t border-indigo-100 dark:border-indigo-900/60 bg-white/80 dark:bg-slate-900/70 divide-y divide-slate-100 dark:divide-slate-800">
                                                    {items.map((item, idx) => (
                                                        <div
                                                            key={`${m.month}-${idx}`}
                                                            className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                                        >
                                                            <div className="min-w-0">
                                                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                                                    {item.odoo_reference ? `[${item.odoo_reference}] ` : ''}
                                                                    {item.product_name}
                                                                </div>
                                                                <div className="text-slate-500">
                                                                    {item.order_number} · {item.supplier_name} · Qty: {item.qty}
                                                                    {item.ordered_date && item.lead_time_days
                                                                        ? ` · ${item.ordered_date} + ${item.lead_time_days}d`
                                                                        : ''}
                                                                </div>
                                                            </div>
                                                            <div className="text-right shrink-0">
                                                                <div className="font-bold text-indigo-700 dark:text-indigo-300">
                                                                    {Number(item.grams).toLocaleString()} g
                                                                </div>
                                                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                                                    ETA: {item.expected_arrival_date}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-400">
                                No ordered items with estimated arrival dates yet. Once an order enters Ordered status,
                                its supplier lead time projects the arrival month here.
                            </p>
                        )}
                    </div>
                </div>

                {/* Demand vs Supply Chain Diff & Supplier Error Rate */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                        <h2 className="text-sm font-bold mb-3 flex items-center gap-1.5">
                            <PackageCheck className="w-4 h-4 text-indigo-500" />
                            Demand vs. Supply Chain Diff (Confirmed vs. Closed Qty)
                        </h2>
                        <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                            <thead>
                                <tr className="text-slate-500">
                                    <th className="py-2 text-left">Product</th>
                                    <th className="py-2 text-right">Confirmed</th>
                                    <th className="py-2 text-right">Closed</th>
                                    <th className="py-2 text-right">Diff</th>
                                    <th className="py-2 text-right">Fulfill %</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {demandSupplyDiff.map((row, idx) => (
                                    <tr key={idx}>
                                        <td className="py-2 font-medium">
                                            {row.odoo_reference ? `[${row.odoo_reference}] ` : ''}
                                            {row.product_name}
                                        </td>
                                        <td className="py-2 text-right">{row.confirmed_qty}</td>
                                        <td className="py-2 text-right">{row.closed_qty}</td>
                                        <td className="py-2 text-right font-bold text-rose-600">{row.diff_qty}</td>
                                        <td className="py-2 text-right">{row.fulfillment_rate}%</td>
                                    </tr>
                                ))}
                                {demandSupplyDiff.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="py-6 text-center text-slate-400">
                                            No order lines recorded yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                        <h2 className="text-sm font-bold mb-3 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-rose-500" />
                            Supplier Error Rate (Return Qty / Arrived Qty)
                        </h2>
                        <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                            <thead>
                                <tr className="text-slate-500">
                                    <th className="py-2 text-left">Supplier</th>
                                    <th className="py-2 text-right">Arrived</th>
                                    <th className="py-2 text-right">Returned</th>
                                    <th className="py-2 text-right">Error Rate</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {supplierErrorRates.map((s) => (
                                    <tr key={s.supplier_id}>
                                        <td className="py-2 font-medium">{s.supplier_name}</td>
                                        <td className="py-2 text-right">{s.total_arrived_qty}</td>
                                        <td className="py-2 text-right text-rose-600 font-semibold">
                                            {s.total_return_qty}
                                        </td>
                                        <td className="py-2 text-right font-bold">{s.error_rate_pct}%</td>
                                    </tr>
                                ))}
                                {supplierErrorRates.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="py-6 text-center text-slate-400">
                                            No supplier arrival/return data yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Step Lead Times & Todo Handle Lead Times */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                        <h2 className="text-sm font-bold mb-3">Order Lead Time per Step (Hours)</h2>
                        <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                            <thead>
                                <tr className="text-slate-500">
                                    <th className="py-2 text-left">Transition</th>
                                    <th className="py-2 text-right">Samples</th>
                                    <th className="py-2 text-right">Avg (h)</th>
                                    <th className="py-2 text-right">Median (h)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {stepLeadTimes.map((s, idx) => (
                                    <tr key={idx}>
                                        <td className="py-2 font-medium">
                                            {s.from_status_name} → {s.to_status_name}
                                        </td>
                                        <td className="py-2 text-right">{s.sample_count}</td>
                                        <td className="py-2 text-right font-bold">{s.avg_hours}h</td>
                                        <td className="py-2 text-right">{s.median_hours}h</td>
                                    </tr>
                                ))}
                                {stepLeadTimes.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="py-6 text-center text-slate-400">
                                            Not enough transition history yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                        <h2 className="text-sm font-bold mb-3">Todo Handle Lead Time &amp; SLA</h2>
                        <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                            <thead>
                                <tr className="text-slate-500">
                                    <th className="py-2 text-left">Rule / Category</th>
                                    <th className="py-2 text-right">Closed / Total</th>
                                    <th className="py-2 text-right">Avg Handle</th>
                                    <th className="py-2 text-right">SLA On-Time</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {todoLeadTimes.map((t, idx) => (
                                    <tr key={idx}>
                                        <td className="py-2 font-medium">{t.label}</td>
                                        <td className="py-2 text-right">
                                            {t.closed_tasks}/{t.total_tasks}
                                        </td>
                                        <td className="py-2 text-right font-bold">{t.avg_hours}h</td>
                                        <td className="py-2 text-right text-emerald-600 font-semibold">
                                            {t.sla_on_time_rate}%
                                        </td>
                                    </tr>
                                ))}
                                {todoLeadTimes.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="py-6 text-center text-slate-400">
                                            No Order Todos recorded yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Management Report: Forecast Arrival Date Mismatches (Supplier Ranking & PO List) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Top Suppliers by Arrival Date Mismatch */}
                    <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                        <h2 className="text-sm font-bold mb-1 flex items-center gap-1.5 text-rose-800 dark:text-rose-300">
                            <AlertTriangle className="w-4 h-4 text-rose-500" />
                            Suppliers with Most Arrival Date Mismatches
                        </h2>
                        <p className="text-[11px] text-slate-400 mb-3">
                            Ranked by late/overdue arrivals and mismatch frequency against forecast lead time.
                        </p>
                        <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                            <thead>
                                <tr className="text-slate-500">
                                    <th className="py-2 text-left">Supplier</th>
                                    <th className="py-2 text-right">Tracked</th>
                                    <th className="py-2 text-right">Late / Overdue</th>
                                    <th className="py-2 text-right">Mismatch %</th>
                                    <th className="py-2 text-right">Avg Delay</th>
                                    <th className="py-2 text-right">Max Delay</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {supplierArrivalMismatches.map((s) => (
                                    <tr key={s.supplier_id}>
                                        <td className="py-2 font-semibold text-slate-900 dark:text-white">
                                            {s.supplier_name}
                                        </td>
                                        <td className="py-2 text-right">{s.total_tracked}</td>
                                        <td className="py-2 text-right font-bold text-rose-600">{s.late_count}</td>
                                        <td className="py-2 text-right font-bold">
                                            <span
                                                className={
                                                    s.mismatch_rate > 25
                                                        ? 'text-rose-600'
                                                        : s.mismatch_rate > 0
                                                          ? 'text-amber-600'
                                                          : 'text-emerald-600'
                                                }
                                            >
                                                {s.mismatch_rate}%
                                            </span>
                                        </td>
                                        <td className="py-2 text-right font-semibold text-rose-600">
                                            {s.avg_delay_days > 0 ? `+${s.avg_delay_days}d` : '0d'}
                                        </td>
                                        <td className="py-2 text-right text-slate-600 dark:text-slate-300">
                                            {s.max_delay_days > 0 ? `+${s.max_delay_days}d` : '0d'}
                                        </td>
                                    </tr>
                                ))}
                                {supplierArrivalMismatches.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="py-6 text-center text-slate-400">
                                            No ordered/arrived supplier lead times tracked yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Forecast Arrival Date Mismatch POs */}
                    <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                        <h2 className="text-sm font-bold mb-1 flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                            <CalendarClock className="w-4 h-4 text-amber-500" />
                            Forecast Arrival Date Mismatch Purchase Orders ({arrivalMismatchOrders.length})
                        </h2>
                        <p className="text-[11px] text-slate-400 mb-3">
                            Purchase orders that arrived off-forecast or are currently overdue past expected arrival date.
                        </p>
                        <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                            <thead>
                                <tr className="text-slate-500">
                                    <th className="py-2 text-left">PO &amp; Product</th>
                                    <th className="py-2 text-left">Supplier</th>
                                    <th className="py-2 text-right">Forecast ETA</th>
                                    <th className="py-2 text-right">Actual</th>
                                    <th className="py-2 text-right">Variance</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {arrivalMismatchOrders.map((row, idx) => (
                                    <tr key={`${row.order_id}-${idx}`}>
                                        <td className="py-2">
                                            <Link
                                                href={`/order/orders/${row.order_id}`}
                                                className="font-bold text-indigo-600 hover:underline"
                                            >
                                                {row.order_number}
                                            </Link>
                                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                                                {row.odoo_reference ? `[${row.odoo_reference}] ` : ''}
                                                {row.product_name}
                                            </div>
                                        </td>
                                        <td className="py-2 font-medium text-slate-700 dark:text-slate-300">
                                            {row.supplier_name}
                                        </td>
                                        <td className="py-2 text-right whitespace-nowrap">
                                            {row.expected_arrival_date}
                                        </td>
                                        <td className="py-2 text-right whitespace-nowrap">
                                            {row.actual_arrival_date || (
                                                <span className="text-rose-600 font-semibold">Not Arrived</span>
                                            )}
                                        </td>
                                        <td className="py-2 text-right whitespace-nowrap">
                                            {row.mismatch_type === 'overdue' ? (
                                                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold text-[10px]">
                                                    Overdue +{row.variance_days}d
                                                </span>
                                            ) : row.mismatch_type === 'late' ? (
                                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold text-[10px]">
                                                    Late +{row.variance_days}d
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 font-bold text-[10px]">
                                                    Early {row.variance_days}d
                                                </span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                                {arrivalMismatchOrders.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="py-6 text-center text-emerald-600 font-medium">
                                            No forecast arrival mismatches — all tracked POs are on schedule.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Product Ordered vs Arrived Movements */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm overflow-x-auto">
                    <h2 className="text-sm font-bold mb-3">
                        Product Movements: Ordered vs. Arrived (Including Non-Order Direct Arrivals)
                    </h2>
                    <table className="min-w-full text-xs divide-y divide-slate-200 dark:divide-slate-800">
                        <thead>
                            <tr className="text-slate-500">
                                <th className="py-2 text-left">Product</th>
                                <th className="py-2 text-right">Ordered</th>
                                <th className="py-2 text-right">Order Arrived</th>
                                <th className="py-2 text-right">Direct Arrival (No Order)</th>
                                <th className="py-2 text-right">Total Arrived</th>
                                <th className="py-2 text-right">Variance</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {productMovements.map((pm) => (
                                <tr key={pm.product_id}>
                                    <td className="py-2 font-medium">
                                        {pm.odoo_reference ? `[${pm.odoo_reference}] ` : ''}
                                        {pm.product_name}
                                    </td>
                                    <td className="py-2 text-right">{pm.ordered_qty}</td>
                                    <td className="py-2 text-right">{pm.order_arrived_qty}</td>
                                    <td className="py-2 text-right text-sky-600 font-semibold">
                                        {pm.direct_arrived_qty}
                                    </td>
                                    <td className="py-2 text-right font-bold">{pm.total_arrived_qty}</td>
                                    <td
                                        className={`py-2 text-right font-bold ${
                                            pm.variance_qty < 0 ? 'text-rose-600' : 'text-emerald-600'
                                        }`}
                                    >
                                        {pm.variance_qty >= 0 ? `+${pm.variance_qty}` : pm.variance_qty}
                                    </td>
                                </tr>
                            ))}
                            {productMovements.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="py-6 text-center text-slate-400">
                                        No product movements recorded yet.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </AppLayout>
    );
}
