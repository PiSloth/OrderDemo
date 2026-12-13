import React, { useState, useMemo } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { ProductSelect } from '../../Components/UI/ProductSelect';
import GlobalTodoModal from '../../Components/Todo/GlobalTodoModal';
import {
    ArrowLeft,
    CheckCircle2,
    Package,
    Scale,
    ShieldCheck,
    Truck,
} from 'lucide-react';

export default function ApprovalProductDetail({
    product,
    groupMeta = null,
    applyUrl = null,
    lines = [],
    activeTodo = null,
    activeTodoTask = null,
    users = [],
    todoStatuses = [],
}) {
    const activeGroupBy = groupMeta?.group_by || 'product';
    const displayTitle = groupMeta?.title || product?.product_name || 'Approval';
    const displayOdooRef = groupMeta?.odoo_reference ?? product?.odoo_reference;
    const resolvedApplyUrl = applyUrl || `/order/approvals/product/${product.id}/apply`;
    const currentUser = usePage().props.auth?.user ?? null;

    // Selected line IDs (all checked by default)
    const [selectedIds, setSelectedIds] = useState(() => new Set(lines.map((l) => l.id)));

    // Per-line chosen supplier_product_id (preselect existing approved supplier or sole requested quote)
    const [supplierMap, setSupplierMap] = useState(() => {
        const init = {};
        lines.forEach((l) => {
            if (l.preselected_supplier_product_id) {
                init[l.id] = String(l.preselected_supplier_product_id);
            } else if (l.supplier_options?.length === 1) {
                init[l.id] = String(l.supplier_options[0].supplier_product_id);
            } else {
                init[l.id] = '';
            }
        });
        return init;
    });

    // Per-line approved_qty (pre-filled with confirmed_qty)
    const [qtyMap, setQtyMap] = useState(() => {
        const init = {};
        lines.forEach((l) => {
            init[l.id] = l.confirmed_qty ?? l.requested_qty ?? 1;
        });
        return init;
    });

    const [approveNote, setApproveNote] = useState('');
    const [submitting, setSubmitting] = useState(false);

    // Inline Assign Product for legacy null-product lines
    const [assigningLineId, setAssigningLineId] = useState(null);
    const [pickedProduct, setPickedProduct] = useState(null);
    const [savingAssignedProduct, setSavingAssignedProduct] = useState(false);

    const handleAssignProduct = async (line) => {
        if (!pickedProduct?.id) {
            toast.error('Please select a product first.');
            return;
        }
        setSavingAssignedProduct(true);
        try {
            const res = await axios.post(`/order/orders/${line.order_id}/lines/${line.id}/assign-product`, {
                product_id: pickedProduct.id,
            });
            toast.success(res.data?.message || 'Product assigned.');
            setAssigningLineId(null);
            setPickedProduct(null);
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to assign product.');
        } finally {
            setSavingAssignedProduct(false);
        }
    };

    // Queue of ready Todo Right Drawers when POs become fully approved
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

    const summary = useMemo(() => {
        let selectedCount = 0;
        let missingSupplierCount = 0;
        let totalQty = 0;
        let totalGrams = 0;

        lines.forEach((l) => {
            if (!selectedIds.has(l.id)) return;
            selectedCount++;
            if (!supplierMap[l.id]) missingSupplierCount++;
            const q = Math.max(0, Number(qtyMap[l.id] || 0));
            totalQty += q;
            const avgWeight = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
            totalGrams += avgWeight * q;
        });

        return {
            selectedCount,
            missingSupplierCount,
            totalQty,
            totalGrams: Math.round(totalGrams * 1000) / 1000,
            canApply: selectedCount > 0 && missingSupplierCount === 0 && totalQty > 0,
        };
    }, [lines, selectedIds, supplierMap, qtyMap]);

    const handleApplyApproval = async () => {
        const payloadLines = lines
            .filter((l) => selectedIds.has(l.id))
            .map((l) => ({
                order_line_id: l.id,
                supplier_product_id: Number(supplierMap[l.id]),
                approved_qty: Number(qtyMap[l.id] || 0),
            }));

        if (payloadLines.length === 0) {
            toast.error('Select at least one order line.');
            return;
        }
        if (payloadLines.some((p) => !p.supplier_product_id || p.approved_qty <= 0)) {
            toast.error('Select a supplier and enter Approved Qty > 0 for every selected line.');
            return;
        }

        setSubmitting(true);
        try {
            const res = await axios.post(resolvedApplyUrl, {
                lines: payloadLines,
                approve_note: approveNote,
            });
            toast.success(res.data?.message || 'Approval applied.');

            const readyTodos = res.data?.ready_todos || [];
            if (readyTodos.length > 0) {
                setReadyTodoQueue(readyTodos);
                setActiveQueueIndex(0);
            } else {
                const partialCount = (res.data?.partially_approved_order_ids || []).length;
                if (partialCount > 0) {
                    toast(
                        `${partialCount} PO(s) still have other product lines waiting approval.`,
                        { icon: 'ℹ️' }
                    );
                }
                router.reload();
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to apply approval.';
            toast.error(msg);
        } finally {
            setSubmitting(false);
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
            title={`Approve · ${displayTitle}`}
            fullWidth
            header={
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Back to Approvals"
                        aria-label="Back to Approvals"
                        leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                        onClick={() => router.visit(`/order/approvals?group_by=${activeGroupBy}`)}
                    >
                        Approvals
                    </AppButton>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            {activeGroupBy === 'supplier' ? (
                                <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : activeGroupBy === 'gram' ? (
                                <Scale className="w-4 h-4 text-amber-600 shrink-0" />
                            ) : (
                                <Package className="w-4 h-4 text-indigo-500 shrink-0" />
                            )}
                            <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                                {displayOdooRef ? `[${displayOdooRef}] ` : ''}
                                {displayTitle}
                            </h1>
                            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 shrink-0">
                                <Scale className="w-3 h-3" />
                                {summary.totalGrams.toLocaleString()} g
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {summary.selectedCount} of {lines.length} line(s) selected · {summary.totalQty} pcs
                            {summary.missingSupplierCount > 0
                                ? ` · ${summary.missingSupplierCount} line(s) need supplier selection`
                                : ''}
                        </p>
                    </div>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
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
                    <AppButton
                        variant="primary"
                        size="sm"
                        iconOnlyOnMobile
                        disabled={submitting || !summary.canApply}
                        title={
                            summary.missingSupplierCount > 0
                                ? `Select a supplier for all ${summary.selectedCount} selected line(s)`
                                : 'Apply (Requested → Approved)'
                        }
                        aria-label="Apply (Requested → Approved)"
                        leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                        onClick={handleApplyApproval}
                    >
                        {submitting
                            ? 'Applying...'
                            : summary.missingSupplierCount > 0
                              ? `Select Supplier (${summary.selectedCount - summary.missingSupplierCount}/${summary.selectedCount})`
                              : 'Apply (Requested → Approved)'}
                    </AppButton>
                </div>
            }
        >
            <div className="space-y-5">
                {/* Optional Approval Note */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                        Approval Note:
                    </label>
                    <input
                        type="text"
                        value={approveNote}
                        onChange={(e) => setApproveNote(e.target.value)}
                        placeholder="Optional approver remark (saved to locked price snapshot & PO validator remark)..."
                        className="flex-1 rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                </div>

                {/* Requested Lines Table */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                    {lines.length === 0 ? (
                        <div className="p-12 text-center space-y-2">
                            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                All Requested lines for {displayTitle} are approved
                            </h3>
                            <p className="text-xs text-slate-500">
                                Return to Approvals to review other products, or open Purchases to place supplier orders.
                            </p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                    <tr>
                                        <th className="px-4 py-3 text-left w-10">
                                            <input
                                                type="checkbox"
                                                checked={lines.length > 0 && selectedIds.size === lines.length}
                                                onChange={toggleAll}
                                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                        </th>
                                        <th className="px-3 py-3 text-left font-semibold">Branch PO</th>
                                        <th className="px-3 py-3 text-left font-semibold">Detail &amp; Weight</th>
                                        <th className="px-3 py-3 text-center font-semibold">Stock / Sale</th>
                                        <th className="px-3 py-3 text-left font-semibold min-w-[260px]">
                                            Select Supplier <span className="text-rose-500">*</span>
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold">Conf Qty</th>
                                        <th className="px-3 py-3 text-center font-semibold">Appr Qty</th>
                                        <th className="px-4 py-3 text-right font-semibold">Est. Grams</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {lines.map((line) => {
                                        const isChecked = selectedIds.has(line.id);
                                        const apprQty = qtyMap[line.id] ?? '';
                                        const avgWeight = (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
                                        const estGrams = Math.round(avgWeight * Math.max(0, Number(apprQty || 0)) * 1000) / 1000;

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
                                                                ({line.order_lines_approved}/{line.order_lines_total} appr)
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3">
                                                    {activeGroupBy !== 'product' && line.product_name && (
                                                        <div className="font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                                                            <span>
                                                                {line.odoo_reference && (
                                                                    <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                                        [{line.odoo_reference}]
                                                                    </span>
                                                                )}
                                                                {line.product_name}
                                                            </span>
                                                            {!line.product_id && assigningLineId !== line.id && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setAssigningLineId(line.id);
                                                                        setPickedProduct(null);
                                                                    }}
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 transition"
                                                                >
                                                                    + Assign Product
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                    {activeGroupBy === 'product' && !line.product_id && assigningLineId !== line.id && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setAssigningLineId(line.id);
                                                                setPickedProduct(null);
                                                            }}
                                                            className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 transition"
                                                        >
                                                            + Assign Product
                                                        </button>
                                                    )}
                                                    {!line.product_id && assigningLineId === line.id && (
                                                        <div className="my-1.5 flex flex-wrap items-center gap-1.5 max-w-sm">
                                                            <div className="flex-1 min-w-[200px]">
                                                                <ProductSelect
                                                                    value={pickedProduct?.id || ''}
                                                                    selectedProduct={pickedProduct}
                                                                    onChange={(p) => setPickedProduct(p)}
                                                                    clearable={false}
                                                                    placeholder="Search & pick product..."
                                                                />
                                                            </div>
                                                            <AppButton
                                                                variant="primary"
                                                                size="sm"
                                                                disabled={!pickedProduct?.id || savingAssignedProduct}
                                                                onClick={() => handleAssignProduct(line)}
                                                            >
                                                                {savingAssignedProduct ? 'Saving...' : 'Save'}
                                                            </AppButton>
                                                            <AppButton
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() => {
                                                                    setAssigningLineId(null);
                                                                    setPickedProduct(null);
                                                                }}
                                                            >
                                                                Cancel
                                                            </AppButton>
                                                        </div>
                                                    )}
                                                    <div
                                                        className={
                                                            activeGroupBy !== 'product'
                                                                ? 'text-[11px] text-slate-600 dark:text-slate-300'
                                                                : 'font-semibold text-slate-900 dark:text-white'
                                                        }
                                                    >
                                                        {line.product_detail || (activeGroupBy === 'product' ? '—' : '')}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 whitespace-nowrap">
                                                        {line.weight_min}–{line.weight_max} g
                                                        {line.size_min || line.size_max
                                                            ? ` · Size ${line.size_min || '-'}-${line.size_max || '-'}`
                                                            : ''}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-center whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                    <div>Stock: <strong>{line.counter_stock}</strong></div>
                                                    <div className="text-[10px] text-slate-400">
                                                        Sale/Mo: {line.sell_rate}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3">
                                                    {(line.supplier_options || []).length === 0 ? (
                                                        <Link
                                                            href={`/order/orders/${line.order_id}`}
                                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
                                                        >
                                                            No requested supplier quote — set on PO →
                                                        </Link>
                                                    ) : (
                                                        <select
                                                            disabled={!isChecked}
                                                            value={supplierMap[line.id] || ''}
                                                            onChange={(e) =>
                                                                setSupplierMap((prev) => ({
                                                                    ...prev,
                                                                    [line.id]: e.target.value,
                                                                }))
                                                            }
                                                            className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 disabled:opacity-40 ${
                                                                isChecked && !supplierMap[line.id]
                                                                    ? 'border-amber-400 ring-1 ring-amber-400/40'
                                                                    : 'border-stone-300 dark:border-slate-700'
                                                            }`}
                                                        >
                                                            <option value="">Choose requested supplier quote...</option>
                                                            {(line.supplier_options || []).map((opt) => (
                                                                <option
                                                                    key={opt.supplier_product_id}
                                                                    value={opt.supplier_product_id}
                                                                >
                                                                    {opt.supplier_name} · {opt.detail} (အလျော့:{opt.youktwat}g · လက်ခ:{opt.laukkha}
                                                                    {opt.lead_time_days ? ` · ${opt.lead_time_days}d` : ''})
                                                                </option>
                                                            ))}
                                                        </select>
                                                    )}
                                                </td>
                                                <td className="px-3 py-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                                                    {line.confirmed_qty}
                                                </td>
                                                <td className="px-3 py-3 text-center">
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        disabled={!isChecked}
                                                        value={apprQty}
                                                        onChange={(e) =>
                                                            setQtyMap((prev) => ({
                                                                ...prev,
                                                                [line.id]: e.target.value,
                                                            }))
                                                        }
                                                        className="no-spinner w-20 rounded-lg border-2 border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/40 px-2 py-1 text-center font-bold text-indigo-900 dark:text-indigo-200 disabled:opacity-40"
                                                    />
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
                    )}
                </div>
            </div>

            {/* Global Todo Right Drawer triggered from ?todo_id= header button or after applying approval */}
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
