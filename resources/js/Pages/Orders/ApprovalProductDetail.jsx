import React, { useState, useMemo, useEffect } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { ProductSelect, ProductDetailCombobox } from '../../Components/UI/ProductSelect';
import SupplierMappingDrawer from '../../Components/Orders/SupplierMappingDrawer';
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
    suppliers = [],
    qualities = [],
    designs = [],
    supplierProducts = [],
    products = [],
    productFilterOptions = null,
}) {
    const activeGroupBy = groupMeta?.group_by || 'product';
    const displayTitle = groupMeta?.title || product?.product_name || 'Approval';
    const displayOdooRef = groupMeta?.odoo_reference ?? product?.odoo_reference;
    const resolvedApplyUrl = applyUrl || `/order/approvals/product/${product.id}/apply`;
    const currentUser = usePage().props.auth?.user ?? null;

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
    const [approvingLineId, setApprovingLineId] = useState(null);

    // Inline Assign Product for legacy null-product lines
    const [assigningLineId, setAssigningLineId] = useState(null);
    const [pickedProduct, setPickedProduct] = useState(null);
    const [pickedProductDetail, setPickedProductDetail] = useState('');
    const [savingAssignedProduct, setSavingAssignedProduct] = useState(false);

    // Supplier Mapping Right Drawer (allows picking any existing catalog supplier or adding a new quote)
    const [mappingLineId, setMappingLineId] = useState(null);

    const activeMappingLine = useMemo(
        () => lines.find((l) => l.id === mappingLineId) || null,
        [lines, mappingLineId]
    );

    const activeMappingOrder = useMemo(() => {
        if (!activeMappingLine) return null;
        return {
            id: activeMappingLine.order_id,
            order_number: activeMappingLine.order_number,
            status_id: activeMappingLine.order_status_id ?? 3,
            quality_id: activeMappingLine.order_quality_id ?? null,
            design_id: activeMappingLine.order_design_id ?? null,
        };
    }, [activeMappingLine]);

    // Sync supplierMap when lines reload (e.g. after saving in SupplierMappingDrawer)
    useEffect(() => {
        setSupplierMap((prev) => {
            const next = { ...prev };
            lines.forEach((l) => {
                const validIds = new Set(
                    (l.supplier_options || []).map((opt) => String(opt.supplier_product_id))
                );
                if (l.preselected_supplier_product_id) {
                    next[l.id] = String(l.preselected_supplier_product_id);
                } else if (!next[l.id] || !validIds.has(String(next[l.id]))) {
                    next[l.id] =
                        l.supplier_options?.length === 1
                            ? String(l.supplier_options[0].supplier_product_id)
                            : '';
                }
            });
            return next;
        });
    }, [lines]);

    const handleAssignProduct = async (line) => {
        if (!pickedProduct?.id) {
            toast.error('Please select a product first.');
            return;
        }
        setSavingAssignedProduct(true);
        try {
            const res = await axios.post(`/order/orders/${line.order_id}/lines/${line.id}/assign-product`, {
                product_id: pickedProduct.id,
                product_detail: pickedProductDetail.trim() || null,
            });
            toast.success(res.data?.message || 'Product assigned.');
            setAssigningLineId(null);
            setPickedProduct(null);
            setPickedProductDetail('');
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

    const pageTotals = useMemo(() => {
        let missingSupplierCount = 0;
        let totalQty = 0;
        let totalGrams = 0;

        lines.forEach((l) => {
            if (!supplierMap[l.id]) missingSupplierCount++;
            const q = Math.max(0, Number(qtyMap[l.id] || 0));
            totalQty += q;
            const avgWeight = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
            totalGrams += avgWeight * q;
        });

        return {
            lineCount: lines.length,
            missingSupplierCount,
            totalQty,
            totalGrams: Math.round(totalGrams * 1000) / 1000,
        };
    }, [lines, supplierMap, qtyMap]);

    const handleApproveLine = async (line) => {
        const supplierProductId = Number(supplierMap[line.id] || 0);
        const approvedQty = Number(qtyMap[line.id] || 0);

        if (!supplierProductId) {
            toast.error('Please select a supplier for this line first.');
            return;
        }
        if (approvedQty <= 0) {
            toast.error('Approved Qty must be greater than 0.');
            return;
        }

        setApprovingLineId(line.id);
        try {
            const res = await axios.post(resolvedApplyUrl, {
                lines: [
                    {
                        order_line_id: line.id,
                        supplier_product_id: supplierProductId,
                        approved_qty: approvedQty,
                    },
                ],
                approve_note: approveNote,
            });
            toast.success(res.data?.message || 'Line approved.');

            const readyTodos = res.data?.ready_todos || [];
            if (readyTodos.length > 0) {
                setReadyTodoQueue(readyTodos);
                setActiveQueueIndex(0);
            } else {
                const partialCount = (res.data?.partially_approved_order_ids || []).length;
                if (partialCount > 0) {
                    toast(`${line.order_number} still has other line(s) waiting approval.`, { icon: 'ℹ️' });
                }
                router.reload();
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to approve line.';
            toast.error(msg);
        } finally {
            setApprovingLineId(null);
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
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 shrink-0">
                                <Scale className="w-3 h-3" />
                                {pageTotals.totalGrams.toLocaleString()} g
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {pageTotals.lineCount} pending line(s) · {pageTotals.totalQty} pcs · Total{' '}
                            {pageTotals.totalGrams.toLocaleString()} g
                            {pageTotals.missingSupplierCount > 0
                                ? ` · ${pageTotals.missingSupplierCount} need supplier`
                                : ''}
                        </p>
                    </div>
                </div>
            }
            actions={
                activeTodo && !activeTodo.is_closed && activeTodoTask ? (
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
                ) : null
            }
            footer={
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex flex-wrap items-center gap-4">
                        <span>
                            Pending Lines:{' '}
                            <strong className="text-slate-900 dark:text-white">{pageTotals.lineCount}</strong>
                        </span>
                        <span>
                            Total Qty:{' '}
                            <strong className="text-slate-900 dark:text-white">{pageTotals.totalQty} pcs</strong>
                        </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-amber-700 dark:text-amber-300">
                        <Scale className="w-4 h-4 text-amber-500" />
                        <span>Active Page Total:</span>
                        <span className="tabular-nums">{pageTotals.totalGrams.toLocaleString()} g</span>
                    </div>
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
                                        <th className="px-4 py-3 text-left font-semibold">Branch PO</th>
                                        <th className="px-3 py-3 text-left font-semibold">Detail &amp; Weight</th>
                                        <th className="px-3 py-3 text-center font-semibold">Stock / Sale</th>
                                        <th className="px-3 py-3 text-left font-semibold min-w-[260px]">
                                            Select Supplier <span className="text-rose-500">*</span>
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold">Conf Qty</th>
                                        <th className="px-3 py-3 text-center font-semibold">Appr Qty</th>
                                        <th className="px-3 py-3 text-right font-semibold">Est. Grams</th>
                                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {lines.map((line) => {
                                        const apprQty = qtyMap[line.id] ?? '';
                                        const avgWeight = (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
                                        const estGrams = Math.round(avgWeight * Math.max(0, Number(apprQty || 0)) * 1000) / 1000;
                                        const hasSupplier = Boolean(supplierMap[line.id]);
                                        const isApprovingThis = approvingLineId === line.id;

                                        return (
                                            <tr
                                                key={line.id}
                                                className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition"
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
                                                            {(line.can_reassign_product || !line.product_id) && assigningLineId !== line.id && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setAssigningLineId(line.id);
                                                                        setPickedProduct(null);
                                                                        setPickedProductDetail(line.product_detail || '');
                                                                    }}
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 transition"
                                                                >
                                                                    {line.product_id ? 'Change Product' : '+ Assign Product'}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                    {activeGroupBy === 'product' && (line.can_reassign_product || !line.product_id) && assigningLineId !== line.id && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setAssigningLineId(line.id);
                                                                setPickedProduct(null);
                                                                setPickedProductDetail(line.product_detail || '');
                                                            }}
                                                            className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 transition"
                                                        >
                                                            {line.product_id ? 'Change Product' : '+ Assign Product'}
                                                        </button>
                                                    )}
                                                    {(line.can_reassign_product || !line.product_id) && assigningLineId === line.id && (
                                                        <div className="my-1.5 flex flex-wrap items-center gap-1.5 max-w-2xl">
                                                            <div className="flex-1 min-w-[230px]">
                                                                <ProductSelect
                                                                    initialProducts={products}
                                                                    initialFilterOptions={productFilterOptions}
                                                                    value={pickedProduct?.id || ''}
                                                                    selectedProduct={pickedProduct}
                                                                    onChange={(p) => {
                                                                        setPickedProduct(p);
                                                                        setPickedProductDetail('');
                                                                    }}
                                                                    clearable={false}
                                                                    showFilters
                                                                    className="min-w-[230px]"
                                                                    placeholder="Pick Product (Odoo Ref)..."
                                                                />
                                                            </div>
                                                            <ProductDetailCombobox
                                                                options={
                                                                    Array.isArray(pickedProduct?.details)
                                                                        ? pickedProduct.details
                                                                        : []
                                                                }
                                                                value={pickedProductDetail}
                                                                onChange={setPickedProductDetail}
                                                                placeholder="Select or add detail..."
                                                            />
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
                                                                    setPickedProductDetail('');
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
                                                    <div className="space-y-1.5">
                                                        {(line.supplier_options || []).length > 0 ? (
                                                            <select
                                                                value={supplierMap[line.id] || ''}
                                                                onChange={(e) =>
                                                                    setSupplierMap((prev) => ({
                                                                        ...prev,
                                                                        [line.id]: e.target.value,
                                                                    }))
                                                                }
                                                                className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 ${
                                                                    !hasSupplier
                                                                        ? 'border-amber-400 ring-1 ring-amber-400/40'
                                                                        : 'border-stone-300 dark:border-slate-700'
                                                                }`}
                                                            >
                                                                <option value="">Choose supplier quote...</option>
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
                                                        ) : (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">
                                                                No supplier quote attached
                                                            </span>
                                                        )}

                                                        <div>
                                                            <button
                                                                type="button"
                                                                onClick={() => setMappingLineId(line.id)}
                                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition"
                                                            >
                                                                <Truck className="w-3.5 h-3.5" />
                                                                {(line.supplier_options || []).length > 0
                                                                    ? 'Select / Add Another Supplier'
                                                                    : 'Select / Add Supplier'}
                                                            </button>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                                                    {line.confirmed_qty}
                                                </td>
                                                <td className="px-3 py-3 text-center">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        value={apprQty}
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
                                                    <AppButton
                                                        variant="primary"
                                                        size="sm"
                                                        disabled={
                                                            !hasSupplier ||
                                                            Number(apprQty || 0) <= 0 ||
                                                            approvingLineId !== null
                                                        }
                                                        title={
                                                            !hasSupplier
                                                                ? 'Select a supplier quote first'
                                                                : Number(apprQty || 0) <= 0
                                                                  ? 'Enter Approved Qty > 0'
                                                                  : 'Approve this line'
                                                        }
                                                        leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                                        onClick={() => handleApproveLine(line)}
                                                    >
                                                        {isApprovingThis ? 'Approving...' : 'Approve'}
                                                    </AppButton>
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

            {/* Supplier Pick / Add Right Drawer (same drawer as Order Detail page) */}
            <SupplierMappingDrawer
                isOpen={mappingLineId !== null && Boolean(activeMappingLine)}
                onClose={() => setMappingLineId(null)}
                order={activeMappingOrder}
                line={activeMappingLine}
                suppliers={suppliers}
                qualities={qualities}
                designs={designs}
                supplierProducts={supplierProducts}
            />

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
