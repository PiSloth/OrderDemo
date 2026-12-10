import React, { useState, useMemo } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import GlobalTodoModal from '../../Components/Todo/GlobalTodoModal';
import {
    ArrowLeft,
    CheckCircle2,
    Package,
    Scale,
    ShieldCheck,
    Truck,
} from 'lucide-react';

export default function PurchaseSupplierDetail({
    supplier,
    lines = [],
    pendingLines = [],
    activeTodo = null,
    activeTodoTask = null,
    users = [],
    todoStatuses = [],
}) {
    const currentUser = usePage().props.auth?.user ?? null;

    // Selected line IDs (all checked by default)
    const [selectedIds, setSelectedIds] = useState(() => new Set(lines.map((l) => l.id)));
    // Ordered qty map keyed by line.id
    const [qtyMap, setQtyMap] = useState(() => {
        const init = {};
        lines.forEach((l) => {
            init[l.id] = l.approved_qty ?? 1;
        });
        return init;
    });
    const [spoNote, setSpoNote] = useState('');
    const [submittingGroupKey, setSubmittingGroupKey] = useState(null);

    // Queue of ready Todo Right Drawers returned after applying the Supplier PO
    const [readyTodoQueue, setReadyTodoQueue] = useState([]);
    const [activeQueueIndex, setActiveQueueIndex] = useState(0);
    const [headerTodoOpen, setHeaderTodoOpen] = useState(false);
    const currentReadyTodo = readyTodoQueue[activeQueueIndex] || null;

    const toggleSelect = (lineId) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(lineId)) next.delete(lineId);
            else next.add(lineId);
            return next;
        });
    };

    const toggleAll = () => {
        if (selectedIds.size === lines.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(lines.map((l) => l.id)));
        }
    };

    const toggleGroup = (groupLines) => {
        const allChecked = groupLines.every((l) => selectedIds.has(l.id));
        setSelectedIds((prev) => {
            const next = new Set(prev);
            groupLines.forEach((l) => {
                if (allChecked) next.delete(l.id);
                else next.add(l.id);
            });
            return next;
        });
    };

    const groupedByProduct = useMemo(() => {
        const map = new Map();
        lines.forEach((line) => {
            const key = `${line.odoo_reference || ''}::${line.product_name || 'Product'}`;
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    odoo_reference: line.odoo_reference,
                    product_name: line.product_name || 'Product',
                    image_path: line.image_path,
                    lines: [],
                });
            }
            map.get(key).lines.push(line);
        });
        return Array.from(map.values());
    }, [lines]);

    const selectedSummary = useMemo(() => {
        let count = 0;
        let totalQty = 0;
        let totalGrams = 0;
        lines.forEach((l) => {
            if (!selectedIds.has(l.id)) return;
            const q = Math.max(0, Number(qtyMap[l.id] || 0));
            if (q <= 0) return;
            count++;
            totalQty += q;
            const avgWeight = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
            totalGrams += avgWeight * q;
        });
        return { count, totalQty, totalGrams: Math.round(totalGrams * 1000) / 1000 };
    }, [lines, selectedIds, qtyMap]);

    const handleApplyGroup = async (group) => {
        const payloadLines = group.lines
            .filter((l) => selectedIds.has(l.id) && Number(qtyMap[l.id] || 0) > 0)
            .map((l) => ({
                order_line_id: l.id,
                ordered_qty: Number(qtyMap[l.id]),
            }));

        if (payloadLines.length === 0) {
            toast.error(`Select at least one order line for ${group.product_name} with Order Qty > 0.`);
            return;
        }

        setSubmittingGroupKey(group.key);
        try {
            const res = await axios.post(`/order/purchases/supplier/${supplier.id}/apply`, {
                lines: payloadLines,
                note: spoNote,
            });
            toast.success(res.data?.message || 'Supplier Purchase Order created.');

            const readyTodos = res.data?.ready_todos || [];
            if (readyTodos.length > 0) {
                setReadyTodoQueue(readyTodos);
                setActiveQueueIndex(0);
            } else {
                const partialCount = (res.data?.partially_ordered_order_ids || []).length;
                if (partialCount > 0) {
                    toast(
                        `${partialCount} branch order(s) still have remaining lines with other suppliers.`,
                        { icon: 'ℹ️' }
                    );
                }
                router.reload();
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to apply purchase order.';
            toast.error(msg);
        } finally {
            setSubmittingGroupKey(null);
        }
    };

    const advanceOrFinishTodoQueue = () => {
        if (activeQueueIndex + 1 < readyTodoQueue.length) {
            setActiveQueueIndex((idx) => idx + 1);
        } else {
            setReadyTodoQueue([]);
            setActiveQueueIndex(0);
            router.reload();
        }
    };

    return (
        <AppLayout
            title={`Purchase · ${supplier.name}`}
            fullWidth
            header={
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Back to Purchases"
                        aria-label="Back to Purchases"
                        leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                        onClick={() => router.visit('/order/purchases')}
                    >
                        Purchases
                    </AppButton>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <Truck className="w-4 h-4 text-indigo-500 shrink-0" />
                            <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                                {supplier.name}
                            </h1>
                            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 shrink-0">
                                <Scale className="w-3 h-3" />
                                {selectedSummary.totalGrams.toLocaleString()} g
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {selectedSummary.count} of {lines.length} Approved line(s) selected · {selectedSummary.totalQty} pcs
                        </p>
                    </div>
                </div>
            }
            actions={
                activeTodo && !activeTodo.is_closed && activeTodoTask ? (
                    <AppButton
                        variant="primary"
                        size="sm"
                        iconOnlyOnMobile
                        title={`Todo #${activeTodo.id}: ${activeTodo.task}`}
                        aria-label={`Todo #${activeTodo.id}`}
                        leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
                        onClick={() => setHeaderTodoOpen(true)}
                    >
                        Todo #{activeTodo.id}
                    </AppButton>
                ) : null
            }
        >
            <div className="space-y-5">
                {/* Optional SPO Note */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                        Supplier PO Note:
                    </label>
                    <input
                        type="text"
                        value={spoNote}
                        onChange={(e) => setSpoNote(e.target.value)}
                        placeholder="Optional instruction or reference note for this Supplier PO..."
                        className="flex-1 rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                </div>

                {/* Pending Qty-Variance Approval Lines (waiting on generated Todo task) */}
                {pendingLines.length > 0 && (
                    <div className="rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/25 overflow-hidden shadow-xs">
                        <div className="px-4 py-3 border-b border-amber-200/80 dark:border-amber-800/70 flex items-center justify-between gap-2">
                            <div className="text-xs font-extrabold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                                Pending Qty-Variance Todo Approval ({pendingLines.length})
                            </div>
                            <span className="text-[11px] text-amber-700 dark:text-amber-300">
                                Waiting for triggered Todo task to close
                            </span>
                        </div>
                        <div className="divide-y divide-amber-200/60 dark:divide-amber-900/50 bg-white/80 dark:bg-slate-900/60">
                            {pendingLines.map((pl) => (
                                <div
                                    key={pl.id}
                                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                                >
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Link
                                                href={
                                                    pl.todo_id
                                                        ? `/order/orders/${pl.order_id}?todo_id=${pl.todo_id}`
                                                        : `/order/orders/${pl.order_id}`
                                                }
                                                className="font-bold text-indigo-600 hover:underline"
                                            >
                                                {pl.order_number}
                                            </Link>
                                            {pl.spo_number && (
                                                <Link
                                                    href={`/order/purchases/spo/${pl.spo_id}`}
                                                    className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px] hover:underline"
                                                >
                                                    {pl.spo_number}
                                                </Link>
                                            )}
                                            <span className="font-semibold text-slate-900 dark:text-white">
                                                {pl.odoo_reference ? `[${pl.odoo_reference}] ` : ''}
                                                {pl.product_name}
                                            </span>
                                        </div>
                                        <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                                            Approved Qty: <strong>{pl.approved_qty}</strong> → Ordered Qty:{' '}
                                            <strong className="text-rose-600">{pl.ordered_qty}</strong>
                                            {pl.todo_task && (
                                                <span className="ml-2 text-amber-800 dark:text-amber-300">
                                                    · Todo #{pl.todo_id}: &ldquo;{pl.todo_task}&rdquo;
                                                    {pl.todo_assignee ? ` (${pl.todo_assignee})` : ''}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <Link
                                        href={
                                            pl.todo_id
                                                ? `/order/purchases/supplier/${supplier.id}?todo_id=${pl.todo_id}`
                                                : `/order/orders/${pl.order_id}`
                                        }
                                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 transition"
                                    >
                                        Review Pending Todo →
                                    </Link>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Approved Order Lines Grouped Separately by Product Name */}
                {lines.length === 0 ? (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2 shadow-xs">
                        <Package className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                            All Approved lines for {supplier.name} have been ordered
                        </h3>
                        <p className="text-xs text-slate-500">
                            Return to the Purchases list to inspect issued SPOs or order from other suppliers.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {groupedByProduct.map((group) => {
                            const groupAllChecked = group.lines.every((l) => selectedIds.has(l.id));
                            let groupSelectedQty = 0;
                            let groupSelectedGrams = 0;
                            group.lines.forEach((l) => {
                                if (!selectedIds.has(l.id)) return;
                                const q = Math.max(0, Number(qtyMap[l.id] || 0));
                                groupSelectedQty += q;
                                const avgW = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
                                groupSelectedGrams += avgW * q;
                            });
                            groupSelectedGrams = Math.round(groupSelectedGrams * 1000) / 1000;

                            return (
                                <div
                                    key={group.key}
                                    className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
                                >
                                    {/* Product Group Header */}
                                    <div className="px-4 py-3 bg-stone-50/90 dark:bg-slate-800/70 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <input
                                                type="checkbox"
                                                checked={groupAllChecked}
                                                onChange={() => toggleGroup(group.lines)}
                                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            {group.image_path ? (
                                                <img
                                                    src={`/storage/${group.image_path}`}
                                                    alt=""
                                                    className="w-9 h-9 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                                />
                                            ) : (
                                                <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                                                    <Package className="w-4 h-4" />
                                                </div>
                                            )}
                                            <div className="min-w-0">
                                                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                                    {group.odoo_reference && (
                                                        <span className="text-indigo-600 dark:text-indigo-400 mr-1.5">
                                                            [{group.odoo_reference}]
                                                        </span>
                                                    )}
                                                    {group.product_name}
                                                </h3>
                                                <p className="text-[11px] text-slate-500">
                                                    {group.lines.length} order line(s)
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2.5 text-xs shrink-0">
                                            <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200">
                                                {groupSelectedQty} pcs
                                            </span>
                                            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 font-bold text-amber-800 dark:text-amber-300">
                                                {groupSelectedGrams.toLocaleString()} g
                                            </span>
                                            <AppButton
                                                variant="primary"
                                                size="sm"
                                                disabled={submittingGroupKey !== null || groupSelectedQty <= 0}
                                                leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                                onClick={() => handleApplyGroup(group)}
                                            >
                                                {submittingGroupKey === group.key
                                                    ? 'Applying...'
                                                    : 'Apply (Approved → Ordered)'}
                                            </AppButton>
                                        </div>
                                    </div>

                                    {/* Lines Table for this Product */}
                                    <div className="overflow-x-auto">
                                        <table className="min-w-full divide-y divide-stone-100 dark:divide-slate-800 text-xs">
                                            <thead className="bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-stone-100 dark:border-slate-800">
                                                <tr>
                                                    <th className="px-4 py-2.5 text-left w-10"></th>
                                                    <th className="px-3 py-2.5 text-left font-semibold">Branch Order</th>
                                                    <th className="px-3 py-2.5 text-left font-semibold">Detail</th>
                                                    <th className="px-3 py-2.5 text-left font-semibold">Weight (g)</th>
                                                    <th className="px-3 py-2.5 text-center font-semibold">Lead Time</th>
                                                    <th className="px-3 py-2.5 text-center font-semibold">Approved Qty</th>
                                                    <th className="px-3 py-2.5 text-center font-semibold">Order Qty</th>
                                                    <th className="px-4 py-2.5 text-right font-semibold">Est. Grams</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                                {group.lines.map((line) => {
                                                    const isChecked = selectedIds.has(line.id);
                                                    const orderQty = qtyMap[line.id] ?? '';
                                                    const avgWeight =
                                                        (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
                                                    const estGrams =
                                                        Math.round(avgWeight * Math.max(0, Number(orderQty || 0)) * 1000) /
                                                        1000;

                                                    return (
                                                        <tr
                                                            key={line.id}
                                                            className={`transition ${
                                                                isChecked
                                                                    ? 'bg-indigo-50/20 dark:bg-indigo-950/15'
                                                                    : 'opacity-55 hover:opacity-100'
                                                            }`}
                                                        >
                                                            <td className="px-4 py-3">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isChecked}
                                                                    onChange={() => toggleSelect(line.id)}
                                                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                                />
                                                            </td>
                                                            <td className="px-3 py-3 whitespace-nowrap">
                                                                <Link
                                                                    href={`/order/orders/${line.order_id}`}
                                                                    className="font-bold text-indigo-600 hover:underline"
                                                                >
                                                                    {line.order_number}
                                                                </Link>
                                                                <div className="text-[11px] text-slate-500">
                                                                    {line.branch_name}
                                                                    {line.order_lines_total > 1 && (
                                                                        <span className="ml-1.5 text-amber-600 font-medium">
                                                                            ({line.order_lines_ordered}/
                                                                            {line.order_lines_total} ordered)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-3 text-slate-700 dark:text-slate-300 font-medium">
                                                                {line.product_detail || line.supplier_detail || '—'}
                                                            </td>
                                                            <td className="px-3 py-3 whitespace-nowrap">
                                                                {line.weight_min} – {line.weight_max} g
                                                            </td>
                                                            <td className="px-3 py-3 text-center whitespace-nowrap">
                                                                {line.lead_time_days ? (
                                                                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px]">
                                                                        {line.lead_time_days}d
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-slate-400">—</span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                                                                {line.approved_qty}
                                                            </td>
                                                            <td className="px-3 py-3 text-center">
                                                                <input
                                                                    type="number"
                                                                    min={1}
                                                                    disabled={!isChecked}
                                                                    value={orderQty}
                                                                    onChange={(e) =>
                                                                        setQtyMap((prev) => ({
                                                                            ...prev,
                                                                            [line.id]: e.target.value,
                                                                        }))
                                                                    }
                                                                    className={`no-spinner w-20 rounded-lg border-2 px-2 py-1 text-center font-bold disabled:opacity-40 ${
                                                                        isChecked &&
                                                                        Number(orderQty) > 0 &&
                                                                        Number(orderQty) !== Number(line.approved_qty)
                                                                            ? 'border-amber-400 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                                                                            : 'border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200'
                                                                    }`}
                                                                />
                                                                {isChecked &&
                                                                    Number(orderQty) > 0 &&
                                                                    Number(orderQty) !== Number(line.approved_qty) && (
                                                                        <div
                                                                            className={`mt-1 text-[10px] font-semibold whitespace-nowrap ${
                                                                                Number(orderQty) >
                                                                                Number(line.approved_qty)
                                                                                    ? 'text-rose-600 dark:text-rose-400'
                                                                                    : 'text-amber-600 dark:text-amber-400'
                                                                            }`}
                                                                        >
                                                                            {Number(orderQty) >
                                                                            Number(line.approved_qty)
                                                                                ? `Over +${Number(orderQty) - Number(line.approved_qty)} (triggers rule)`
                                                                                : `Under -${Number(line.approved_qty) - Number(orderQty)} (quota / rule)`}
                                                                        </div>
                                                                    )}
                                                            </td>
                                                            <td className="px-4 py-3 text-right font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                                                {estGrams.toLocaleString()} g
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Global Todo Right Drawer triggered from ?todo_id= header button or after applying purchase */}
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
                            router.reload();
                        }
                    }}
                />
            )}
        </AppLayout>
    );
}
