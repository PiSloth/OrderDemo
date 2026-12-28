import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Building2, Scale, TrendingUp, X } from 'lucide-react';

export default function OrderSaleBalanceCard({
    hero = {
        month_label: '',
        total_ordered_gram: 0,
        total_sale_gram: 0,
        excluded_inventory_arrived_gram: 0,
        branches: [],
    },
    activeBranchId = '',
    activeBranchName = '',
    onSelectBranch = null,
}) {
    const grandOrder = Number(hero?.total_ordered_gram || 0);
    const grandSale = Number(hero?.total_sale_gram || 0);
    const grandDiff = Math.round((grandSale - grandOrder) * 100) / 100;
    const grandOver = grandOrder > grandSale && grandOrder > 0;
    const grandPct =
        grandSale > 0
            ? Math.round((grandOrder / grandSale) * 1000) / 10
            : grandOrder > 0
              ? 100
              : 0;

    return (
        <div className="max-w-3xl rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            {/* Top Side-by-Side Comparison Header */}
            <div className="p-4 bg-gradient-to-r from-amber-50/70 via-white to-emerald-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/80 border-b border-stone-200/80 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        <Scale className="w-3.5 h-3.5 text-amber-600" />
                        Order vs Sale Balance · {hero?.month_label || 'This Month'}
                    </div>
                    <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                            grandOver
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        }`}
                    >
                        {grandOver ? 'Over Sale:' : 'Remaining Balance:'}{' '}
                        {grandDiff >= 0 ? '+' : ''}
                        {grandDiff.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                    </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25 px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                            All Ordered Gram
                        </div>
                        <div className="mt-0.5 text-xl sm:text-2xl font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
                            {grandOrder.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">g</span>
                        </div>
                    </div>

                    <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-3.5 py-2.5 text-right">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 inline-flex items-center justify-end gap-1">
                            <TrendingUp className="w-3 h-3" />
                            All Sale Gram
                        </div>
                        <div className="mt-0.5 text-xl sm:text-2xl font-extrabold text-emerald-900 dark:text-emerald-200 tabular-nums">
                            {grandSale.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">g</span>
                        </div>
                    </div>
                </div>

                {/* Visual Balance Progress Bar */}
                <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-emerald-100 dark:bg-slate-800 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all ${
                                grandOver ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, grandPct))}%` }}
                        />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                        <span>
                            Order is{' '}
                            <strong
                                className={
                                    grandOver ? 'text-rose-600' : 'text-amber-700 dark:text-amber-400'
                                }
                            >
                                {grandPct}%
                            </strong>{' '}
                            of Sale · Excl. canceled &amp; Inventory arrived
                            {Number(hero?.excluded_inventory_arrived_gram || 0) > 0
                                ? ` (${Number(hero.excluded_inventory_arrived_gram).toLocaleString()} g)`
                                : ''}
                        </span>
                        <span>Sale = Gold + 18K + Pandora</span>
                    </div>
                </div>
            </div>

            {/* Compact Per-Branch Comparison Table + Grand Total Row */}
            <div className="overflow-x-auto">
                <table className="w-full divide-y divide-stone-200/80 dark:divide-slate-800 text-xs">
                    <thead className="bg-stone-100/80 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                        <tr>
                            <th className="px-3 py-2 text-left font-semibold">
                                <span className="inline-flex items-center gap-1">
                                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                                    Branch
                                </span>
                            </th>
                            <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                Order (g)
                            </th>
                            <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                Sale (g)
                            </th>
                            <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                Balance
                            </th>
                            <th className="px-3 py-2 text-left font-semibold w-36">
                                Order / Sale
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800/80">
                        {(hero?.branches || []).length === 0 ? (
                            <tr>
                                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                                    No branch data for this month yet.
                                </td>
                            </tr>
                        ) : (
                            hero.branches.map((b) => {
                                const isSelectedBranch =
                                    (activeBranchId !== '' && String(activeBranchId) === String(b.branch_id)) ||
                                    (activeBranchName !== '' &&
                                        String(activeBranchName).toLowerCase() ===
                                            String(b.branch_name || '').toLowerCase());
                                const ord = Number(b.order_gram || 0);
                                const sale = Number(b.sale_gram || 0);
                                const diff = Math.round((sale - ord) * 100) / 100;
                                const isOver = ord > sale && ord > 0;
                                const pct =
                                    sale > 0 ? Math.round((ord / sale) * 100) : ord > 0 ? 100 : 0;

                                return (
                                    <tr
                                        key={b.branch_id}
                                        onClick={() => onSelectBranch?.(b)}
                                        title={
                                            onSelectBranch
                                                ? 'Click to filter order lines by this branch'
                                                : undefined
                                        }
                                        className={`${onSelectBranch ? 'cursor-pointer' : ''} transition ${
                                            isSelectedBranch
                                                ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                                                : isOver
                                                  ? 'bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/80 dark:hover:bg-rose-950/30'
                                                  : 'hover:bg-stone-50 dark:hover:bg-slate-800/40'
                                        }`}
                                    >
                                        <td className="px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                            <span className="inline-flex items-center gap-1.5">
                                                {b.branch_name}
                                                {isSelectedBranch && (
                                                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                                        Filtered
                                                    </span>
                                                )}
                                            </span>
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-bold text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap">
                                            {ord.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                                            {sale.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                                        </td>
                                        <td
                                            className={`px-3 py-1.5 text-right font-bold tabular-nums whitespace-nowrap ${
                                                isOver
                                                    ? 'text-rose-600 dark:text-rose-400'
                                                    : diff > 0
                                                      ? 'text-emerald-600 dark:text-emerald-400'
                                                      : 'text-slate-400'
                                            }`}
                                        >
                                            {diff > 0 ? '+' : ''}
                                            {diff.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                                        </td>
                                        <td className="px-3 py-1.5">
                                            <div className="flex items-center gap-2">
                                                <div className="flex-1 h-1.5 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full ${
                                                            isOver ? 'bg-rose-500' : 'bg-amber-500'
                                                        }`}
                                                        style={{
                                                            width: `${Math.min(100, Math.max(0, pct))}%`,
                                                        }}
                                                    />
                                                </div>
                                                <span
                                                    className={`text-[10px] font-bold tabular-nums w-9 text-right ${
                                                        isOver
                                                            ? 'text-rose-600 dark:text-rose-400'
                                                            : 'text-slate-500 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {sale > 0 ? `${pct}%` : ord > 0 ? 'Over' : '0%'}
                                                </span>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                    <tfoot className="bg-stone-100/90 dark:bg-slate-800/80 border-t-2 border-stone-300 dark:border-slate-700">
                        <tr>
                            <td className="px-3 py-2 font-extrabold text-slate-900 dark:text-white whitespace-nowrap">
                                Grand Total
                            </td>
                            <td className="px-3 py-2 text-right font-extrabold text-amber-800 dark:text-amber-300 tabular-nums whitespace-nowrap">
                                {grandOrder.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                            </td>
                            <td className="px-3 py-2 text-right font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                                {grandSale.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                            </td>
                            <td
                                className={`px-3 py-2 text-right font-extrabold tabular-nums whitespace-nowrap ${
                                    grandOver
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                            >
                                {grandDiff > 0 ? '+' : ''}
                                {grandDiff.toLocaleString(undefined, { maximumFractionDigits: 2 })} g
                            </td>
                            <td className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 h-2 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${
                                                grandOver ? 'bg-rose-500' : 'bg-amber-500'
                                            }`}
                                            style={{
                                                width: `${Math.min(100, Math.max(0, grandPct))}%`,
                                            }}
                                        />
                                    </div>
                                    <span
                                        className={`text-[10px] font-extrabold tabular-nums w-9 text-right ${
                                            grandOver
                                                ? 'text-rose-600'
                                                : 'text-slate-700 dark:text-slate-200'
                                        }`}
                                    >
                                        {grandPct}%
                                    </span>
                                </div>
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );
}

export function OrderSaleBalanceModal({
    isOpen,
    onClose,
    hero,
    activeBranchId = '',
    activeBranchName = '',
    onSelectBranch = null,
}) {
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
        <div
            onClick={onClose}
            className="fixed inset-0 z-[1500] flex items-center justify-center p-4 bg-slate-900/45 dark:bg-black/60 backdrop-blur-xs"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl"
            >
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Order vs Sale Balance"
                    className="absolute top-3 right-3 z-10 p-1.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-700 transition shadow-xs"
                >
                    <X className="w-4 h-4" />
                </button>
                <OrderSaleBalanceCard
                    hero={hero}
                    activeBranchId={activeBranchId}
                    activeBranchName={activeBranchName}
                    onSelectBranch={(b) => {
                        onSelectBranch?.(b);
                        onClose?.();
                    }}
                />
            </div>
        </div>,
        document.body
    );
}
