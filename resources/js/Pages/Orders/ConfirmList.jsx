import React, { useState, useMemo, useEffect } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import GlobalTodoModal from '../../Components/Todo/GlobalTodoModal';
import {
    AlertTriangle,
    Building2,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    Filter,
    Package,
    Scale,
    Search,
    ShieldCheck,
    TrendingUp,
    Users,
    X,
    XCircle,
} from 'lucide-react';

function formatElapsedSla(hours) {
    const h = Number(hours || 0);
    if (h < 1) return '< 1h';
    if (h < 24) return `${Math.floor(h)}h`;
    const days = Math.floor(h / 24);
    const remHours = Math.floor(h % 24);
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export default function ConfirmList({
    lines = [],
    hero = {
        month_label: '',
        total_ordered_gram: 0,
        total_sale_gram: 0,
        excluded_inventory_arrived_gram: 0,
        branches: [],
    },
    responsibleConfirmers = [],
    branches = [],
    goldTypes = [],
    filters = { branch_id: '', gold_type: '', search: '' },
    activeTodo = null,
    activeTodoTask = null,
    users = [],
    todoStatuses = [],
}) {
    const currentUser = usePage().props.auth?.user ?? null;

    const [branchId, setBranchId] = useState(filters.branch_id || '');
    const [goldType, setGoldType] = useState(filters.gold_type || '');
    const [search, setSearch] = useState(filters.search || '');

    // Editable confirmed_qty per line
    const [qtyMap, setQtyMap] = useState(() => {
        const init = {};
        lines.forEach((l) => {
            init[l.id] = l.confirmed_qty ?? l.requested_qty ?? 1;
        });
        return init;
    });

    useEffect(() => {
        setQtyMap((prev) => {
            const next = { ...prev };
            lines.forEach((l) => {
                if (next[l.id] === undefined) {
                    next[l.id] = l.confirmed_qty ?? l.requested_qty ?? 1;
                }
            });
            return next;
        });
    }, [lines]);

    const [confirmingLineId, setConfirmingLineId] = useState(null);
    const PAGE_SIZE = 10;
    const [currentPage, setCurrentPage] = useState(1);

    const totalPages = Math.max(1, Math.ceil(lines.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const paginatedLines = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return lines.slice(start, start + PAGE_SIZE);
    }, [lines, safePage]);

    // Cancel line modal state (remark required)
    const [cancelTargetLine, setCancelTargetLine] = useState(null);
    const [cancelRemark, setCancelRemark] = useState('');
    const [cancelingLine, setCancelingLine] = useState(false);

    // Todo queue when a PO's last line is confirmed
    const [readyTodoQueue, setReadyTodoQueue] = useState([]);
    const [activeQueueIndex, setActiveQueueIndex] = useState(0);
    const [headerTodoOpen, setHeaderTodoOpen] = useState(false);
    const currentReadyTodo = readyTodoQueue[activeQueueIndex] || null;

    const applyFilters = (nextBranch, nextGoldType, nextSearch) => {
        setCurrentPage(1);
        router.get(
            '/order/confirms',
            {
                branch_id: nextBranch || undefined,
                gold_type: nextGoldType || undefined,
                search: nextSearch?.trim() || undefined,
            },
            { preserveState: true, preserveScroll: true, replace: true }
        );
    };

    const handleResetFilters = () => {
        setBranchId('');
        setGoldType('');
        setSearch('');
        applyFilters('', '', '');
    };

    const pageTotals = useMemo(() => {
        let totalQty = 0;
        let totalGrams = 0;
        let overdueCount = 0;
        lines.forEach((l) => {
            const q = Math.max(0, Number(qtyMap[l.id] ?? l.confirmed_qty ?? l.requested_qty ?? 0));
            totalQty += q;
            const avgW = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
            totalGrams += avgW * q;
            if (l.is_overdue) overdueCount++;
        });
        return {
            lineCount: lines.length,
            totalQty,
            totalGrams: Math.round(totalGrams * 1000) / 1000,
            overdueCount,
        };
    }, [lines, qtyMap]);

    const handleConfirmLine = async (line) => {
        const confirmedQty = Number(qtyMap[line.id] || 0);
        if (confirmedQty <= 0) {
            toast.error('Confirm Qty must be greater than 0.');
            return;
        }

        setConfirmingLineId(line.id);
        try {
            const res = await axios.post(`/order/confirms/lines/${line.id}/confirm`, {
                confirmed_qty: confirmedQty,
            });
            toast.success(res.data?.message || 'Order line confirmed.');

            const readyTodos = res.data?.ready_todos || [];
            if (readyTodos.length > 0) {
                setReadyTodoQueue(readyTodos);
                setActiveQueueIndex(0);
            } else {
                router.reload({ preserveScroll: true });
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to confirm order line.';
            toast.error(msg);
        } finally {
            setConfirmingLineId(null);
        }
    };

    const handleOpenCancelModal = (line) => {
        setCancelTargetLine(line);
        setCancelRemark('');
    };

    const handleSubmitCancelLine = async (e) => {
        e.preventDefault();
        if (!cancelTargetLine) return;
        const trimmed = cancelRemark.trim();
        if (!trimmed) {
            toast.error('Remark is required to cancel an order line.');
            return;
        }

        setCancelingLine(true);
        try {
            const res = await axios.post(`/order/confirms/lines/${cancelTargetLine.id}/cancel`, {
                cancel_reason: trimmed,
            });
            toast.success(res.data?.message || 'Order line canceled.');
            setCancelTargetLine(null);
            setCancelRemark('');

            const readyTodos = res.data?.ready_todos || [];
            if (readyTodos.length > 0) {
                setReadyTodoQueue(readyTodos);
                setActiveQueueIndex(0);
            } else {
                router.reload({ preserveScroll: true });
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to cancel order line.';
            toast.error(msg);
        } finally {
            setCancelingLine(false);
        }
    };

    const advanceOrFinishTodoQueue = () => {
        if (activeQueueIndex + 1 < readyTodoQueue.length) {
            setActiveQueueIndex((idx) => idx + 1);
        } else {
            setReadyTodoQueue([]);
            setActiveQueueIndex(0);
            router.reload({ preserveScroll: true });
        }
    };

    const hasActiveFilters = Boolean(branchId || goldType || search.trim());

    return (
        <AppLayout
            title="Order Confirm"
            fullWidth
            header={
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                        <ClipboardCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                                Order Confirm
                            </h1>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 shrink-0">
                                <Scale className="w-3 h-3" />
                                {pageTotals.totalGrams.toLocaleString()} g
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {pageTotals.lineCount} new order line(s) awaiting confirmation · Sorted by Product Name
                        </p>
                    </div>
                </div>
            }
            actions={
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <select
                        value={branchId}
                        onChange={(e) => {
                            const val = e.target.value;
                            setBranchId(val);
                            applyFilters(val, goldType, search);
                        }}
                        aria-label="Filter by branch name"
                        className="rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white min-w-[140px] max-w-[180px]"
                    >
                        <option value="">All Branches</option>
                        {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name}
                            </option>
                        ))}
                    </select>

                    <select
                        value={goldType}
                        onChange={(e) => {
                            const val = e.target.value;
                            setGoldType(val);
                            applyFilters(branchId, val, search);
                        }}
                        aria-label="Filter by gold type"
                        className="rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white min-w-[125px]"
                    >
                        <option value="">All Gold Types</option>
                        {goldTypes.map((gt) => (
                            <option key={gt} value={gt}>
                                {gt}
                            </option>
                        ))}
                    </select>

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            applyFilters(branchId, goldType, search);
                        }}
                        className="relative w-44 sm:w-52"
                    >
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search product, PO..."
                            className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                    </form>

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            title="Reset filters"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-700 transition"
                        >
                            <X className="w-3.5 h-3.5" />
                            Reset
                        </button>
                    )}

                    {activeTodo && !activeTodo.is_closed && activeTodoTask && (
                        <AppButton
                            variant="outline"
                            size="sm"
                            iconOnlyOnMobile
                            title={`Todo #${activeTodo.id}: ${activeTodo.task}`}
                            aria-label={`Todo #${activeTodo.id}`}
                            leftIcon={<ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />}
                            onClick={() => setHeaderTodoOpen(true)}
                        >
                            Todo #{activeTodo.id}
                        </AppButton>
                    )}
                </div>
            }
            footer={
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex flex-wrap items-center gap-4">
                        <span>
                            Pending Lines:{' '}
                            <strong className="text-slate-900 dark:text-white">{pageTotals.lineCount}</strong>
                        </span>
                        <span>
                            Total Confirm Qty:{' '}
                            <strong className="text-slate-900 dark:text-white">{pageTotals.totalQty} pcs</strong>
                        </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-amber-700 dark:text-amber-300">
                        <Scale className="w-4 h-4 text-amber-500" />
                        <span>Pending Queue Total:</span>
                        <span className="tabular-nums">{pageTotals.totalGrams.toLocaleString()} g</span>
                    </div>
                </div>
            }
        >
            <div className="space-y-5">
                {/* Responsible Confirmers (C&C Department) + 24h SLA Banner */}
                <div
                    className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition ${
                        pageTotals.overdueCount > 0
                            ? 'border-rose-300 dark:border-rose-800 bg-rose-50/90 dark:bg-rose-950/35'
                            : 'border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/60 dark:bg-indigo-950/25'
                    }`}
                >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                            <Users
                                className={`w-4 h-4 shrink-0 ${
                                    pageTotals.overdueCount > 0
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-indigo-600 dark:text-indigo-400'
                                }`}
                            />
                            စစ်ဆေးအတည်ပြုရန် တာဝန်ရှိသူများ -
                        </span>
                        {responsibleConfirmers.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {responsibleConfirmers.map((u) => (
                                    <span
                                        key={u.id}
                                        className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-stone-200 dark:border-slate-700 shadow-2xs"
                                    >
                                        {u.name}
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <span className="text-slate-500 dark:text-slate-400 italic">
                                No active C&amp;C users with order.confirm permission
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {pageTotals.overdueCount > 0 ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-rose-600 text-white shadow-xs animate-pulse">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {pageTotals.overdueCount} line(s) overdue (&gt; 24h SLA)
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                                <Clock className="w-3.5 h-3.5" />
                                24h Confirmation SLA · On Track
                            </span>
                        )}
                    </div>
                </div>

                {/* Compact Order vs Sale Comparison Hero Card */}
                {(() => {
                    const grandOrder = Number(hero.total_ordered_gram || 0);
                    const grandSale = Number(hero.total_sale_gram || 0);
                    const grandDiff = Math.round((grandSale - grandOrder) * 100) / 100;
                    const grandOver = grandOrder > grandSale && grandOrder > 0;
                    const grandPct = grandSale > 0 ? Math.round((grandOrder / grandSale) * 1000) / 10 : (grandOrder > 0 ? 100 : 0);

                    return (
                        <div className="max-w-3xl rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                            {/* Top Side-by-Side Comparison Header */}
                            <div className="p-4 bg-gradient-to-r from-amber-50/70 via-white to-emerald-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/80 border-b border-stone-200/80 dark:border-slate-800 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                        <Scale className="w-3.5 h-3.5 text-amber-600" />
                                        Order vs Sale Balance · {hero.month_label || 'This Month'}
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
                                            Order is <strong className={grandOver ? 'text-rose-600' : 'text-amber-700 dark:text-amber-400'}>{grandPct}%</strong> of Sale · Excl. canceled &amp; Inventory arrived
                                            {Number(hero.excluded_inventory_arrived_gram || 0) > 0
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
                                        {(hero.branches || []).length === 0 ? (
                                            <tr>
                                                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                                                    No branch data for this month yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            hero.branches.map((b) => {
                                                const isSelectedBranch = String(branchId) === String(b.branch_id);
                                                const ord = Number(b.order_gram || 0);
                                                const sale = Number(b.sale_gram || 0);
                                                const diff = Math.round((sale - ord) * 100) / 100;
                                                const isOver = ord > sale && ord > 0;
                                                const pct = sale > 0 ? Math.round((ord / sale) * 100) : (ord > 0 ? 100 : 0);

                                                return (
                                                    <tr
                                                        key={b.branch_id}
                                                        onClick={() => {
                                                            const next = isSelectedBranch ? '' : String(b.branch_id);
                                                            setBranchId(next);
                                                            applyFilters(next, goldType, search);
                                                        }}
                                                        title="Click to filter order lines by this branch"
                                                        className={`cursor-pointer transition ${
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
                                                                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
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
                                                            style={{ width: `${Math.min(100, Math.max(0, grandPct))}%` }}
                                                        />
                                                    </div>
                                                    <span
                                                        className={`text-[10px] font-extrabold tabular-nums w-9 text-right ${
                                                            grandOver ? 'text-rose-600' : 'text-slate-700 dark:text-slate-200'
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
                })()}

                {/* New Order Lines Table (Sorted by Product Name) */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                    {lines.length === 0 ? (
                        <div className="p-12 text-center space-y-2">
                            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                No pending new order lines to confirm
                            </h3>
                            <p className="text-xs text-slate-500">
                                {hasActiveFilters
                                    ? 'Try clearing your Branch or Gold Type filter.'
                                    : 'All New (Status #1) order lines have been confirmed or canceled.'}
                            </p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                    <tr>
                                        <th className="px-4 py-3 text-left font-semibold">
                                            Product (Name · Gold Type · Length)
                                        </th>
                                        <th className="px-3 py-3 text-left font-semibold">Weight Range</th>
                                        <th className="px-3 py-3 text-center font-semibold">Counter Stock</th>
                                        <th className="px-3 py-3 text-center font-semibold">Sale / Mo</th>
                                        <th className="px-3 py-3 text-left font-semibold">Branch &amp; PO</th>
                                        <th className="px-3 py-3 text-center font-semibold">Req Qty</th>
                                        <th className="px-3 py-3 text-center font-semibold">Conf Qty</th>
                                        <th className="px-3 py-3 text-right font-semibold">Est. Grams</th>
                                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {paginatedLines.map((line) => {
                                        const confQty = qtyMap[line.id] ?? line.confirmed_qty ?? line.requested_qty ?? '';
                                        const avgW =
                                            (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
                                        const estGrams =
                                            Math.round(avgW * Math.max(0, Number(confQty || 0)) * 1000) / 1000;
                                        const isConfirmingThis = confirmingLineId === line.id;
                                        const isOverdue = Boolean(line.is_overdue);
                                        const isDueSoon = !isOverdue && Number(line.hours_elapsed || 0) >= 18;

                                        return (
                                            <tr
                                                key={line.id}
                                                className={`transition ${
                                                    isOverdue
                                                        ? 'bg-rose-50/90 dark:bg-rose-950/35 hover:bg-rose-100/80 dark:hover:bg-rose-950/55 border-l-4 border-l-rose-500'
                                                        : isDueSoon
                                                          ? 'bg-amber-50/60 dark:bg-amber-950/20 hover:bg-amber-100/50 dark:hover:bg-amber-950/35 border-l-4 border-l-amber-400'
                                                          : 'hover:bg-stone-50/70 dark:hover:bg-slate-800/40'
                                                }`}
                                            >
                                                <td className="px-4 py-3">
                                                    <div className="flex items-start gap-2.5">
                                                        {line.image_path ? (
                                                            <img
                                                                src={`/storage/${line.image_path}`}
                                                                alt=""
                                                                className="w-9 h-9 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                                            />
                                                        ) : (
                                                            <div className="w-9 h-9 rounded-lg bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                                                <Package className="w-4 h-4" />
                                                            </div>
                                                        )}
                                                        <div className="min-w-0">
                                                            <div className="font-bold text-slate-900 dark:text-white leading-snug">
                                                                {line.odoo_reference && (
                                                                    <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                                        [{line.odoo_reference}]
                                                                    </span>
                                                                )}
                                                                {line.product_name}
                                                            </div>
                                                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                                                {line.gold_type && (
                                                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 font-bold text-[10px]">
                                                                        {line.gold_type}
                                                                    </span>
                                                                )}
                                                                {line.length && (
                                                                    <span className="px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/60 font-semibold text-[10px]">
                                                                        Length: {line.length}
                                                                    </span>
                                                                )}
                                                                {line.product_detail && (
                                                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                        {line.product_detail}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {line.note && (
                                                                <div className="mt-0.5 text-[11px] italic text-slate-400 truncate max-w-xs">
                                                                    Note: {line.note}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>

                                                <td className="px-3 py-3 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                                                    {line.weight_min ?? '-'} – {line.weight_max ?? '-'} g
                                                </td>

                                                <td className="px-3 py-3 text-center whitespace-nowrap">
                                                    <span className="inline-flex items-center justify-center min-w-[2.25rem] px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                                                        {line.counter_stock}
                                                    </span>
                                                </td>

                                                <td className="px-3 py-3 text-center whitespace-nowrap">
                                                    <span className="inline-flex items-center justify-center min-w-[2.25rem] px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                                        {line.sell_rate}
                                                    </span>
                                                </td>

                                                <td className="px-3 py-3 whitespace-nowrap">
                                                    <div className="font-semibold text-slate-900 dark:text-white">
                                                        {line.branch_name}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                                                        <Link
                                                            href={`/order/orders/${line.order_id}`}
                                                            className="font-bold text-indigo-600 hover:underline"
                                                        >
                                                            {line.order_number}
                                                        </Link>
                                                        {line.order_lines_total > 1 && (
                                                            <span className="text-amber-600 font-medium">
                                                                ({line.order_lines_confirmed}/{line.order_lines_total} conf)
                                                            </span>
                                                        )}
                                                    </div>
                                                    {line.hours_elapsed !== undefined && (
                                                        <div className="mt-1">
                                                            {isOverdue ? (
                                                                <span
                                                                    title={`Created: ${line.created_at_display || line.order_created_at || ''}`}
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white shadow-2xs"
                                                                >
                                                                    <AlertTriangle className="w-3 h-3" />
                                                                    Late · {formatElapsedSla(line.hours_elapsed)}
                                                                </span>
                                                            ) : isDueSoon ? (
                                                                <span
                                                                    title={`Created: ${line.created_at_display || line.order_created_at || ''}`}
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                                                                >
                                                                    <Clock className="w-3 h-3" />
                                                                    Due soon · {formatElapsedSla(line.hours_elapsed)}
                                                                </span>
                                                            ) : (
                                                                <span
                                                                    title={`Created: ${line.created_at_display || line.order_created_at || ''}`}
                                                                    className="inline-flex items-center gap-1 text-[10px] text-slate-400"
                                                                >
                                                                    <Clock className="w-3 h-3" />
                                                                    {formatElapsedSla(line.hours_elapsed)} ago
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>

                                                <td className="px-3 py-3 text-center font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                                                    {line.requested_qty}
                                                </td>

                                                <td className="px-3 py-3 text-center">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        value={confQty}
                                                        onChange={(e) =>
                                                            setQtyMap((prev) => ({
                                                                ...prev,
                                                                [line.id]: e.target.value,
                                                            }))
                                                        }
                                                        className="no-spinner w-20 rounded-lg border-2 border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/40 px-2 py-1 text-center font-bold text-indigo-900 dark:text-indigo-200"
                                                    />
                                                </td>

                                                <td className="px-3 py-3 text-right font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap tabular-nums">
                                                    {estGrams.toLocaleString()} g
                                                </td>

                                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5">
                                                        <AppButton
                                                            variant="primary"
                                                            size="sm"
                                                            disabled={
                                                                !line.can_confirm ||
                                                                Number(confQty || 0) <= 0 ||
                                                                confirmingLineId !== null
                                                            }
                                                            leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                                            onClick={() => handleConfirmLine(line)}
                                                        >
                                                            {isConfirmingThis ? 'Confirming...' : 'Confirm'}
                                                        </AppButton>
                                                        {line.can_cancel && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenCancelModal(line)}
                                                                title="Cancel this order line (remark required)"
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 transition"
                                                            >
                                                                <XCircle className="w-3.5 h-3.5" />
                                                                Cancel
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Pagination Bar (10 lines per page) */}
                    {lines.length > PAGE_SIZE && (
                        <div className="px-4 py-3 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="text-slate-600 dark:text-slate-400">
                                Showing{' '}
                                <strong className="text-slate-900 dark:text-white">
                                    {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, lines.length)}
                                </strong>{' '}
                                of <strong className="text-slate-900 dark:text-white">{lines.length}</strong> lines
                            </div>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    className="px-2.5 py-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-stone-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
                                >
                                    Prev
                                </button>
                                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                                    <button
                                        key={pageNum}
                                        type="button"
                                        onClick={() => setCurrentPage(pageNum)}
                                        className={`min-w-[28px] px-2 py-1 rounded-lg text-xs font-bold transition ${
                                            pageNum === safePage
                                                ? 'bg-indigo-600 text-white shadow-xs'
                                                : 'border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-700'
                                        }`}
                                    >
                                        {pageNum}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                    className="px-2.5 py-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-stone-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
                                >
                                    Next
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Required-Remark Cancel Line Modal */}
            {cancelTargetLine && (
                <div className="fixed inset-0 z-[1500] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
                            <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-sm">
                                <XCircle className="w-4 h-4" />
                                Cancel Order Line
                            </div>
                            <button
                                type="button"
                                onClick={() => setCancelTargetLine(null)}
                                className="p-1 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmitCancelLine} className="p-5 space-y-4">
                            <div className="rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 p-3 text-xs space-y-1">
                                <div className="font-bold text-slate-900 dark:text-white">
                                    {cancelTargetLine.odoo_reference ? `[${cancelTargetLine.odoo_reference}] ` : ''}
                                    {cancelTargetLine.product_name}
                                </div>
                                <div className="text-slate-500 dark:text-slate-400">
                                    {cancelTargetLine.order_number} · {cancelTargetLine.branch_name} · Req Qty:{' '}
                                    <strong>{cancelTargetLine.requested_qty}</strong>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                    Cancel Remark <span className="text-rose-500">*</span>
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={cancelRemark}
                                    onChange={(e) => setCancelRemark(e.target.value)}
                                    placeholder="Enter reason for canceling this line (required)..."
                                    className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                                <AppButton
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={cancelingLine}
                                    onClick={() => setCancelTargetLine(null)}
                                >
                                    Keep Line
                                </AppButton>
                                <button
                                    type="submit"
                                    disabled={cancelingLine || !cancelRemark.trim()}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition shadow-xs"
                                >
                                    <XCircle className="w-3.5 h-3.5" />
                                    {cancelingLine ? 'Canceling...' : 'Confirm Cancel'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Global Todo Right Drawer */}
            {(currentReadyTodo || (headerTodoOpen && activeTodoTask)) && (
                <GlobalTodoModal
                    task={currentReadyTodo ? currentReadyTodo.activeTodoTask : activeTodoTask}
                    activeTodo={currentReadyTodo ? currentReadyTodo.activeTodo : activeTodo}
                    isOpen={Boolean(currentReadyTodo || headerTodoOpen)}
                    onClose={() => {
                        if (currentReadyTodo) advanceOrFinishTodoQueue();
                        else setHeaderTodoOpen(false);
                    }}
                    defaultPresentation="drawer"
                    hideOpenRelatedDetail
                    users={users}
                    statuses={todoStatuses}
                    currentUser={currentUser}
                    onRuleCompleted={() => {
                        if (currentReadyTodo) advanceOrFinishTodoQueue();
                        else {
                            setHeaderTodoOpen(false);
                            router.reload({ preserveScroll: true });
                        }
                    }}
                />
            )}
        </AppLayout>
    );
}
