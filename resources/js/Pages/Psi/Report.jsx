import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, router } from '@inertiajs/react';
import { AppLayout } from '../../Layouts/AppLayout';
import { ArrowLeft, BookOpen, Search, X } from 'lucide-react';

function fmt(val, decimals = 0) {
    const n = Number(val ?? 0);
    return Number.isFinite(n)
        ? n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
        : '0';
}

export default function Report({ periodDays = 30, since = '', trendProducts = [] }) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [manualOpen, setManualOpen] = useState(false);

    useEffect(() => {
        if (!manualOpen) return;
        const onKey = (e) => e.key === 'Escape' && setManualOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [manualOpen]);

    const filteredProducts = useMemo(() => {
        const q = search.trim().toLowerCase();
        return trendProducts.filter((p) => {
            if (q && !String(p.product_name || '').toLowerCase().includes(q)) return false;
            if (statusFilter !== 'all' && p.status !== statusFilter) return false;
            return true;
        });
    }, [trendProducts, search, statusFilter]);

    const grandTotal = useMemo(() => {
        const totalInventory = filteredProducts.reduce((s, p) => s + Number(p.total_inventory || 0), 0);
        const totalMinFocus = filteredProducts.reduce((s, p) => s + Number(p.total_min_with_focus || 0), 0);
        const totalMinReal = filteredProducts.reduce((s, p) => s + Number(p.total_min_with_real || 0), 0);
        const totalRealAvg = filteredProducts.reduce((s, p) => s + Number(p.total_real_avg_per_day || 0), 0);
        const minDiffQty = filteredProducts.reduce((s, p) => s + Number(p.min_diff_qty || 0), 0);
        const overUnder = filteredProducts.reduce((s, p) => s + Number(p.over_under_vs_min_focus || 0), 0);

        const branchLines = filteredProducts.flatMap((p) => p.branches || []);
        const totalLines = branchLines.length;
        const redLines = branchLines.filter((b) => Number(b.inventory_balance || 0) <= Number(b.base_min_focus || 0)).length;
        const greenLines = Math.max(0, totalLines - redLines);

        return {
            productCount: filteredProducts.length,
            totalInventory,
            totalMinFocus,
            totalMinReal,
            totalRealAvg,
            minDiffQty,
            minDiffPercent: totalMinReal > 0 ? (minDiffQty / totalMinReal) * 100 : null,
            overUnder,
            totalLines,
            greenLines,
            redLines,
            fulfillPercent: totalLines > 0 ? (greenLines / totalLines) * 100 : null,
            failPercent: totalLines > 0 ? (redLines / totalLines) * 100 : null,
        };
    }, [filteredProducts]);

    return (
        <AppLayout
            title="PSI Branch Analytics Report"
            fullWidth
            header={
                <div>
                    <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                        Branch Analytics Report
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        Real sales period: {since} to today ({periodDays} days)
                    </p>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setManualOpen(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-50"
                    >
                        <BookOpen className="w-3.5 h-3.5" /> Manual
                    </button>
                    <Link
                        href="/psi/mainboard"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" /> Mainboard
                    </Link>
                </div>
            }
        >
            <div className="space-y-5 pb-10">
                {/* Filter Bar */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs flex flex-wrap items-end gap-3">
                    <div className="w-full sm:w-64">
                        <label className="block text-xs font-medium text-slate-500 mb-1">Search Product</label>
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search product name..."
                                className="w-full h-9 pl-8 pr-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                            />
                        </div>
                    </div>
                    <div className="w-full sm:w-48">
                        <label className="block text-xs font-medium text-slate-500 mb-1">Filter Status</label>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        >
                            <option value="all">All</option>
                            <option value="OVER">Over</option>
                            <option value="SHORT">Short</option>
                            <option value="OUT">Out</option>
                            <option value="NO SALES">No Sales</option>
                            <option value="OK">OK</option>
                        </select>
                    </div>
                </div>

                {/* Grand Total KPI Grid */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white mb-3">
                        Grand Total <span className="text-xs font-normal text-slate-500">({grandTotal.productCount} products)</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Total Stock</div>
                            <div className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fmt(grandTotal.totalInventory)}</div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Min (Focus)</div>
                            <div className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fmt(grandTotal.totalMinFocus)}</div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Min (Real)</div>
                            <div className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fmt(grandTotal.totalMinReal)}</div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Diff Qty</div>
                            <div className={`font-bold tabular-nums mt-0.5 ${grandTotal.minDiffQty >= 0 ? 'text-amber-700 dark:text-amber-400' : 'text-blue-700 dark:text-blue-400'}`}>
                                {fmt(grandTotal.minDiffQty)}
                                {grandTotal.minDiffPercent !== null && (
                                    <span className="ml-1 text-[10px] font-normal text-slate-500">({fmt(grandTotal.minDiffPercent, 1)}%)</span>
                                )}
                            </div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Real Avg/Day</div>
                            <div className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fmt(grandTotal.totalRealAvg, 2)}</div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Over/Under vs Min(Focus)</div>
                            <div className={`font-bold tabular-nums mt-0.5 ${grandTotal.overUnder >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                                {fmt(grandTotal.overUnder)}
                            </div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Healthy Branch</div>
                            <div className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                                {fmt(grandTotal.greenLines)} <span className="text-[10px] font-normal text-slate-500">/ {fmt(grandTotal.totalLines)}</span>
                            </div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Below Safety Stock</div>
                            <div className="font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
                                {fmt(grandTotal.redLines)} <span className="text-[10px] font-normal text-slate-500">/ {fmt(grandTotal.totalLines)}</span>
                            </div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Healthy %</div>
                            <div className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                                {grandTotal.fulfillPercent !== null ? `${fmt(grandTotal.fulfillPercent, 1)}%` : '-'}
                            </div>
                        </div>
                        <div className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800">
                            <div className="text-slate-500">Shortage %</div>
                            <div className="font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
                                {grandTotal.failPercent !== null ? `${fmt(grandTotal.failPercent, 1)}%` : '-'}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Product Accordion List */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs space-y-3">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">Branch Stock Healthy Condition</h2>

                    {filteredProducts.length > 0 ? (
                        filteredProducts.map((p) => {
                            const stockIsGreen = Number(p.total_inventory || 0) > Number(p.total_base_min_focus || 0);
                            const branches = p.branches || [];
                            const greenBranches = branches.filter((b) => Number(b.inventory_balance || 0) > Number(b.base_min_focus || 0));
                            const redBranches = branches.filter((b) => Number(b.inventory_balance || 0) <= Number(b.base_min_focus || 0));
                            const redNames = [...new Set(redBranches.map((b) => b.branch_name).filter(Boolean))].join(', ');
                            const overUnderBig = Number(p.over_under_vs_min_focus || 0) > Number(p.total_real_avg_per_day || 0);

                            return (
                                <details key={p.psi_product_id} className="rounded-xl border border-stone-200 dark:border-slate-700 p-3.5 bg-white dark:bg-slate-900">
                                    <summary className="flex items-center gap-3.5 cursor-pointer list-none">
                                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-stone-100 dark:bg-slate-800 shrink-0">
                                            {p.photo && <img src={`/storage/${p.photo}`} alt={p.product_name} className="w-full h-full object-cover" />}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-sm text-slate-900 dark:text-white">
                                                {p.product_name} <span className="ml-1.5 text-xs font-normal text-slate-500">{p.weight}</span>
                                            </div>
                                            <div className="mt-0.5 text-xs">
                                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">Green: {greenBranches.length}</span>
                                                <span className="ml-2 font-semibold text-rose-700 dark:text-rose-400">Red: {redBranches.length}</span>
                                                {redBranches.length > 0 && redNames && (
                                                    <span className="ml-2 text-slate-500">Red branches: {redNames}</span>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-2 text-xs">
                                                <div className={`px-2.5 py-1.5 rounded-lg ${stockIsGreen ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-rose-50 dark:bg-rose-950/40'}`}>
                                                    <div className="text-slate-500">Total Stock {stockIsGreen ? '🙂' : '😢'}</div>
                                                    <div className="font-semibold tabular-nums">{fmt(p.total_inventory)}</div>
                                                </div>
                                                <div className="px-2.5 py-1.5 rounded-lg bg-stone-50 dark:bg-slate-800">
                                                    <div className="text-slate-500">Min (Focus)</div>
                                                    <div className="font-semibold tabular-nums">{fmt(p.total_min_with_focus)}</div>
                                                </div>
                                                <div className="px-2.5 py-1.5 rounded-lg bg-stone-50 dark:bg-slate-800">
                                                    <div className="text-slate-500">Min (Real)</div>
                                                    <div className="font-semibold tabular-nums">{fmt(p.total_min_with_real)}</div>
                                                </div>
                                                <div className="px-2.5 py-1.5 rounded-lg bg-stone-50 dark:bg-slate-800">
                                                    <div className="text-slate-500">Diff Qty</div>
                                                    <div className={`font-semibold tabular-nums ${p.min_diff_qty >= 0 ? 'text-amber-700' : 'text-blue-700'}`}>
                                                        {fmt(p.min_diff_qty)}
                                                        {p.min_diff_percent !== null && (
                                                            <span className="ml-1 text-[10px] text-slate-500">({fmt(p.min_diff_percent, 1)}%)</span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className={`px-2.5 py-1.5 rounded-lg ${overUnderBig ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-rose-50 dark:bg-rose-950/40'}`}>
                                                    <div className="text-slate-500">Over/Under {overUnderBig ? '🙂' : '😢'}</div>
                                                    <div className={`font-semibold tabular-nums ${p.over_under_vs_min_focus >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                        {fmt(p.over_under_vs_min_focus)}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </summary>

                                    <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-700">
                                        <table className="w-full text-xs text-left text-slate-700 dark:text-slate-200">
                                            <thead className="uppercase bg-stone-50 dark:bg-slate-800 text-slate-500">
                                                <tr>
                                                    <th className="px-3 py-2">Branch</th>
                                                    <th className="px-3 py-2">Condition</th>
                                                    <th className="px-3 py-2 text-right">Stock</th>
                                                    <th className="px-3 py-2 text-right">Min(Focus)</th>
                                                    <th className="px-3 py-2 text-right">Min(Real)</th>
                                                    <th className="px-3 py-2 text-right">Focus/Day</th>
                                                    <th className="px-3 py-2 text-right">Real Avg/Day</th>
                                                    <th className="px-3 py-2 text-right">Diff Qty</th>
                                                    <th className="px-3 py-2 text-right">Over/Under</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                                {branches.map((b) => {
                                                    const rowGreen = Number(b.inventory_balance || 0) > Number(b.base_min_focus || 0);
                                                    const condCls =
                                                        b.condition === 'OUT'
                                                            ? 'text-red-600'
                                                            : b.condition === 'SHORT'
                                                              ? 'text-amber-700'
                                                              : b.condition === 'OVER'
                                                                ? 'text-emerald-700'
                                                                : 'text-slate-500';
                                                    return (
                                                        <tr
                                                            key={`${p.psi_product_id}-${b.branch_id}`}
                                                            onClick={() => router.visit(`/psi/product/price?prod=${p.psi_product_id}&bch=${b.branch_id}`)}
                                                            className={`cursor-pointer hover:opacity-90 ${rowGreen ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : 'bg-rose-50/70 dark:bg-rose-950/30'}`}
                                                        >
                                                            <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{b.branch_name}</td>
                                                            <td className={`px-3 py-2 font-bold ${condCls}`}>{b.condition}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">{fmt(b.inventory_balance)}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">{fmt(b.min_with_focus)}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">{fmt(b.min_with_real)}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">{fmt(b.focus_qty, 2)}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">{fmt(b.real_avg_per_day, 2)}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">
                                                                {fmt(b.min_diff_qty)}
                                                                {b.min_diff_percent !== null && ` (${fmt(b.min_diff_percent, 1)}%)`}
                                                            </td>
                                                            <td className={`px-3 py-2 text-right tabular-nums font-semibold ${b.min_gap_qty >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                                {fmt(b.min_gap_qty)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </details>
                            );
                        })
                    ) : (
                        <div className="py-8 text-center text-sm text-slate-400">No trend data found.</div>
                    )}
                </div>
            </div>

            {manualOpen &&
                createPortal(
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={() => setManualOpen(false)} />
                        <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 dark:border-slate-800">
                                <h3 className="text-base font-semibold text-slate-900 dark:text-white">Manual (မြန်မာ)</h3>
                                <button type="button" onClick={() => setManualOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="p-5 space-y-3 text-sm text-slate-700 dark:text-slate-200">
                                <div className="font-semibold">အဓိပ္ပါယ် (Conditions)</div>
                                <div className="space-y-1 text-xs leading-relaxed">
                                    <div>1) <b>Min (Focus)</b> = (Deliver Day + Safety Day) × Focus Qty + Display Qty</div>
                                    <div>2) <b>Min (Real)</b> = (Deliver Day + Safety Day) × Real Avg/Day + Display Qty</div>
                                    <div>3) <b>Diff Qty</b> = Min (Focus) − Min (Real)</div>
                                    <div>4) <b>Diff %</b> = Diff Qty ÷ Min (Real) × 100 (Min(Real)=0 ဖြစ်ရင် % မပြ)</div>
                                    <div>5) <b>Over/Under vs Min(Focus)</b> = Stock − Min (Focus)</div>
                                </div>
                                <div className="font-semibold pt-2">အရောင်/Emoji အဓိပ္ပါယ်</div>
                                <div className="space-y-1 text-xs leading-relaxed">
                                    <div><b>Min (Focus)</b> အနီ/အစိမ်း (🙂/😢): Deliver Day ပါလား/မပါလား ကို ပြ</div>
                                    <div><b>Over/Under</b> အနီ/အစိမ်း (🙂/😢): (Stock − Min(Focus)) က Real Avg/Day ထက် ကြီးလား/မကြီးလား</div>
                                </div>
                                <div className="text-xs text-slate-500 pt-2">
                                    မှတ်ချက်: Real Avg/Day ကို {periodDays} ရက်အတွင်း Real Sale မှာ အခြေခံတွက်ချက်ထားပါတယ်။
                                </div>
                            </div>
                            <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 flex justify-end">
                                <button type="button" onClick={() => setManualOpen(false)} className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold">
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </AppLayout>
    );
}
