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
    FileCheck2,
    FileText,
    Package,
    RotateCcw,
    ShieldCheck,
    Truck,
} from 'lucide-react';

export default function PurchaseSpoDetail({
    spo,
    lines = [],
    activeTodo = null,
    activeTodoTask = null,
    users = [],
    todoStatuses = [],
}) {
    const currentUser = usePage().props.auth?.user ?? null;

    // Editable arrived_qty and return_qty keyed by line.id
    const [receiveMap, setReceiveMap] = useState(() => {
        const init = {};
        lines.forEach((l) => {
            init[l.id] = {
                arrived_qty: l.arrived_qty ?? 0,
                return_qty: l.return_qty ?? 0,
            };
        });
        return init;
    });
    const [remark, setRemark] = useState('');
    const [submittingGroupKey, setSubmittingGroupKey] = useState(null);

    // Queue of ready Todo Right Drawers (Ordered -> Arrived)
    const [readyTodoQueue, setReadyTodoQueue] = useState([]);
    const [activeQueueIndex, setActiveQueueIndex] = useState(0);
    const [headerTodoOpen, setHeaderTodoOpen] = useState(false);
    const currentReadyTodo = readyTodoQueue[activeQueueIndex] || null;

    const updateLineField = (lineId, field, value) => {
        setReceiveMap((prev) => {
            const cur = prev[lineId] || { arrived_qty: 0, return_qty: 0 };
            if (field === 'arrived_qty') {
                const nextArrived = value === '' ? '' : Math.max(0, Number(value));
                const nextReturn =
                    nextArrived !== '' && Number(cur.return_qty || 0) > nextArrived
                        ? nextArrived
                        : cur.return_qty;
                return {
                    ...prev,
                    [lineId]: { arrived_qty: nextArrived, return_qty: nextReturn },
                };
            }
            if (field === 'return_qty') {
                const maxAllowed = Math.max(0, Number(cur.arrived_qty || 0));
                const nextReturn = value === '' ? '' : Math.min(maxAllowed, Math.max(0, Number(value)));
                return {
                    ...prev,
                    [lineId]: { ...cur, return_qty: nextReturn },
                };
            }
            return {
                ...prev,
                [lineId]: { ...cur, [field]: value },
            };
        });
    };

    const hasPendingTodoLines = useMemo(
        () => lines.some((l) => l.line_status === 'pending_approval'),
        [lines]
    );

    const hasInvalidReturnQty = useMemo(
        () =>
            lines.some((l) => {
                const entry = receiveMap[l.id] || { arrived_qty: 0, return_qty: 0 };
                return Number(entry.return_qty || 0) > Number(entry.arrived_qty || 0);
            }),
        [lines, receiveMap]
    );

    const fillAllOrderedAsArrived = () => {
        const next = {};
        lines.forEach((l) => {
            next[l.id] = {
                arrived_qty: l.ordered_qty,
                return_qty: receiveMap[l.id]?.return_qty ?? l.return_qty ?? 0,
            };
        });
        setReceiveMap(next);
    };

    const totals = useMemo(() => {
        let ordered = 0;
        let arrived = 0;
        let returned = 0;
        lines.forEach((l) => {
            ordered += Number(l.ordered_qty || 0);
            arrived += Math.max(0, Number(receiveMap[l.id]?.arrived_qty || 0));
            returned += Math.max(0, Number(receiveMap[l.id]?.return_qty || 0));
        });
        return { ordered, arrived, returned, remaining: Math.max(0, ordered - arrived) };
    }, [lines, receiveMap]);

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

    const handleReceiveGroup = async (group) => {
        const groupHasPending = group.lines.some((l) => l.line_status === 'pending_approval');
        if (groupHasPending) {
            toast.error('Please resolve the Pending Todo approval before recording arrival.');
            return;
        }
        const groupInvalidReturn = group.lines.some((l) => {
            const entry = receiveMap[l.id] || { arrived_qty: 0, return_qty: 0 };
            return Number(entry.return_qty || 0) > Number(entry.arrived_qty || 0);
        });
        if (groupInvalidReturn) {
            toast.error('Return Qty cannot be greater than Arrived Qty.');
            return;
        }

        const payloadLines = group.lines.map((l) => ({
            order_line_id: l.id,
            arrived_qty: Math.max(0, Number(receiveMap[l.id]?.arrived_qty || 0)),
            return_qty: Math.max(0, Number(receiveMap[l.id]?.return_qty || 0)),
        }));

        setSubmittingGroupKey(group.key);
        try {
            const res = await axios.post(`/order/purchases/spo/${spo.id}/receive`, {
                lines: payloadLines,
                remark,
            });
            toast.success(res.data?.message || 'Arrival / return updated.');

            const readyTodos = res.data?.ready_todos || [];
            if (readyTodos.length > 0) {
                setReadyTodoQueue(readyTodos);
                setActiveQueueIndex(0);
            } else {
                const partialCount = (res.data?.partially_arrived_order_ids || []).length;
                if (partialCount > 0) {
                    toast(
                        `${partialCount} branch order(s) still waiting on lines from other suppliers.`,
                        { icon: 'ℹ️' }
                    );
                }
                router.reload();
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to update arrival / return.';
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
            title={`${spo.spo_number} · Receive`}
            fullWidth
            header={
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Back to Arrivals"
                        aria-label="Back to Arrivals"
                        leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                        onClick={() => router.visit('/order/arrivals?tab=issued')}
                    >
                        Arrivals
                    </AppButton>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <FileCheck2 className="w-4 h-4 text-indigo-500 shrink-0" />
                            <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                                {spo.spo_number}
                            </h1>
                            <span
                                className={`hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize shrink-0 ${
                                    spo.status === 'arrived'
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : spo.status === 'partial_arrived'
                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                          : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                }`}
                            >
                                {String(spo.status || 'ordered').replace('_', ' ')}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            Supplier: <strong>{spo.supplier?.name || '-'}</strong>
                            {spo.expected_arrival_date ? ` · ETA: ${spo.expected_arrival_date}` : ''}
                            {` · Ordered: ${totals.ordered} · Arrived: ${totals.arrived} · Returned: ${totals.returned}`}
                        </p>
                    </div>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    {activeTodo && !activeTodo.is_closed && activeTodoTask && (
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
                    )}
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="View A4 Order Slip"
                        aria-label="View A4 Order Slip"
                        leftIcon={<FileText className="w-3.5 h-3.5" />}
                        onClick={() => router.visit(`/order/arrivals/spo/${spo.id}/slip`)}
                    >
                        Order Slip
                    </AppButton>
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        disabled={hasPendingTodoLines}
                        title="Fill All Arrived"
                        aria-label="Fill All Arrived"
                        leftIcon={<Truck className="w-3.5 h-3.5" />}
                        onClick={fillAllOrderedAsArrived}
                    >
                        Mark All Arrived
                    </AppButton>
                </div>
            }
        >
            <div className="space-y-5">
                {hasPendingTodoLines && (
                    <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                        <span>
                            <strong>Pending Todo Approval:</strong> One or more lines in this SPO have a quantity
                            variance waiting for Todo approval. Resolve the pending Todo before recording arrival.
                        </span>
                        <Link
                            href={`/order/orders/${lines.find((l) => l.line_status === 'pending_approval')?.order_id}`}
                            className="font-bold text-indigo-700 dark:text-indigo-300 hover:underline shrink-0"
                        >
                            Open Order to Resolve Todo →
                        </Link>
                    </div>
                )}

                {/* Receiving Remark Bar */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                        Receiving / Return Note:
                    </label>
                    <input
                        type="text"
                        value={remark}
                        onChange={(e) => setRemark(e.target.value)}
                        placeholder="Optional arrival quality or return defect note..."
                        className="flex-1 rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                </div>

                {/* Lines Grouped Separately by Product Name */}
                <div className="space-y-4">
                    {groupedByProduct.map((group) => {
                        const groupHasPending = group.lines.some((l) => l.line_status === 'pending_approval');
                        const groupInvalidReturn = group.lines.some((l) => {
                            const entry = receiveMap[l.id] || { arrived_qty: 0, return_qty: 0 };
                            return Number(entry.return_qty || 0) > Number(entry.arrived_qty || 0);
                        });
                        const groupOrdered = group.lines.reduce((s, l) => s + Number(l.ordered_qty || 0), 0);
                        const groupArrived = group.lines.reduce(
                            (s, l) => s + Math.max(0, Number(receiveMap[l.id]?.arrived_qty || 0)),
                            0
                        );
                        const groupReturned = group.lines.reduce(
                            (s, l) => s + Math.max(0, Number(receiveMap[l.id]?.return_qty || 0)),
                            0
                        );

                        return (
                            <div
                                key={group.key}
                                className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
                            >
                                {/* Product Group Header */}
                                <div className="px-4 py-3 bg-stone-50/90 dark:bg-slate-800/70 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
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
                                                {group.lines.length} line(s) · Ordered: {groupOrdered} · Arrived:{' '}
                                                {groupArrived} · Returned: {groupReturned}
                                            </p>
                                        </div>
                                    </div>

                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        disabled={
                                            submittingGroupKey !== null || groupHasPending || groupInvalidReturn
                                        }
                                        leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                        onClick={() => handleReceiveGroup(group)}
                                    >
                                        {submittingGroupKey === group.key
                                            ? 'Saving...'
                                            : 'Apply Arrival / Return'}
                                    </AppButton>
                                </div>

                                {/* Product Group Lines Table */}
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-stone-100 dark:divide-slate-800 text-xs">
                                        <thead className="bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-stone-100 dark:border-slate-800">
                                            <tr>
                                                <th className="px-4 py-2.5 text-left font-semibold">Branch Order</th>
                                                <th className="px-3 py-2.5 text-left font-semibold">Detail</th>
                                                <th className="px-3 py-2.5 text-left font-semibold">Weight (g)</th>
                                                <th className="px-3 py-2.5 text-left font-semibold">ETA</th>
                                                <th className="px-3 py-2.5 text-center font-semibold">Ordered</th>
                                                <th className="px-3 py-2.5 text-center font-semibold">Arrived Qty</th>
                                                <th className="px-3 py-2.5 text-center font-semibold">
                                                    <span className="inline-flex items-center gap-1">
                                                        <RotateCcw className="w-3 h-3 text-rose-500" />
                                                        Return Qty
                                                    </span>
                                                </th>
                                                <th className="px-3 py-2.5 text-center font-semibold">Remaining</th>
                                                <th className="px-4 py-2.5 text-right font-semibold">Line Status</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                            {group.lines.map((line) => {
                                                const entry = receiveMap[line.id] || { arrived_qty: 0, return_qty: 0 };
                                                const remaining = Math.max(
                                                    0,
                                                    Number(line.ordered_qty || 0) - Number(entry.arrived_qty || 0)
                                                );

                                                return (
                                                    <tr
                                                        key={line.id}
                                                        className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40"
                                                    >
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            <Link
                                                                href={`/order/orders/${line.order_id}`}
                                                                className="font-bold text-indigo-600 hover:underline"
                                                            >
                                                                {line.order_number}
                                                            </Link>
                                                            <div className="text-[11px] text-slate-500">
                                                                {line.branch_name}
                                                            </div>
                                                        </td>
                                                        <td className="px-3 py-3 font-medium text-slate-700 dark:text-slate-300">
                                                            {line.product_detail || '—'}
                                                        </td>
                                                        <td className="px-3 py-3 whitespace-nowrap">
                                                            {line.weight_min} – {line.weight_max} g
                                                        </td>
                                                        <td className="px-3 py-3 whitespace-nowrap text-emerald-700 dark:text-emerald-400 font-medium">
                                                            {line.expected_arrival_date || '—'}
                                                        </td>
                                                        <td className="px-3 py-3 text-center font-bold text-slate-800 dark:text-slate-200">
                                                            {line.ordered_qty}
                                                        </td>
                                                        <td className="px-3 py-3 text-center">
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                disabled={line.line_status === 'pending_approval'}
                                                                value={entry.arrived_qty}
                                                                onChange={(e) =>
                                                                    updateLineField(
                                                                        line.id,
                                                                        'arrived_qty',
                                                                        e.target.value
                                                                    )
                                                                }
                                                                className="no-spinner w-20 rounded-lg border-2 border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30 px-2 py-1 text-center font-bold text-emerald-900 dark:text-emerald-200 disabled:opacity-40"
                                                            />
                                                        </td>
                                                        <td className="px-3 py-3 text-center">
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                max={Math.max(0, Number(entry.arrived_qty || 0))}
                                                                disabled={line.line_status === 'pending_approval'}
                                                                value={entry.return_qty}
                                                                onChange={(e) =>
                                                                    updateLineField(
                                                                        line.id,
                                                                        'return_qty',
                                                                        e.target.value
                                                                    )
                                                                }
                                                                className={`no-spinner w-20 rounded-lg border-2 px-2 py-1 text-center font-bold disabled:opacity-40 ${
                                                                    Number(entry.return_qty || 0) >
                                                                    Number(entry.arrived_qty || 0)
                                                                        ? 'border-rose-500 bg-rose-100 text-rose-900'
                                                                        : 'border-rose-300 bg-rose-50/50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                                                                }`}
                                                            />
                                                            {Number(entry.return_qty || 0) >
                                                                Number(entry.arrived_qty || 0) && (
                                                                <div className="mt-0.5 text-[10px] font-semibold text-rose-600">
                                                                    Max {entry.arrived_qty || 0}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-3 text-center font-bold">
                                                            <span
                                                                className={
                                                                    remaining > 0
                                                                        ? 'text-amber-600'
                                                                        : 'text-emerald-600'
                                                                }
                                                            >
                                                                {remaining}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-right">
                                                            <span
                                                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                                                                    line.line_status === 'arrived' ||
                                                                    line.line_status === 'closed'
                                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                        : line.line_status === 'pending_approval'
                                                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                          : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                                }`}
                                                            >
                                                                {line.line_status === 'pending_approval'
                                                                    ? 'Pending Todo'
                                                                    : String(line.line_status || 'ordered').replace(
                                                                          '_',
                                                                          ' '
                                                                      )}
                                                            </span>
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
            </div>

            {/* Global Todo Right Drawer triggered from ?todo_id= header button or after receiving arrival */}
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
