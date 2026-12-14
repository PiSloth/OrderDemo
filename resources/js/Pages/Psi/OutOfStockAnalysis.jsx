import React from 'react';
import { Link, router } from '@inertiajs/react';
import { AppLayout } from '../../Layouts/AppLayout';
import { AlertCircle, ArrowLeft, X } from 'lucide-react';

function severityStyle(diffDays) {
    if (diffDays === 0) {
        return {
            accent: 'border-l-4 border-l-red-500',
            badge: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
        };
    }
    if (diffDays < 3) {
        return {
            accent: 'border-l-4 border-l-amber-500',
            badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
        };
    }
    if (diffDays === 3) {
        return {
            accent: 'border-l-4 border-l-blue-500',
            badge: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
        };
    }
    return {
        accent: 'border-l-4 border-l-emerald-500',
        badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
    };
}

export default function OutOfStockAnalysis({ analysis = [], branchOptions = [], selectedBranchIds = [] }) {
    const toggleBranch = (id) => {
        const exists = selectedBranchIds.includes(id);
        const next = exists ? selectedBranchIds.filter((x) => x !== id) : [...selectedBranchIds, id];
        router.get(
            '/psi/oos',
            next.length > 0 ? { branches: next } : {},
            { preserveState: true, replace: true }
        );
    };

    const clearBranches = () => {
        router.get('/psi/oos', {}, { preserveState: true, replace: true });
    };

    return (
        <AppLayout
            title="Out of Stock Analysis"
            fullWidth
            header={
                <div className="flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-rose-500" />
                    <div>
                        <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                            ပစ္စည်းမပြတ်စေရန် စစ်ဆေးပါ
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Out of Stock analysis across branches ({analysis.length} products)
                        </p>
                    </div>
                </div>
            }
            actions={
                <Link
                    href="/psi/mainboard"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                    <ArrowLeft className="w-3.5 h-3.5" /> Mainboard
                </Link>
            }
        >
            <div className="space-y-4 pb-10">
                {/* Branch Multi-Select Pills */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">Branches:</span>
                        {branchOptions.map((b) => {
                            const active = selectedBranchIds.includes(b.id);
                            return (
                                <button
                                    key={b.id}
                                    type="button"
                                    onClick={() => toggleBranch(b.id)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                                        active
                                            ? 'bg-indigo-600 border-indigo-600 text-white'
                                            : 'bg-stone-50 dark:bg-slate-800 border-stone-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    {b.name}
                                </button>
                            );
                        })}
                        {selectedBranchIds.length > 0 && (
                            <button
                                type="button"
                                onClick={clearBranches}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                                <X className="w-3.5 h-3.5" /> Clear
                            </button>
                        )}
                    </div>

                    {/* Legend */}
                    <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300 pt-1 border-t border-stone-100 dark:border-slate-800">
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> Critical (today)</span>
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Urgent (&lt; 3 days)</span>
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Soon (3 days)</span>
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Safe (&gt; 3 days)</span>
                    </div>
                </div>

                {/* Analysis Table */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-auto max-h-[72vh]">
                    <table className="min-w-full text-sm text-left text-slate-700 dark:text-slate-200">
                        <thead className="sticky top-0 z-10 text-xs uppercase bg-stone-50/95 backdrop-blur dark:bg-slate-800/95 text-slate-600 dark:text-slate-300">
                            <tr className="divide-x divide-stone-200 dark:divide-slate-700">
                                <th className="px-4 py-3 font-semibold">Product</th>
                                <th className="px-4 py-3 font-semibold">Branch</th>
                                <th className="px-4 py-3 font-semibold text-right">Focus</th>
                                <th className="px-4 py-3 font-semibold text-right">Real Sale</th>
                                <th className="px-4 py-3 font-semibold text-right">Balance</th>
                                <th className="px-4 py-3 font-semibold text-right">Remaining to Sale</th>
                                <th className="px-4 py-3 font-semibold whitespace-nowrap">နောက်ဆုံးပို့ရမည့်ရက်</th>
                                <th className="px-4 py-3 font-semibold whitespace-nowrap">ကွာဟနေသော ရက်</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                            {analysis.length > 0 ? (
                                analysis.map((group) => {
                                    const tStyle = severityStyle(group.total.diff_days);
                                    return (
                                        <React.Fragment key={group.product_key}>
                                            {group.rows.map((row, idx) => {
                                                const st = severityStyle(row.diff_days);
                                                return (
                                                    <tr
                                                        key={`${group.product_key}-${row.branch}-${idx}`}
                                                        className={`bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800/50 ${st.accent}`}
                                                    >
                                                        {idx === 0 && (
                                                            <th
                                                                scope="row"
                                                                rowSpan={group.rows.length}
                                                                className="align-top px-4 py-4 text-teal-600 dark:text-teal-300 font-medium bg-white dark:bg-slate-900"
                                                            >
                                                                <div className="flex flex-col items-start gap-2">
                                                                    {group.image && (
                                                                        <img
                                                                            src={`/storage/${group.image}`}
                                                                            alt={group.product_key}
                                                                            className="w-28 md:w-32 rounded-lg border border-stone-200 dark:border-slate-700 object-cover"
                                                                        />
                                                                    )}
                                                                    <span className="text-xs sm:text-sm font-semibold">
                                                                        {group.product_key}
                                                                    </span>
                                                                </div>
                                                            </th>
                                                        )}
                                                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                                            {row.branch}
                                                        </td>
                                                        <td className="px-4 py-3 text-right tabular-nums">{row.focus ?? '-'}</td>
                                                        <td className="px-4 py-3 text-right tabular-nums">{row.avg_sale}</td>
                                                        <td
                                                            className={`px-4 py-3 text-right tabular-nums ${
                                                                row.balance === 0
                                                                    ? 'text-red-600 dark:text-red-400 font-bold'
                                                                    : ''
                                                            }`}
                                                        >
                                                            {row.balance}
                                                        </td>
                                                        <td className="px-4 py-3 text-right tabular-nums">{row.remaining_to_sale}</td>
                                                        <td className="px-4 py-3 whitespace-nowrap">{row.due_date}</td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${st.badge}`}>
                                                                {row.diff_days} days
                                                            </span>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            <tr className="bg-stone-50/80 dark:bg-slate-800/50 font-semibold">
                                                <td colSpan={2} className="px-4 py-2.5 text-xs uppercase tracking-wide text-slate-500">
                                                    Total
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">{group.total.focus}</td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">{group.total.sale}</td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">{group.total.stock}</td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">{group.total.remaining}</td>
                                                <td className="px-4 py-2.5 whitespace-nowrap">{group.total.due_date}</td>
                                                <td className="px-4 py-2.5 whitespace-nowrap">
                                                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${tStyle.badge}`}>
                                                        {group.total.diff_days} days
                                                    </span>
                                                </td>
                                            </tr>
                                        </React.Fragment>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={8} className="px-6 py-10 text-center text-sm text-slate-400">
                                        No data to display.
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
