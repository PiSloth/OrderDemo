import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { SearchableFilterSelect } from '../../Components/UI/ProductSelect';
import SupplierMappingDrawer from '../../Components/Orders/SupplierMappingDrawer';
import GlobalTodoModal from '../../Components/Todo/GlobalTodoModal';
import {
    ArrowRight,
    Building2,
    CheckCircle2,
    FileCheck2,
    Link2,
    Package,
    RefreshCw,
    Scale,
    Search,
    Send,
    Truck,
    X,
    XCircle,
} from 'lucide-react';

export default function PurchaseList({
    supplierQueue = [],
    pendingAttachmentLines = [],
    suppliers = [],
    qualities = [],
    designs = [],
    supplierProducts = [],
    todoStatuses = [],
    orderedSummary = { spo_count: 0, total_qty: 0, total_grams: 0 },
    filters = {},
}) {
    const { auth = {} } = usePage().props;
    const currentUser = auth?.user || null;

    const initialTab = filters.tab === 'pending' ? 'pending' : 'attachment';
    const [activeTab, setActiveTab] = useState(initialTab); // 'attachment' | 'pending'
    const [search, setSearch] = useState(filters.search || '');

    // Pending Supplier Attachment tab filters & drawer state
    const [goldTypeFilter, setGoldTypeFilter] = useState('');
    const [itemNameFilter, setItemNameFilter] = useState('');
    const [branchFilter, setBranchFilter] = useState('');
    const [openAttachmentFilter, setOpenAttachmentFilter] = useState(null);
    const [mappingLineId, setMappingLineId] = useState(null);
    const [requestingLineId, setRequestingLineId] = useState(null);
    const [readyTodo, setReadyTodo] = useState(null);
    const [cancelLineTarget, setCancelLineTarget] = useState(null);
    const [cancelLineReason, setCancelLineReason] = useState('');
    const [cancelingLine, setCancelingLine] = useState(false);

    const handleCancelAttachmentLine = async () => {
        if (!cancelLineTarget || cancelingLine) return;
        setCancelingLine(true);
        try {
            const res = await axios.post(
                `/order/orders/${cancelLineTarget.order_id}/lines/${cancelLineTarget.id}/cancel`,
                { cancel_reason: cancelLineReason.trim() || null }
            );
            toast.success(res.data?.message || 'Order line canceled.');
            setCancelLineTarget(null);
            setCancelLineReason('');
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to cancel order line.');
        } finally {
            setCancelingLine(false);
        }
    };

    // Filter options derived strictly from currently retrieved Pending Supplier Attachment rows
    const attachmentFilterOptions = useMemo(() => {
        const goldSet = new Set();
        const itemSet = new Set();
        const branchSet = new Set();

        pendingAttachmentLines.forEach((line) => {
            if (line.gold_type) goldSet.add(String(line.gold_type));
            if (line.item_name) itemSet.add(String(line.item_name));
            if (line.branch_name && line.branch_name !== '-') branchSet.add(String(line.branch_name));
        });

        const sortAlpha = (set) =>
            Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        return {
            gold_types: sortAlpha(goldSet),
            item_names: sortAlpha(itemSet),
            branch_names: sortAlpha(branchSet),
        };
    }, [pendingAttachmentLines]);

    const hasAttachmentFilter = Boolean(goldTypeFilter || itemNameFilter || branchFilter);

    const filteredAttachmentLines = useMemo(() => {
        const q = search.trim().toLowerCase();
        return pendingAttachmentLines.filter((line) => {
            if (goldTypeFilter && String(line.gold_type || '') !== goldTypeFilter) return false;
            if (itemNameFilter && String(line.item_name || '') !== itemNameFilter) return false;
            if (branchFilter && String(line.branch_name || '') !== branchFilter) return false;
            if (!q) return true;
            const supplierNames = (line.requested_orders || [])
                .map((ro) => ro.supplier_product?.supplier?.name)
                .filter(Boolean)
                .join(' ');
            const hay = [
                line.order_number,
                line.branch_name,
                line.odoo_reference,
                line.product_name,
                line.item_name,
                line.gold_type,
                line.length,
                line.product_detail,
                supplierNames,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return hay.includes(q);
        });
    }, [pendingAttachmentLines, goldTypeFilter, itemNameFilter, branchFilter, search]);

    const activeMappingLine = useMemo(
        () => pendingAttachmentLines.find((l) => l.id === mappingLineId) || null,
        [pendingAttachmentLines, mappingLineId]
    );

    const activeMappingOrder = useMemo(() => {
        if (!activeMappingLine) return null;
        return {
            id: activeMappingLine.order_id,
            order_number: activeMappingLine.order_number,
            status_id: activeMappingLine.order_status_id,
            quality_id: activeMappingLine.order_quality_id,
            design_id: activeMappingLine.order_design_id,
        };
    }, [activeMappingLine]);

    const handleRequestLine = async (line) => {
        if (!line?.id || requestingLineId !== null) return;
        setRequestingLineId(line.id);
        try {
            const res = await axios.post(`/order/purchases/lines/${line.id}/request`);
            if (res.data?.ready_todo) {
                setReadyTodo(res.data.ready_todo);
                toast.success(res.data?.message || 'Complete the assigned Todo to submit this order.');
                router.reload({ preserveScroll: true });
            } else {
                toast.success(res.data?.message || 'Order line requested.');
                router.reload({ preserveScroll: true });
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to request order line.');
        } finally {
            setRequestingLineId(null);
        }
    };

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            const params = {};
            if (search) params.search = search;
            if (activeTab !== 'attachment') params.tab = activeTab;
            router.get('/order/purchases', params, { preserveState: true, replace: true });
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search, activeTab]);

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
                            placeholder="Search supplier, order, product..."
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

                {/* Tabs */}
                <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={() => setActiveTab('attachment')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition inline-flex items-center gap-1.5 ${
                            activeTab === 'attachment'
                                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        <span>Pending Supplier Attachment</span>
                        <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                activeTab === 'attachment'
                                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                                    : 'bg-stone-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                        >
                            {pendingAttachmentLines.length}
                        </span>
                    </button>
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
                </div>

                {activeTab === 'attachment' ? (
                    <div className="space-y-4">
                        {/* Filter Bar (options derived from currently retrieved Status 2 data) */}
                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
                            <div className="flex flex-wrap items-end justify-between gap-3">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 max-w-2xl">
                                    <SearchableFilterSelect
                                        label="Gold Type"
                                        value={goldTypeFilter}
                                        options={attachmentFilterOptions.gold_types}
                                        isOpen={openAttachmentFilter === 'gold_type'}
                                        onToggle={(next) => setOpenAttachmentFilter(next ? 'gold_type' : null)}
                                        onSelect={setGoldTypeFilter}
                                        align="left"
                                    />
                                    <SearchableFilterSelect
                                        label="Item Name"
                                        value={itemNameFilter}
                                        options={attachmentFilterOptions.item_names}
                                        isOpen={openAttachmentFilter === 'item_name'}
                                        onToggle={(next) => setOpenAttachmentFilter(next ? 'item_name' : null)}
                                        onSelect={setItemNameFilter}
                                        align="left"
                                    />
                                    <SearchableFilterSelect
                                        label="Branch Name"
                                        value={branchFilter}
                                        options={attachmentFilterOptions.branch_names}
                                        isOpen={openAttachmentFilter === 'branch'}
                                        onToggle={(next) => setOpenAttachmentFilter(next ? 'branch' : null)}
                                        onSelect={setBranchFilter}
                                        align="right"
                                    />
                                </div>
                                <div className="flex items-center gap-3 text-xs">
                                    <span className="text-slate-500 dark:text-slate-400">
                                        Showing <strong className="text-slate-900 dark:text-white">{filteredAttachmentLines.length}</strong> of{' '}
                                        <strong className="text-slate-900 dark:text-white">{pendingAttachmentLines.length}</strong> line(s)
                                    </span>
                                    {hasAttachmentFilter && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setGoldTypeFilter('');
                                                setItemNameFilter('');
                                                setBranchFilter('');
                                                setOpenAttachmentFilter(null);
                                            }}
                                            className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                                        >
                                            Clear filters
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>

                        {filteredAttachmentLines.length === 0 ? (
                            <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
                                <Link2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                    {pendingAttachmentLines.length === 0
                                        ? 'No Confirmed (Status #2) order lines waiting for supplier attachment'
                                        : 'No order lines match the selected filters'}
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Confirmed branch orders awaiting supplier quote attachment appear here before moving to Requested.
                                </p>
                            </div>
                        ) : (
                            <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                        <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                            <tr>
                                                <th className="px-4 py-3 text-left font-semibold">Order / Branch</th>
                                                <th className="px-4 py-3 text-left font-semibold">Product Info</th>
                                                <th className="px-3 py-3 text-center font-semibold">Confirm Qty</th>
                                                <th className="px-4 py-3 text-left font-semibold">Supplier Selection</th>
                                                <th className="px-4 py-3 text-right font-semibold">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                            {filteredAttachmentLines.map((line) => {
                                                const quotes = line.requested_orders || [];
                                                const isRequesting = requestingLineId === line.id;
                                                const canClickRequest =
                                                    Boolean(line.line_has_supplier) &&
                                                    Boolean(line.can_request) &&
                                                    !isRequesting;
                                                const requestDisabledHint = !line.can_request
                                                    ? 'You do not have permission or an assigned Todo to request this order line.'
                                                    : !line.line_has_supplier
                                                      ? 'Attach at least one supplier to this line before requesting.'
                                                      : `Request this line from ${line.order_number}`;

                                                return (
                                                    <tr
                                                        key={line.id}
                                                        className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 align-top"
                                                    >
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            <Link
                                                                href={`/order/orders/${line.order_id}`}
                                                                className="font-bold text-indigo-700 dark:text-indigo-300 hover:underline block"
                                                            >
                                                                {line.order_number}
                                                            </Link>
                                                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                                                                <Building2 className="w-3 h-3 text-slate-400" />
                                                                <span>{line.branch_name}</span>
                                                            </div>
                                                            {line.order_created_at && (
                                                                <div className="text-[10px] text-slate-400 mt-0.5">
                                                                    {line.order_created_at}
                                                                </div>
                                                            )}
                                                            {line.is_partial_request ? (
                                                                <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                                                    Partial Request ({line.order_requested_lines}/{line.order_total_lines})
                                                                </span>
                                                            ) : line.order_total_lines > 1 ? (
                                                                <span
                                                                    className={`mt-1 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                                                        line.order_all_lines_mapped
                                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                    }`}
                                                                >
                                                                    {line.order_mapped_lines}/{line.order_total_lines} lines mapped
                                                                </span>
                                                            ) : null}
                                                        </td>

                                                        <td className="px-4 py-3 min-w-[290px]">
                                                            <div className="flex items-start gap-2.5">
                                                                {line.image_path ? (
                                                                    <img
                                                                        src={`/storage/${line.image_path}`}
                                                                        alt=""
                                                                        className="w-10 h-10 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                                                    />
                                                                ) : (
                                                                    <div className="w-10 h-10 rounded-lg bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                                                        <Package className="w-4 h-4" />
                                                                    </div>
                                                                )}
                                                                <div className="min-w-0 space-y-1">
                                                                    <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                                                                        {line.length && (
                                                                            <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                                                                {line.length}
                                                                            </span>
                                                                        )}
                                                                        {line.odoo_reference && (
                                                                            <span className="text-indigo-600 dark:text-indigo-400 font-bold mr-1">
                                                                                [{line.odoo_reference}]
                                                                            </span>
                                                                        )}
                                                                        {line.product_name}
                                                                    </div>
                                                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                                                        {line.gold_type && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold text-[10px]">
                                                                                {line.gold_type}
                                                                            </span>
                                                                        )}
                                                                        {line.item_name && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[10px]">
                                                                                {line.item_name}
                                                                            </span>
                                                                        )}
                                                                        {line.category && (
                                                                            <span className="text-slate-500 dark:text-slate-400 text-[10px]">
                                                                                {line.category}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {line.product_detail && (
                                                                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                                                            <span className="text-slate-400">Detail:</span> {line.product_detail}
                                                                        </div>
                                                                    )}
                                                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                                                        {(line.weight_min !== null || line.weight_max !== null) && (
                                                                            <span>
                                                                                Weight: <strong className="text-slate-700 dark:text-slate-200">{line.weight_min ?? '-'} – {line.weight_max ?? '-'} g</strong>
                                                                            </span>
                                                                        )}
                                                                        {(line.size_min || line.size_max) && (
                                                                            <span>
                                                                                Size: <strong className="text-slate-700 dark:text-slate-200">{line.size_min || '-'} – {line.size_max || '-'}</strong>
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {line.note && (
                                                                        <div className="text-[10px] text-slate-400 italic">
                                                                            Note: {line.note}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </td>

                                                        <td className="px-3 py-3 text-center whitespace-nowrap">
                                                            <div className="inline-flex flex-col items-center px-2.5 py-1 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/60">
                                                                <span className="text-sm font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                                                    {line.confirmed_qty}
                                                                </span>
                                                                <span className="text-[10px] text-slate-500">pcs</span>
                                                            </div>
                                                            <div className="mt-1 text-[10px] text-slate-400 tabular-nums">
                                                                Stock: {line.counter_stock} · Sale/Mo: {line.sell_rate}
                                                            </div>
                                                        </td>

                                                        <td className="px-4 py-3 min-w-[240px]">
                                                            <div className="space-y-2">
                                                                {quotes.length > 0 ? (
                                                                    <div className="space-y-1">
                                                                        {quotes.map((ro) => {
                                                                            const sp = ro.supplier_product;
                                                                            return (
                                                                                <div
                                                                                    key={ro.id}
                                                                                    className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 px-2.5 py-1.5"
                                                                                >
                                                                                    <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                                                                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                                                                                        <span className="truncate">
                                                                                            {sp?.supplier?.name || 'Supplier'}
                                                                                        </span>
                                                                                    </div>
                                                                                    {sp && (
                                                                                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                                                                            {sp.detail ? `${sp.detail} · ` : ''}
                                                                                            အလျော့: {sp.youktwat ?? 0}g · လက်ခ: {sp.laukkha ?? 0}
                                                                                            {sp.lead_time_days ? ` · ${sp.lead_time_days}d` : ''}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                ) : (
                                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">
                                                                        No supplier attached
                                                                    </span>
                                                                )}

                                                                {line.can_map_supplier && (
                                                                    <div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setMappingLineId(line.id)}
                                                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition"
                                                                        >
                                                                            <Truck className="w-3.5 h-3.5" />
                                                                            {quotes.length > 0
                                                                                ? `Manage Suppliers (${quotes.length})`
                                                                                : 'Select Supplier'}
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </td>

                                                        <td className="px-4 py-3 text-right whitespace-nowrap">
                                                            <div className="inline-flex items-center justify-end gap-2">
                                                                {line.can_cancel_line && (
                                                                    <AppButton
                                                                        variant="outline"
                                                                        size="sm"
                                                                        title={`Cancel this line from ${line.order_number}`}
                                                                        leftIcon={<XCircle className="w-3.5 h-3.5 text-rose-600" />}
                                                                        onClick={() => {
                                                                            setCancelLineTarget(line);
                                                                            setCancelLineReason('');
                                                                        }}
                                                                    >
                                                                        Cancel
                                                                    </AppButton>
                                                                )}
                                                                <AppButton
                                                                    variant="primary"
                                                                    size="sm"
                                                                    disabled={!canClickRequest}
                                                                    title={requestDisabledHint}
                                                                    leftIcon={<Send className="w-3.5 h-3.5" />}
                                                                    onClick={() => handleRequestLine(line)}
                                                                >
                                                                    {isRequesting ? 'Requesting...' : 'Request'}
                                                                </AppButton>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                ) : supplierQueue.length === 0 ? (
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
                )}
            </div>

            {/* Right Slide-Over Supplier Mapping Drawer (identical to OrderDetail page) */}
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

            {/* Global Todo Drawer when requesting an order that has an active Todo */}
            {readyTodo && (
                <GlobalTodoModal
                    task={readyTodo.activeTodoTask}
                    activeTodo={readyTodo.activeTodo}
                    isOpen={Boolean(readyTodo)}
                    onClose={() => setReadyTodo(null)}
                    defaultPresentation="drawer"
                    hideOpenRelatedDetail
                    statuses={todoStatuses}
                    currentUser={currentUser}
                    onRuleCompleted={() => {
                        setReadyTodo(null);
                        router.reload({ preserveScroll: true });
                    }}
                />
            )}

            {/* Cancel Single Order Line Confirmation Modal */}
            {cancelLineTarget &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                            <div className="px-5 py-4 border-b border-stone-200 dark:border-slate-800">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <XCircle className="w-4 h-4 text-rose-600" />
                                    Cancel Order Line
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                    Cancel{' '}
                                    <strong className="text-slate-800 dark:text-slate-200">
                                        {cancelLineTarget.product_name}
                                    </strong>{' '}
                                    ({cancelLineTarget.confirmed_qty} pcs) from{' '}
                                    <strong className="text-slate-800 dark:text-slate-200">
                                        {cancelLineTarget.order_number}
                                    </strong>
                                    ?
                                </p>
                            </div>
                            <div className="p-5 space-y-2">
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                                    Reason (Optional)
                                </label>
                                <textarea
                                    rows={3}
                                    value={cancelLineReason}
                                    onChange={(e) => setCancelLineReason(e.target.value)}
                                    placeholder="Why is this line being canceled?"
                                    className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                                />
                            </div>
                            <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex items-center justify-end gap-2">
                                <AppButton
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={cancelingLine}
                                    onClick={() => setCancelLineTarget(null)}
                                >
                                    Keep Line
                                </AppButton>
                                <AppButton
                                    type="button"
                                    variant="danger"
                                    size="sm"
                                    disabled={cancelingLine}
                                    leftIcon={<XCircle className="w-3.5 h-3.5" />}
                                    onClick={handleCancelAttachmentLine}
                                >
                                    {cancelingLine ? 'Canceling...' : 'Confirm Cancel Line'}
                                </AppButton>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </AppLayout>
    );
}
