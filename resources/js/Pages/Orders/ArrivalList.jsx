import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { ProductSelect } from '../../Components/UI/ProductSelect';
import {
    ArrowRight,
    ArrowRightLeft,
    ArrowUpDown,
    Building2,
    Calendar,
    CalendarClock,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Copy,
    FileCheck2,
    FileText,
    Layers,
    Link2,
    Loader2,
    Lock,
    MapPin,
    Package,
    Plus,
    RefreshCw,
    Search,
    Trash2,
    Truck,
    X,
} from 'lucide-react';

const PAGE_SIZE = 10;

function PaginationBar({ page, totalItems, pageSize = PAGE_SIZE, onPageChange }) {
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (totalItems <= pageSize) return null;

    const start = (page - 1) * pageSize + 1;
    const end = Math.min(totalItems, page * pageSize);

    const pageNumbers = [];
    const maxVisible = 5;
    let startPage = Math.max(1, page - Math.floor(maxVisible / 2));
    let endPage = Math.min(totalPages, startPage + maxVisible - 1);
    if (endPage - startPage + 1 < maxVisible) {
        startPage = Math.max(1, endPage - maxVisible + 1);
    }
    for (let i = startPage; i <= endPage; i++) {
        pageNumbers.push(i);
    }

    return (
        <div className="px-4 py-3 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                Showing <strong className="text-slate-800 dark:text-slate-200">{start}–{end}</strong> of{' '}
                <strong className="text-slate-800 dark:text-slate-200">{totalItems}</strong>
            </div>
            <div className="inline-flex items-center gap-1">
                <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => onPageChange(page - 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                </button>
                {startPage > 1 && (
                    <>
                        <button
                            type="button"
                            onClick={() => onPageChange(1)}
                            className="w-7 h-7 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 font-semibold tabular-nums"
                        >
                            1
                        </button>
                        {startPage > 2 && <span className="px-1 text-slate-400">…</span>}
                    </>
                )}
                {pageNumbers.map((p) => (
                    <button
                        key={p}
                        type="button"
                        onClick={() => onPageChange(p)}
                        className={`w-7 h-7 rounded-lg border font-semibold tabular-nums transition ${
                            p === page
                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                : 'border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        {p}
                    </button>
                ))}
                {endPage < totalPages && (
                    <>
                        {endPage < totalPages - 1 && <span className="px-1 text-slate-400">…</span>}
                        <button
                            type="button"
                            onClick={() => onPageChange(totalPages)}
                            className="w-7 h-7 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 font-semibold tabular-nums"
                        >
                            {totalPages}
                        </button>
                    </>
                )}
                <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => onPageChange(page + 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                </button>
            </div>
        </div>
    );
}

function createEmptyArrivalLine() {
    return {
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        product_id: '',
        product: null,
        weight_min: '',
        weight_max: '',
        arrived_qty: 1,
        return_qty: 0,
        note: '',
    };
}

function formatGramRange(minW, maxW) {
    if (minW === null || minW === undefined || minW === '') {
        if (maxW === null || maxW === undefined || maxW === '') return '—';
        return `${maxW} g`;
    }
    if (maxW === null || maxW === undefined || maxW === '' || Number(minW) === Number(maxW)) {
        return `${minW} g`;
    }
    return `${minW} – ${maxW} g`;
}

export default function ArrivalList({
    issuedSpos = [],
    openSpos = [],
    estimatedArrivalsByDate = [],
    orderedSummary = { spo_count: 0, total_qty: 0, total_grams: 0 },
    arrivalLines = [],
    suppliers = [],
    branches = [],
    locations = [],
    products = [],
    productFilterOptions = null,
    defaults = {},
    filters = {},
}) {
    const initialTab =
        filters.tab === 'form' ? 'form' : filters.tab === 'list' ? 'list' : 'issued';
    const [activeTab, setActiveTab] = useState(initialTab); // 'issued' | 'list' | 'form'
    const [search, setSearch] = useState(filters.search || '');
    const [selectedEtaDateKey, setSelectedEtaDateKey] = useState(null);

    // Issued SPOs multi-select & pagination
    const [selectedSpoIds, setSelectedSpoIds] = useState(() => new Set());
    const [issuedPage, setIssuedPage] = useState(1);

    // Arrival Mapping tab sort, group-by & pagination
    // Default ON: Available arrival lines first, second is last mapped; OFF: Last arrival sort
    const [prioritizeAvailableSort, setPrioritizeAvailableSort] = useState(true);
    const [arrivalGroupBy, setArrivalGroupBy] = useState('none'); // 'none' | 'supplier' | 'product'
    const [arrivalPage, setArrivalPage] = useState(1);

    const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

    const filteredIssuedSpos = useMemo(() => {
        if (!selectedEtaDateKey) return issuedSpos;
        return issuedSpos.filter((spo) => {
            const key =
                spo.resolved_eta_date ||
                (spo.expected_arrival_date ? String(spo.expected_arrival_date).slice(0, 10) : 'unscheduled');
            return key === selectedEtaDateKey;
        });
    }, [issuedSpos, selectedEtaDateKey]);

    const paginatedIssuedSpos = useMemo(() => {
        const start = (issuedPage - 1) * PAGE_SIZE;
        return filteredIssuedSpos.slice(start, start + PAGE_SIZE);
    }, [filteredIssuedSpos, issuedPage]);

    useEffect(() => {
        setIssuedPage(1);
    }, [selectedEtaDateKey, issuedSpos.length]);

    const sortedArrivalLines = useMemo(() => {
        const copy = [...arrivalLines];
        if (prioritizeAvailableSort) {
            // Default: 1) Available (remaining_qty > 0) first, 2) Last mapped (latest_mapped_at desc), 3) Latest arrival id desc
            copy.sort((a, b) => {
                const aAvail = Number(a.remaining_qty || 0) > 0 ? 1 : 0;
                const bAvail = Number(b.remaining_qty || 0) > 0 ? 1 : 0;
                if (aAvail !== bAvail) return bAvail - aAvail;

                if (aAvail === 0 && bAvail === 0) {
                    const aMappedTs = a.latest_mapped_at ? Date.parse(a.latest_mapped_at) : 0;
                    const bMappedTs = b.latest_mapped_at ? Date.parse(b.latest_mapped_at) : 0;
                    if (aMappedTs !== bMappedTs) return bMappedTs - aMappedTs;
                }

                const aDate = a.arrival_date || '';
                const bDate = b.arrival_date || '';
                if (aDate !== bDate) return bDate.localeCompare(aDate);
                return Number(b.id || 0) - Number(a.id || 0);
            });
        } else {
            // Toggle OFF: Last arrival sort (newest arrival date, then newest id)
            copy.sort((a, b) => {
                const aDate = a.arrival_date || '';
                const bDate = b.arrival_date || '';
                if (aDate !== bDate) return bDate.localeCompare(aDate);
                return Number(b.id || 0) - Number(a.id || 0);
            });
        }
        return copy;
    }, [arrivalLines, prioritizeAvailableSort]);

    const paginatedArrivalLines = useMemo(() => {
        const start = (arrivalPage - 1) * PAGE_SIZE;
        return sortedArrivalLines.slice(start, start + PAGE_SIZE);
    }, [sortedArrivalLines, arrivalPage]);

    const groupedArrivalSections = useMemo(() => {
        if (arrivalGroupBy === 'none') {
            return [{ key: 'all', title: null, lines: paginatedArrivalLines }];
        }
        const map = new Map();
        paginatedArrivalLines.forEach((line) => {
            const key =
                arrivalGroupBy === 'supplier'
                    ? `sup-${line.supplier_id || line.supplier_name || 'unknown'}`
                    : `prod-${line.product_id || line.odoo_reference || line.product_name || 'unknown'}`;
            const title =
                arrivalGroupBy === 'supplier'
                    ? line.supplier_name || 'Unknown Supplier'
                    : `${line.odoo_reference ? `[${line.odoo_reference}] ` : ''}${line.product_name || 'Product'}`;
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    title,
                    lines: [],
                    totalArrived: 0,
                    totalMapped: 0,
                    totalRemaining: 0,
                });
            }
            const g = map.get(key);
            g.lines.push(line);
            g.totalArrived += Number(line.arrived_qty || 0);
            g.totalMapped += Number(line.mapped_qty || 0);
            g.totalRemaining += Number(line.remaining_qty || 0);
        });
        return Array.from(map.values());
    }, [paginatedArrivalLines, arrivalGroupBy]);

    useEffect(() => {
        setArrivalPage(1);
    }, [prioritizeAvailableSort, arrivalGroupBy, arrivalLines.length]);

    const toggleSpoSelection = (spoId) => {
        setSelectedSpoIds((prev) => {
            const next = new Set(prev);
            if (next.has(spoId)) next.delete(spoId);
            else next.add(spoId);
            return next;
        });
    };

    const selectableOnPage = useMemo(
        () => paginatedIssuedSpos.filter((s) => s.status !== 'arrived'),
        [paginatedIssuedSpos]
    );

    const allOnPageSelected =
        selectableOnPage.length > 0 && selectableOnPage.every((s) => selectedSpoIds.has(s.id));

    const toggleSelectAllOnPage = () => {
        setSelectedSpoIds((prev) => {
            const next = new Set(prev);
            if (allOnPageSelected) {
                selectableOnPage.forEach((s) => next.delete(s.id));
            } else {
                selectableOnPage.forEach((s) => next.add(s.id));
            }
            return next;
        });
    };

    const handlePrefillSelectedSpos = () => {
        const ids = Array.from(selectedSpoIds);
        if (ids.length === 0) return;
        const selectedObjects = issuedSpos.filter((s) => selectedSpoIds.has(s.id));
        const uniqueSupplierIds = Array.from(
            new Set(selectedObjects.map((s) => s.supplier_id).filter(Boolean))
        );
        const params = {
            tab: 'form',
            spo_ids: ids.join(','),
        };
        if (uniqueSupplierIds.length === 1) {
            params.supplier_id = uniqueSupplierIds[0];
        }
        setSelectedSpoIds(new Set());
        router.get('/order/arrivals', params, { preserveState: true });
    };

    // New Arrival Form state
    const [supplierId, setSupplierId] = useState(defaults.supplier_id || '');
    const [arrivalDate, setArrivalDate] = useState(
        defaults.arrival_date || new Date().toISOString().slice(0, 10)
    );
    const [receivedBranchId, setReceivedBranchId] = useState(defaults.received_branch_id || '');
    const [receivedLocationId, setReceivedLocationId] = useState(defaults.received_location_id || '');
    const [remark, setRemark] = useState(defaults.remark || '');
    const [selectedFormSpoIds, setSelectedFormSpoIds] = useState(() =>
        Array.isArray(defaults.spo_ids) ? defaults.spo_ids.map((id) => Number(id)) : []
    );
    const [spoCloseModalOpen, setSpoCloseModalOpen] = useState(false);
    const [closeSpoIdsInModal, setCloseSpoIdsInModal] = useState(() => new Set());
    const [formLines, setFormLines] = useState(() => {
        if (Array.isArray(defaults.lines) && defaults.lines.length > 0) {
            return defaults.lines.map((l, idx) => ({
                key: `prefill-${idx}-${Date.now()}`,
                product_id: l.product_id || '',
                product: l.product || null,
                weight_min: l.weight_min ?? '',
                weight_max: l.weight_max ?? '',
                arrived_qty: l.arrived_qty ?? 1,
                return_qty: l.return_qty ?? 0,
                note: l.note || '',
            }));
        }
        return [createEmptyArrivalLine()];
    });
    const [submittingForm, setSubmittingForm] = useState(false);

    // Order Mapping Right Drawer state
    const [mappingArrivalLineId, setMappingArrivalLineId] = useState(null);
    const [eligibleOrders, setEligibleOrders] = useState([]);
    const [loadingEligible, setLoadingEligible] = useState(false);
    const [mapQtyByOrderLine, setMapQtyByOrderLine] = useState({});
    const [mappingOrderLineId, setMappingOrderLineId] = useState(null);
    const [unmappingId, setUnmappingId] = useState(null);

    const activeArrivalLine = useMemo(
        () => arrivalLines.find((l) => l.id === mappingArrivalLineId) || null,
        [arrivalLines, mappingArrivalLineId]
    );

    useEffect(() => {
        const nextTab =
            filters.tab === 'form' ? 'form' : filters.tab === 'list' ? 'list' : 'issued';
        setActiveTab(nextTab);
    }, [filters.tab]);

    useEffect(() => {
        if (
            !defaults?.spo_number &&
            (!Array.isArray(defaults?.spo_ids) || defaults.spo_ids.length === 0) &&
            (!Array.isArray(defaults?.lines) || defaults.lines.length === 0)
        ) {
            return;
        }
        if (defaults.supplier_id) setSupplierId(defaults.supplier_id);
        if (defaults.remark) setRemark(defaults.remark);
        if (Array.isArray(defaults.spo_ids)) {
            setSelectedFormSpoIds(defaults.spo_ids.map((id) => Number(id)));
        }
        if (Array.isArray(defaults.lines) && defaults.lines.length > 0) {
            setFormLines(
                defaults.lines.map((l, idx) => ({
                    key: `prefill-${idx}-${Date.now()}`,
                    product_id: l.product_id || '',
                    product: l.product || null,
                    weight_min: l.weight_min ?? '',
                    weight_max: l.weight_max ?? '',
                    arrived_qty: l.arrived_qty ?? 1,
                    return_qty: l.return_qty ?? 0,
                    note: l.note || '',
                }))
            );
        }
    }, [defaults?.spo_number, defaults?.spo_ids, defaults?.supplier_id, defaults?.remark, defaults?.lines]);

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            const params = {};
            if (search) params.search = search;
            if (activeTab !== 'issued') params.tab = activeTab;
            router.get('/order/arrivals', params, { preserveState: true, replace: true });
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search, activeTab]);

    const loadEligibleOrders = useCallback(async (arrivalLineId, remainingOverride = null) => {
        if (!arrivalLineId) return;
        setLoadingEligible(true);
        try {
            const res = await axios.get(`/order/arrivals/lines/${arrivalLineId}/eligible-orders`);
            const orderLines = res.data?.order_lines || [];
            const remaining =
                remainingOverride !== null
                    ? remainingOverride
                    : Number(res.data?.arrival_line?.remaining_qty ?? 0);

            setEligibleOrders(orderLines);
            setMapQtyByOrderLine((prev) => {
                const next = { ...prev };
                orderLines.forEach((ol) => {
                    const suggested = Math.max(
                        1,
                        Math.min(remaining > 0 ? remaining : 1, ol.remaining_needed > 0 ? ol.remaining_needed : ol.target_qty || 1)
                    );
                    next[ol.id] = remaining > 0 ? Math.min(suggested, remaining) : 0;
                });
                return next;
            });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to load eligible order lines.');
            setEligibleOrders([]);
        } finally {
            setLoadingEligible(false);
        }
    }, []);

    useEffect(() => {
        if (!mappingArrivalLineId) return;
        loadEligibleOrders(mappingArrivalLineId);
    }, [mappingArrivalLineId, loadEligibleOrders]);

    useEffect(() => {
        if (!mappingArrivalLineId) return;
        const onKey = (e) => {
            if (e.key === 'Escape') setMappingArrivalLineId(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [mappingArrivalLineId]);

    const summary = useMemo(() => {
        let totalArrived = 0;
        let totalMapped = 0;
        let totalReturn = 0;
        arrivalLines.forEach((l) => {
            totalArrived += Number(l.arrived_qty || 0);
            totalMapped += Number(l.mapped_qty || 0);
            totalReturn += Number(l.return_qty || 0);
        });
        return {
            lineCount: arrivalLines.length,
            totalArrived,
            totalMapped,
            totalRemaining: Math.max(0, totalArrived - totalMapped),
            totalReturn,
        };
    }, [arrivalLines]);

    const updateFormLine = (key, patch) => {
        setFormLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    };

    const duplicateFormLine = (line) => {
        setFormLines((prev) => [
            ...prev,
            {
                ...line,
                key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            },
        ]);
    };

    const removeFormLine = (key) => {
        setFormLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
    };

    const availableOpenSposForForm = useMemo(() => {
        const selectedSet = new Set(selectedFormSpoIds);
        return openSpos.filter((s) => {
            if (selectedSet.has(Number(s.id))) return false;
            if (supplierId && Number(s.supplier_id) !== Number(supplierId)) return false;
            return true;
        });
    }, [openSpos, selectedFormSpoIds, supplierId]);

    const selectedFormSpoObjects = useMemo(() => {
        const byId = new Map(openSpos.map((s) => [Number(s.id), s]));
        return selectedFormSpoIds.map((id) => byId.get(Number(id))).filter(Boolean);
    }, [openSpos, selectedFormSpoIds]);

    const executeSaveArrival = async (closeSpoIds = []) => {
        setSubmittingForm(true);
        try {
            const payload = {
                supplier_id: Number(supplierId),
                arrival_date: arrivalDate,
                received_branch_id: Number(receivedBranchId),
                received_location_id: Number(receivedLocationId),
                remark: remark.trim() || null,
                supplier_purchase_order_ids: selectedFormSpoIds,
                close_spo_ids: closeSpoIds,
                lines: formLines.map((l) => ({
                    product_id: Number(l.product_id),
                    weight_min: l.weight_min === '' ? null : Number(l.weight_min),
                    weight_max: l.weight_max === '' ? null : Number(l.weight_max),
                    arrived_qty: Number(l.arrived_qty),
                    return_qty: Number(l.return_qty || 0),
                    note: l.note.trim() || null,
                })),
            };

            const res = await axios.post('/order/arrivals', payload);
            toast.success(res.data?.message || 'Arrival recorded.');
            setSpoCloseModalOpen(false);
            setCloseSpoIdsInModal(new Set());
            setSelectedFormSpoIds([]);
            setRemark('');
            setFormLines([createEmptyArrivalLine()]);
            setActiveTab('list');
            router.reload({ preserveScroll: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to record arrival.';
            toast.error(msg);
        } finally {
            setSubmittingForm(false);
        }
    };

    const handleSubmitArrival = async (e) => {
        e.preventDefault();
        if (!supplierId) {
            toast.error('Please select a supplier.');
            return;
        }
        if (!receivedBranchId || !receivedLocationId) {
            toast.error('Please select received branch and location.');
            return;
        }

        const invalidLine = formLines.find(
            (l) => !l.product_id || Number(l.arrived_qty || 0) < 1 || Number(l.return_qty || 0) > Number(l.arrived_qty || 0)
        );
        if (invalidLine) {
            toast.error('Each line requires a product, Arrived Qty >= 1, and Return Qty <= Arrived Qty.');
            return;
        }

        // If one or more Supplier POs are referenced, ask the user whether to fully close them
        if (selectedFormSpoIds.length > 0) {
            setCloseSpoIdsInModal(new Set(selectedFormSpoIds));
            setSpoCloseModalOpen(true);
            return;
        }

        await executeSaveArrival([]);
    };

    const handleMapOrderLine = async (orderLine) => {
        if (!activeArrivalLine || mappingOrderLineId !== null) return;
        const remaining = Number(activeArrivalLine.remaining_qty || 0);
        const qty = Number(mapQtyByOrderLine[orderLine.id] || 0);

        if (remaining <= 0) {
            toast.error('No remaining arrival qty available to map.');
            return;
        }
        if (qty <= 0) {
            toast.error('Please enter a valid quantity to map.');
            return;
        }
        if (qty > remaining) {
            toast.error(`Cannot exceed remaining arrival qty (${remaining} pcs).`);
            return;
        }

        setMappingOrderLineId(orderLine.id);
        try {
            const res = await axios.post(`/order/arrivals/lines/${activeArrivalLine.id}/map`, {
                order_line_id: orderLine.id,
                mapped_qty: qty,
            });
            toast.success(res.data?.message || 'Mapped to order line.');
            const nextRemaining = Math.max(0, remaining - qty);
            await loadEligibleOrders(activeArrivalLine.id, nextRemaining);
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to map arrival to order line.');
        } finally {
            setMappingOrderLineId(null);
        }
    };

    const handleUnmap = async (mappingId) => {
        if (unmappingId !== null) return;
        setUnmappingId(mappingId);
        try {
            const res = await axios.delete(`/order/arrivals/mappings/${mappingId}`);
            toast.success(res.data?.message || 'Mapping removed.');
            if (mappingArrivalLineId) {
                await loadEligibleOrders(mappingArrivalLineId);
            }
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to remove mapping.');
        } finally {
            setUnmappingId(null);
        }
    };

    return (
        <AppLayout
            title="Order Arrivals"
            fullWidth
            header={
                <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                        Arrivals &amp; Order Fulfillment Mapping
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Record warehouse arrivals, map arrived quantities to branch orders, and transfer to requester branch on order close.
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
                            placeholder="Search SPO, arrival, supplier, product..."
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
                        variant={activeTab === 'form' ? 'outline' : 'primary'}
                        size="sm"
                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                        onClick={() => setActiveTab((t) => (t === 'form' ? 'list' : 'form'))}
                    >
                        {activeTab === 'form' ? 'View Arrivals' : 'Record Arrival'}
                    </AppButton>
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
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Package className="w-4 h-4 text-indigo-500" />
                            Arrival Lines
                        </div>
                        <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                            {summary.lineCount}
                        </div>
                    </div>
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Truck className="w-4 h-4 text-sky-500" />
                            Total Arrived Qty
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-2">
                            <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                                {summary.totalArrived} pcs
                            </span>
                            {summary.totalReturn > 0 && (
                                <span className="text-[11px] font-semibold text-rose-500">
                                    ({summary.totalReturn} return)
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            Mapped to Orders
                        </div>
                        <div className="mt-1.5 text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {summary.totalMapped} pcs
                        </div>
                    </div>
                    <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-4">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <Link2 className="w-4 h-4 text-amber-500" />
                            Remaining Unmapped
                        </div>
                        <div className="mt-1.5 text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                            {summary.totalRemaining} pcs
                        </div>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={() => setActiveTab('issued')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                            activeTab === 'issued'
                                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        Issued Supplier POs ({issuedSpos.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('list')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                            activeTab === 'list'
                                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        Arrival List &amp; Order Mapping ({arrivalLines.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('form')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                            activeTab === 'form'
                                ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        + Record New Arrival
                    </button>
                </div>

                {activeTab === 'issued' ? (
                    <div className="space-y-4">
                        {/* Estimated Arrival Schedule by Date */}
                        {estimatedArrivalsByDate.length > 0 && (
                            <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                        <CalendarClock className="w-4 h-4 text-indigo-500" />
                                        <span>Estimated Arrival Dates &amp; Total Grams</span>
                                    </div>
                                    <div className="flex items-center gap-3 text-xs">
                                        <span className="text-[11px] font-medium text-slate-400">
                                            {orderedSummary.spo_count} SPO · {orderedSummary.total_qty} pcs ·{' '}
                                            {Number(orderedSummary.total_grams || 0).toLocaleString()} g
                                        </span>
                                        {selectedEtaDateKey && (
                                            <button
                                                type="button"
                                                onClick={() => setSelectedEtaDateKey(null)}
                                                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                            >
                                                Show All Dates ({issuedSpos.length})
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                                    {estimatedArrivalsByDate.map((bucket) => {
                                        const isActive = selectedEtaDateKey === bucket.date_key;
                                        const isOverdue = bucket.date && bucket.date < todayStr;
                                        return (
                                            <button
                                                key={bucket.date_key}
                                                type="button"
                                                onClick={() =>
                                                    setSelectedEtaDateKey((prev) =>
                                                        prev === bucket.date_key ? null : bucket.date_key
                                                    )
                                                }
                                                className={`text-left rounded-xl border p-3 transition ${
                                                    isActive
                                                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-2 ring-indigo-500/20'
                                                        : isOverdue
                                                          ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 hover:border-rose-300'
                                                          : 'border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/40 hover:border-indigo-300'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span
                                                        className={`text-xs font-bold tabular-nums ${
                                                            isOverdue
                                                                ? 'text-rose-700 dark:text-rose-300'
                                                                : bucket.date
                                                                  ? 'text-slate-900 dark:text-white'
                                                                  : 'text-slate-500'
                                                        }`}
                                                    >
                                                        {bucket.date || 'No ETA Set'}
                                                    </span>
                                                    {isOverdue && (
                                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300">
                                                            Late
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="mt-1 text-base font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                                                    {Number(bucket.total_grams || 0).toLocaleString()} g
                                                </div>
                                                <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                                                    {bucket.spo_count} SPO · {bucket.total_qty} pcs
                                                    {bucket.suppliers?.length > 0
                                                        ? ` · ${bucket.suppliers.slice(0, 2).join(', ')}${bucket.suppliers.length > 2 ? ` +${bucket.suppliers.length - 2}` : ''}`
                                                        : ''}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Multi-select Prefill Bar */}
                        {selectedSpoIds.size > 0 && (
                            <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="font-semibold text-indigo-800 dark:text-indigo-200">
                                    {selectedSpoIds.size} Supplier PO(s) selected for multi-line receiving
                                </div>
                                <div className="flex items-center gap-2">
                                    <AppButton
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setSelectedSpoIds(new Set())}
                                    >
                                        Clear
                                    </AppButton>
                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                                        onClick={handlePrefillSelectedSpos}
                                    >
                                        Prefill to Receive Form ({selectedSpoIds.size})
                                    </AppButton>
                                </div>
                            </div>
                        )}

                        {/* Issued Supplier POs Table */}
                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                    <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                        <tr>
                                            <th className="px-3 py-3 text-center w-10">
                                                <input
                                                    type="checkbox"
                                                    checked={allOnPageSelected}
                                                    onChange={toggleSelectAllOnPage}
                                                    title="Select all on this page"
                                                    className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                                                />
                                            </th>
                                            <th className="px-4 py-3 text-left font-semibold">SPO Number</th>
                                            <th className="px-4 py-3 text-left font-semibold">Supplier</th>
                                            <th className="px-3 py-3 text-right font-semibold">Lines</th>
                                            <th className="px-3 py-3 text-right font-semibold">Total Qty</th>
                                            <th className="px-3 py-3 text-right font-semibold">Total Grams</th>
                                            <th className="px-3 py-3 text-left font-semibold">Ordered Date</th>
                                            <th className="px-3 py-3 text-left font-semibold">Expected ETA</th>
                                            <th className="px-3 py-3 text-left font-semibold">Created By</th>
                                            <th className="px-3 py-3 text-left font-semibold">Status</th>
                                            <th className="px-4 py-3 text-right font-semibold">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {paginatedIssuedSpos.map((spo) => {
                                            const displayEta =
                                                spo.resolved_eta_date ||
                                                (spo.expected_arrival_date
                                                    ? String(spo.expected_arrival_date).slice(0, 10)
                                                    : null);
                                            const isSelected = selectedSpoIds.has(spo.id);
                                            const isFullyClosed = spo.status === 'arrived';
                                            return (
                                                <tr
                                                    key={spo.id}
                                                    className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 ${
                                                        isSelected ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                                                    }`}
                                                >
                                                    <td className="px-3 py-3 text-center">
                                                        <input
                                                            type="checkbox"
                                                            checked={isSelected}
                                                            disabled={isFullyClosed}
                                                            title={
                                                                isFullyClosed
                                                                    ? 'Fully closed — no remaining arrival reference'
                                                                    : 'Select for multi-line receive'
                                                            }
                                                            onChange={() => !isFullyClosed && toggleSpoSelection(spo.id)}
                                                            className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-35 disabled:cursor-not-allowed"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3 font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                                                        <Link
                                                            href={`/order/arrivals/spo/${spo.id}/slip`}
                                                            className="inline-flex items-center gap-1.5 hover:underline"
                                                            title="View A4 Order Slip"
                                                        >
                                                            <FileCheck2 className="w-3.5 h-3.5" />
                                                            {spo.spo_number}
                                                        </Link>
                                                    </td>
                                                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                                        {spo.supplier?.name || '-'}
                                                    </td>
                                                    <td className="px-3 py-3 text-right tabular-nums">
                                                        {spo.lines_count ?? 0}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-semibold tabular-nums">
                                                        {spo.total_qty}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-bold text-amber-600 tabular-nums">
                                                        {Number(spo.total_grams || 0).toLocaleString()} g
                                                    </td>
                                                    <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                        {spo.ordered_at
                                                            ? new Date(spo.ordered_at).toLocaleDateString()
                                                            : '-'}
                                                    </td>
                                                    <td className="px-3 py-3 whitespace-nowrap text-emerald-700 dark:text-emerald-400 font-medium">
                                                        {displayEta || '—'}
                                                    </td>
                                                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                                                        {spo.created_by?.name || '-'}
                                                    </td>
                                                    <td className="px-3 py-3">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                                                                spo.status === 'arrived'
                                                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                    : spo.status === 'partial_arrived'
                                                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                            }`}
                                                        >
                                                            {String(spo.status || 'ordered').replace('_', ' ')}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-right whitespace-nowrap">
                                                        <div className="inline-flex items-center justify-end gap-2">
                                                            <Link
                                                                href={`/order/arrivals/spo/${spo.id}/slip`}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition"
                                                                title="View A4 Order Slip"
                                                            >
                                                                <FileText className="w-3.5 h-3.5" />
                                                                Order Slip
                                                            </Link>
                                                            {isFullyClosed ? (
                                                                <span
                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold"
                                                                    title="Fully closed — no remaining arrival reference"
                                                                >
                                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                                    Closed
                                                                </span>
                                                            ) : (
                                                                <Link
                                                                    href={`/order/arrivals?tab=form&spo_id=${spo.id}${spo.supplier_id ? `&supplier_id=${spo.supplier_id}` : ''}${spo.spo_number ? `&spo=${encodeURIComponent(spo.spo_number)}` : ''}`}
                                                                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                                >
                                                                    Receive / Return
                                                                    <ArrowRight className="w-3.5 h-3.5" />
                                                                </Link>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {filteredIssuedSpos.length === 0 && (
                                            <tr>
                                                <td colSpan={11} className="py-10 text-center text-slate-400">
                                                    No Supplier Purchase Orders issued yet.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            <PaginationBar
                                page={issuedPage}
                                totalItems={filteredIssuedSpos.length}
                                onPageChange={setIssuedPage}
                            />
                        </div>
                    </div>
                ) : activeTab === 'form' ? (
                    <form onSubmit={handleSubmitArrival} className="space-y-5">
                        {/* Top Header Card */}
                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Arrival Details
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Supplier Name <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        required
                                        value={supplierId}
                                        onChange={(e) => setSupplierId(e.target.value)}
                                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    >
                                        <option value="">Select supplier...</option>
                                        {suppliers.map((s) => (
                                            <option key={s.id} value={s.id}>
                                                {s.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Arrival Date <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="date"
                                        required
                                        value={arrivalDate}
                                        onChange={(e) => setArrivalDate(e.target.value)}
                                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Received Branch <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        required
                                        value={receivedBranchId}
                                        onChange={(e) => setReceivedBranchId(e.target.value)}
                                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    >
                                        <option value="">Select branch...</option>
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Received Location <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        required
                                        value={receivedLocationId}
                                        onChange={(e) => setReceivedLocationId(e.target.value)}
                                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    >
                                        <option value="">Select location (e.g. Main Warehouse)...</option>
                                        {locations.map((loc) => (
                                            <option key={loc.id} value={loc.id}>
                                                {loc.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {/* Linked Supplier Order Numbers (Multi-SPO reference) */}
                            <div className="space-y-2 pt-1 border-t border-stone-100 dark:border-slate-800">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                        Referenced Supplier Order Numbers (SPO) — Optional
                                    </label>
                                    <span className="text-[11px] text-slate-400">
                                        Only open (non-closed) SPOs can be referenced
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    {selectedFormSpoObjects.map((spo) => (
                                        <span
                                            key={spo.id}
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
                                        >
                                            <FileCheck2 className="w-3.5 h-3.5" />
                                            <span>{spo.spo_number}</span>
                                            <span className="text-[10px] font-normal text-indigo-500">
                                                ({spo.total_qty} pcs)
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setSelectedFormSpoIds((prev) =>
                                                        prev.filter((id) => Number(id) !== Number(spo.id))
                                                    )
                                                }
                                                className="ml-0.5 rounded p-0.5 hover:bg-indigo-200/70 dark:hover:bg-indigo-900"
                                                title="Remove SPO reference"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </span>
                                    ))}

                                    <select
                                        value=""
                                        onChange={(e) => {
                                            const chosenId = Number(e.target.value);
                                            if (!chosenId) return;
                                            setSelectedFormSpoIds((prev) =>
                                                prev.includes(chosenId) ? prev : [...prev, chosenId]
                                            );
                                            const chosen = openSpos.find((s) => Number(s.id) === chosenId);
                                            if (chosen && !supplierId && chosen.supplier_id) {
                                                setSupplierId(String(chosen.supplier_id));
                                            }
                                        }}
                                        className="h-8 px-2.5 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    >
                                        <option value="">
                                            {availableOpenSposForForm.length > 0
                                                ? '+ Add Supplier PO Number...'
                                                : 'No more open SPOs available'}
                                        </option>
                                        {availableOpenSposForForm.map((spo) => (
                                            <option key={spo.id} value={spo.id}>
                                                {spo.spo_number} · {spo.supplier_name} ({spo.total_qty} pcs
                                                {spo.status === 'partial_arrived' ? ' · Partial' : ''})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                    Remark (Optional)
                                </label>
                                <input
                                    type="text"
                                    value={remark}
                                    onChange={(e) => setRemark(e.target.value)}
                                    placeholder="Delivery voucher #, batch note, etc..."
                                    className="w-full h-9 px-3 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                />
                            </div>
                        </div>

                        {/* Arrival Product Lines Card */}
                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                            <div className="px-5 py-3.5 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                        Arrived Products ({formLines.length})
                                    </span>
                                    {defaults.spo_number && Array.isArray(defaults.lines) && defaults.lines.length > 0 && (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60">
                                            Prefilled from {defaults.spo_number}
                                        </span>
                                    )}
                                </div>
                                <AppButton
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                                    onClick={() => setFormLines((prev) => [...prev, createEmptyArrivalLine()])}
                                >
                                    Add Product Line
                                </AppButton>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                    <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                        <tr>
                                            <th className="px-3 py-2.5 text-left font-semibold w-10">#</th>
                                            <th className="px-3 py-2.5 text-left font-semibold min-w-[260px]">
                                                Product Name <span className="text-rose-500">*</span>
                                            </th>
                                            <th className="px-3 py-2.5 text-left font-semibold min-w-[180px]">
                                                Gram Range (g)
                                            </th>
                                            <th className="px-3 py-2.5 text-center font-semibold w-28">
                                                Arrived Qty <span className="text-rose-500">*</span>
                                            </th>
                                            <th className="px-3 py-2.5 text-center font-semibold w-28">
                                                Return Qty
                                            </th>
                                            <th className="px-3 py-2.5 text-left font-semibold min-w-[160px]">
                                                Note
                                            </th>
                                            <th className="px-3 py-2.5 text-right font-semibold w-20">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {formLines.map((line, idx) => (
                                            <tr key={line.key} className="align-top">
                                                <td className="px-3 py-3 font-semibold text-slate-400 tabular-nums">
                                                    {idx + 1}
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <ProductSelect
                                                        initialProducts={products}
                                                        initialFilterOptions={productFilterOptions}
                                                        value={line.product_id}
                                                        selectedProduct={line.product}
                                                        clearable={false}
                                                        showFilters
                                                        className="min-w-[240px]"
                                                        onChange={(p) =>
                                                            updateFormLine(line.key, {
                                                                product_id: p?.id || '',
                                                                product: p || null,
                                                            })
                                                        }
                                                    />
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <div className="flex items-center gap-1.5">
                                                        <input
                                                            type="number"
                                                            step="0.001"
                                                            min={0}
                                                            placeholder="Min g"
                                                            value={line.weight_min}
                                                            onChange={(e) =>
                                                                updateFormLine(line.key, { weight_min: e.target.value })
                                                            }
                                                            className="w-20 h-9 px-2 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                        />
                                                        <span className="text-slate-400">–</span>
                                                        <input
                                                            type="number"
                                                            step="0.001"
                                                            min={0}
                                                            placeholder="Max g"
                                                            value={line.weight_max}
                                                            onChange={(e) =>
                                                                updateFormLine(line.key, { weight_max: e.target.value })
                                                            }
                                                            className="w-20 h-9 px-2 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                        />
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2.5 text-center">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        required
                                                        value={line.arrived_qty}
                                                        onChange={(e) =>
                                                            updateFormLine(line.key, { arrived_qty: e.target.value })
                                                        }
                                                        className="w-20 h-9 px-2 text-center text-xs font-bold rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 tabular-nums"
                                                    />
                                                </td>
                                                <td className="px-3 py-2.5 text-center">
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={line.arrived_qty || 0}
                                                        value={line.return_qty}
                                                        onChange={(e) =>
                                                            updateFormLine(line.key, { return_qty: e.target.value })
                                                        }
                                                        className="w-20 h-9 px-2 text-center text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                    />
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <input
                                                        type="text"
                                                        value={line.note}
                                                        onChange={(e) =>
                                                            updateFormLine(line.key, { note: e.target.value })
                                                        }
                                                        placeholder="Line note..."
                                                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                                    />
                                                </td>
                                                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            title="Duplicate line"
                                                            onClick={() => duplicateFormLine(line)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                                                        >
                                                            <Copy className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title="Remove line"
                                                            disabled={formLines.length <= 1}
                                                            onClick={() => removeFormLine(line.key)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex items-center justify-end gap-2">
                                <AppButton
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setActiveTab('list')}
                                >
                                    Cancel
                                </AppButton>
                                <AppButton
                                    type="submit"
                                    variant="primary"
                                    size="sm"
                                    disabled={submittingForm}
                                    leftIcon={
                                        submittingForm ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                        )
                                    }
                                >
                                    {submittingForm ? 'Saving Arrival...' : 'Save Arrival'}
                                </AppButton>
                            </div>
                        </div>
                    </form>
                ) : arrivalLines.length === 0 ? (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
                        <Package className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                            No arrivals recorded yet
                        </h3>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                            Record incoming supplier shipments to your warehouse first, then map arrived quantities to specific branch order lines.
                        </p>
                        <div>
                            <AppButton
                                variant="primary"
                                size="sm"
                                leftIcon={<Plus className="w-3.5 h-3.5" />}
                                onClick={() => setActiveTab('form')}
                            >
                                Record First Arrival
                            </AppButton>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {/* Sort Toggle & Group By Controls */}
                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="flex flex-wrap items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() => setPrioritizeAvailableSort((v) => !v)}
                                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border font-semibold transition ${
                                        prioritizeAvailableSort
                                            ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                                            : 'border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-stone-50'
                                    }`}
                                >
                                    <ArrowUpDown className="w-3.5 h-3.5" />
                                    <span>
                                        {prioritizeAvailableSort
                                            ? 'Sort: Available First → Last Mapped'
                                            : 'Sort: Last Arrival First'}
                                    </span>
                                    <span
                                        className={`ml-1 inline-flex h-4 w-7 items-center rounded-full p-0.5 transition ${
                                            prioritizeAvailableSort
                                                ? 'bg-indigo-600 justify-end'
                                                : 'bg-slate-300 dark:bg-slate-600 justify-start'
                                        }`}
                                    >
                                        <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                                    </span>
                                </button>
                            </div>

                            <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                                    <Layers className="w-3.5 h-3.5" />
                                    Group by:
                                </span>
                                <div className="inline-flex rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-100 dark:bg-slate-800 p-0.5">
                                    {[
                                        { id: 'none', label: 'None' },
                                        { id: 'supplier', label: 'Supplier' },
                                        { id: 'product', label: 'Product' },
                                    ].map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => setArrivalGroupBy(opt.id)}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                                                arrivalGroupBy === opt.id
                                                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                    <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                        <tr>
                                            <th className="px-4 py-3 text-left font-semibold">Arrival / Supplier / Location</th>
                                            <th className="px-4 py-3 text-left font-semibold">Product &amp; Gram Range</th>
                                            <th className="px-3 py-3 text-center font-semibold">Arrived / Return</th>
                                            <th className="px-3 py-3 text-center font-semibold">Mapping Quota</th>
                                            <th className="px-4 py-3 text-left font-semibold">Mapped Orders</th>
                                            <th className="px-4 py-3 text-right font-semibold">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {groupedArrivalSections.map((section) => (
                                            <React.Fragment key={section.key}>
                                                {section.title && (
                                                    <tr className="bg-indigo-50/70 dark:bg-indigo-950/30 border-y border-indigo-100 dark:border-indigo-900/50">
                                                        <td colSpan={6} className="px-4 py-2">
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <span className="font-bold text-indigo-800 dark:text-indigo-200 inline-flex items-center gap-1.5">
                                                                    {arrivalGroupBy === 'supplier' ? (
                                                                        <Truck className="w-3.5 h-3.5" />
                                                                    ) : (
                                                                        <Package className="w-3.5 h-3.5" />
                                                                    )}
                                                                    {section.title}
                                                                </span>
                                                                <span className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                                                    {section.lines.length} line(s) · Arrived:{' '}
                                                                    <strong>{section.totalArrived}</strong> · Mapped:{' '}
                                                                    <strong className="text-emerald-700 dark:text-emerald-400">
                                                                        {section.totalMapped}
                                                                    </strong>{' '}
                                                                    · Remaining:{' '}
                                                                    <strong className="text-amber-700 dark:text-amber-400">
                                                                        {section.totalRemaining}
                                                                    </strong>
                                                                </span>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                                {section.lines.map((line) => {
                                                    const pct =
                                                        line.arrived_qty > 0
                                                            ? Math.min(100, Math.round((line.mapped_qty / line.arrived_qty) * 100))
                                                            : 0;

                                                    return (
                                                        <tr
                                                            key={line.id}
                                                            className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 align-top"
                                                        >
                                                            <td className="px-4 py-3 whitespace-nowrap space-y-1">
                                                                <div className="flex items-center gap-1.5">
                                                                    <Link
                                                                        href={`/order/arrivals/${line.product_arrival_id}/slip`}
                                                                        className="font-bold text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                                                                        title="View A4 Arrival Slip"
                                                                    >
                                                                        <FileText className="w-3.5 h-3.5" />
                                                                        {line.arrival_number}
                                                                    </Link>
                                                                </div>
                                                                {Array.isArray(line.spo_links) && line.spo_links.length > 0 && (
                                                                    <div className="flex flex-wrap gap-1">
                                                                        {line.spo_links.map((sl) => (
                                                                            <Link
                                                                                key={sl.id}
                                                                                href={`/order/arrivals/spo/${sl.id}/slip`}
                                                                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 text-[10px] font-semibold hover:underline"
                                                                                title={
                                                                                    sl.is_fully_closed || sl.status === 'arrived'
                                                                                        ? `${sl.spo_number} (Fully Closed)`
                                                                                        : sl.spo_number
                                                                                }
                                                                            >
                                                                                <FileCheck2 className="w-2.5 h-2.5" />
                                                                                {sl.spo_number}
                                                                            </Link>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                                                    <Truck className="w-3 h-3 text-slate-400" />
                                                                    <span>{line.supplier_name}</span>
                                                                </div>
                                                                <div className="flex items-center gap-1 text-[10px] text-slate-500">
                                                                    <Calendar className="w-3 h-3 text-slate-400" />
                                                                    <span>{line.arrival_date || '-'}</span>
                                                                </div>
                                                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60 text-[10px] font-semibold">
                                                                    <MapPin className="w-3 h-3" />
                                                                    <span>
                                                                        {line.received_branch_name} · {line.received_location_name}
                                                                    </span>
                                                                </div>
                                                            </td>

                                                            <td className="px-4 py-3 min-w-[240px]">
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
                                                                    <div className="min-w-0 space-y-0.5">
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
                                                                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                                                            {line.gold_type && (
                                                                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold">
                                                                                    {line.gold_type}
                                                                                </span>
                                                                            )}
                                                                            {line.item_name && <span>{line.item_name}</span>}
                                                                        </div>
                                                                        <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                                                            Gram: <strong>{formatGramRange(line.weight_min, line.weight_max)}</strong>
                                                                        </div>
                                                                        {line.note && (
                                                                            <div className="text-[10px] text-slate-400 italic">
                                                                                {line.note}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </td>

                                                            <td className="px-3 py-3 text-center whitespace-nowrap tabular-nums">
                                                                <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                                                                    {line.arrived_qty} pcs
                                                                </div>
                                                                {line.return_qty > 0 && (
                                                                    <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                                                                        Return: {line.return_qty}
                                                                    </div>
                                                                )}
                                                            </td>

                                                            <td className="px-3 py-3 text-center whitespace-nowrap min-w-[130px]">
                                                                <div className="text-xs font-bold tabular-nums text-slate-800 dark:text-slate-200">
                                                                    {line.mapped_qty} / {line.arrived_qty} mapped
                                                                </div>
                                                                <div className="w-full h-1.5 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden my-1">
                                                                    <div
                                                                        className={`h-full rounded-full transition-all ${
                                                                            line.remaining_qty === 0
                                                                                ? 'bg-emerald-500'
                                                                                : 'bg-indigo-500'
                                                                        }`}
                                                                        style={{ width: `${pct}%` }}
                                                                    />
                                                                </div>
                                                                <span
                                                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                        line.remaining_qty === 0
                                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                    }`}
                                                                >
                                                                    {line.remaining_qty === 0
                                                                        ? 'Fully Mapped'
                                                                        : `${line.remaining_qty} pcs left`}
                                                                </span>
                                                            </td>

                                                            <td className="px-4 py-3 min-w-[240px]">
                                                                {(line.mappings || []).length === 0 ? (
                                                                    <span className="text-[11px] text-slate-400">
                                                                        Not mapped to any order yet
                                                                    </span>
                                                                ) : (
                                                                    <div className="space-y-1.5">
                                                                        {line.mappings.map((m) => (
                                                                            <div
                                                                                key={m.id}
                                                                                className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-800/50 px-2.5 py-1.5"
                                                                            >
                                                                                <div className="min-w-0">
                                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                                        <Link
                                                                                            href={`/order/orders/${m.order_id}`}
                                                                                            className="font-bold text-indigo-700 dark:text-indigo-300 hover:underline"
                                                                                        >
                                                                                            {m.order_number}
                                                                                        </Link>
                                                                                        <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                                                                                            {m.mapped_qty} pcs
                                                                                        </span>
                                                                                        {m.transferred_at ? (
                                                                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[9px] font-bold">
                                                                                                <ArrowRightLeft className="w-2.5 h-2.5" />
                                                                                                Transferred
                                                                                            </span>
                                                                                        ) : (
                                                                                            <span className="px-1.5 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px] font-semibold">
                                                                                                {m.order_status_name}
                                                                                            </span>
                                                                                        )}
                                                                                    </div>
                                                                                    <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                                                                                        <Building2 className="w-2.5 h-2.5" />
                                                                                        <span>{m.requester_branch_name}</span>
                                                                                        {m.transferred_to_location_name && (
                                                                                            <span>→ {m.transferred_to_location_name}</span>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                                {m.can_unmap ? (
                                                                                    <button
                                                                                        type="button"
                                                                                        title="Remove mapping"
                                                                                        disabled={unmappingId === m.id}
                                                                                        onClick={() => handleUnmap(m.id)}
                                                                                        className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600 shrink-0"
                                                                                    >
                                                                                        <X className="w-3 h-3" />
                                                                                    </button>
                                                                                ) : (
                                                                                    <span
                                                                                        title="Locked: order is closed or transferred"
                                                                                        className="p-1 text-slate-300 dark:text-slate-600 shrink-0"
                                                                                    >
                                                                                        <Lock className="w-3 h-3" />
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </td>

                                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                                <div className="inline-flex items-center justify-end gap-2">
                                                                    <Link
                                                                        href={`/order/arrivals/${line.product_arrival_id}/slip`}
                                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition"
                                                                        title="View A4 Arrival Slip"
                                                                    >
                                                                        <FileText className="w-3.5 h-3.5" />
                                                                        Slip
                                                                    </Link>
                                                                    <AppButton
                                                                        variant={line.remaining_qty > 0 ? 'primary' : 'outline'}
                                                                        size="sm"
                                                                        leftIcon={<Link2 className="w-3.5 h-3.5" />}
                                                                        onClick={() => setMappingArrivalLineId(line.id)}
                                                                    >
                                                                        {line.remaining_qty > 0 ? 'Map to Orders' : 'View Mappings'}
                                                                    </AppButton>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </React.Fragment>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <PaginationBar
                                page={arrivalPage}
                                totalItems={sortedArrivalLines.length}
                                onPageChange={setArrivalPage}
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* Right Slide-Over Order Mapping Drawer */}
            {mappingArrivalLineId !== null && activeArrivalLine && typeof document !== 'undefined'
                ? createPortal(
                      <>
                          <div
                              onClick={() => setMappingArrivalLineId(null)}
                              className="fixed inset-0 !m-0 z-[1400] bg-slate-900/35 dark:bg-black/55 backdrop-blur-sm"
                          />
                          <aside
                              aria-label="Map Arrival to Orders"
                              className="fixed top-0 right-0 bottom-0 !m-0 z-[1410] w-full max-w-2xl bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col"
                          >
                              {/* Drawer Header */}
                              <div className="px-5 py-4 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                      <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                                          <Link
                                              href={`/order/arrivals/${activeArrivalLine.product_arrival_id}/slip`}
                                              className="hover:underline inline-flex items-center gap-1"
                                              title="View A4 Arrival Slip"
                                          >
                                              <FileText className="w-3 h-3" />
                                              {activeArrivalLine.arrival_number}
                                          </Link>
                                          <span>·</span>
                                          <span>{activeArrivalLine.supplier_name}</span>
                                      </div>
                                      <h2 className="text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
                                          {activeArrivalLine.odoo_reference && `[${activeArrivalLine.odoo_reference}] `}
                                          {activeArrivalLine.product_name}
                                      </h2>
                                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                          <span>
                                              Gram: <strong>{formatGramRange(activeArrivalLine.weight_min, activeArrivalLine.weight_max)}</strong>
                                          </span>
                                          <span>·</span>
                                          <span className="inline-flex items-center gap-1">
                                              <MapPin className="w-3 h-3 text-sky-500" />
                                              {activeArrivalLine.received_branch_name} ({activeArrivalLine.received_location_name})
                                          </span>
                                      </div>
                                  </div>
                                  <button
                                      type="button"
                                      onClick={() => setMappingArrivalLineId(null)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700"
                                  >
                                      <X className="w-4 h-4" />
                                  </button>
                              </div>

                              {/* Quota Strip */}
                              <div className="px-5 py-3 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-4 tabular-nums">
                                      <span>
                                          Arrived: <strong className="text-slate-900 dark:text-white">{activeArrivalLine.arrived_qty}</strong>
                                      </span>
                                      <span>
                                          Mapped: <strong className="text-emerald-700 dark:text-emerald-300">{activeArrivalLine.mapped_qty}</strong>
                                      </span>
                                      <span>
                                          Remaining:{' '}
                                          <strong
                                              className={
                                                  activeArrivalLine.remaining_qty > 0
                                                      ? 'text-indigo-700 dark:text-indigo-300'
                                                      : 'text-slate-500'
                                              }
                                          >
                                              {activeArrivalLine.remaining_qty} pcs
                                          </strong>
                                      </span>
                                  </div>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                      Transfers to requester branch automatically on Order Close
                                  </span>
                              </div>

                              {/* Drawer Body */}
                              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                                  {/* Existing Mappings */}
                                  <div className="space-y-2">
                                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                          Mapped Orders ({(activeArrivalLine.mappings || []).length})
                                      </h3>
                                      {(activeArrivalLine.mappings || []).length === 0 ? (
                                          <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-4 text-center text-xs text-slate-400">
                                              No orders mapped to this arrival line yet.
                                          </div>
                                      ) : (
                                          <div className="space-y-2">
                                              {activeArrivalLine.mappings.map((m) => (
                                                  <div
                                                      key={m.id}
                                                      className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3 flex items-center justify-between gap-3"
                                                  >
                                                      <div className="min-w-0">
                                                          <div className="flex items-center gap-2 flex-wrap text-xs">
                                                              <Link
                                                                  href={`/order/orders/${m.order_id}`}
                                                                  className="font-bold text-indigo-700 dark:text-indigo-300 hover:underline"
                                                              >
                                                                  {m.order_number}
                                                              </Link>
                                                              <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] tabular-nums">
                                                                  {m.mapped_qty} pcs
                                                              </span>
                                                              {m.transferred_at ? (
                                                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                                                                      <ArrowRightLeft className="w-3 h-3" />
                                                                      Transferred ({m.transferred_at})
                                                                  </span>
                                                              ) : (
                                                                  <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                                                                      {m.order_status_name}
                                                                  </span>
                                                              )}
                                                          </div>
                                                          <div className="mt-1 text-[11px] text-slate-500">
                                                              Requester Branch: <strong>{m.requester_branch_name}</strong>
                                                              {m.product_detail ? ` · Detail: ${m.product_detail}` : ''}
                                                          </div>
                                                      </div>
                                                      {m.can_unmap ? (
                                                          <AppButton
                                                              variant="outline"
                                                              size="sm"
                                                              disabled={unmappingId === m.id}
                                                              onClick={() => handleUnmap(m.id)}
                                                          >
                                                              {unmappingId === m.id ? '...' : 'Remove'}
                                                          </AppButton>
                                                      ) : (
                                                          <AppButton
                                                              variant="outline"
                                                              size="sm"
                                                              disabled
                                                              leftIcon={<Lock className="w-3 h-3" />}
                                                              title="Cannot remove mapping after order is closed or transferred"
                                                          >
                                                              Closed
                                                          </AppButton>
                                                      )}
                                                  </div>
                                              ))}
                                          </div>
                                      )}
                                  </div>

                                  {/* Eligible Order Lines */}
                                  <div className="space-y-2">
                                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                          Open Order Lines for this Product ({eligibleOrders.length})
                                      </h3>

                                      {activeArrivalLine.remaining_qty <= 0 && (
                                          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                                              All {activeArrivalLine.arrived_qty} arrived pcs on this arrival line are mapped. Remove an un-transferred mapping above if you need to re-allocate.
                                          </div>
                                      )}

                                      {loadingEligible ? (
                                          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                                              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                                              Loading matching order lines...
                                          </div>
                                      ) : eligibleOrders.length === 0 ? (
                                          <div className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 p-6 text-center text-xs text-slate-400">
                                              No open order lines found for this product.
                                          </div>
                                      ) : (
                                          <div className="space-y-2.5">
                                              {eligibleOrders.map((ol) => {
                                                  const canMap = activeArrivalLine.remaining_qty > 0;
                                                  const isMapping = mappingOrderLineId === ol.id;
                                                  const inputVal = mapQtyByOrderLine[ol.id] ?? '';

                                                  return (
                                                      <div
                                                          key={ol.id}
                                                          className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3.5 flex flex-wrap items-center justify-between gap-3"
                                                      >
                                                          <div className="min-w-0 flex-1 space-y-1">
                                                              <div className="flex items-center gap-2 flex-wrap text-xs">
                                                                  <Link
                                                                      href={`/order/orders/${ol.order_id}`}
                                                                      className="font-bold text-indigo-700 dark:text-indigo-300 hover:underline"
                                                                  >
                                                                      {ol.order_number}
                                                                  </Link>
                                                                  <span className="px-1.5 py-0.5 rounded-full bg-stone-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                                                                      {ol.order_status_name}
                                                                  </span>
                                                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                                                      <Building2 className="w-3 h-3 text-slate-400" />
                                                                      {ol.branch_name}
                                                                  </span>
                                                              </div>
                                                              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                                                                  <span>
                                                                      Order Qty: <strong className="text-slate-800 dark:text-slate-200">{ol.target_qty}</strong>
                                                                  </span>
                                                                  <span>
                                                                      Arrived: <strong className="text-emerald-600 dark:text-emerald-400">{ol.arrived_qty}</strong>
                                                                  </span>
                                                                  <span>
                                                                      Remaining Needed:{' '}
                                                                      <strong className="text-amber-600 dark:text-amber-400">
                                                                          {ol.remaining_needed}
                                                                      </strong>
                                                                  </span>
                                                                  <span>
                                                                      Gram: {formatGramRange(ol.weight_min, ol.weight_max)}
                                                                  </span>
                                                              </div>
                                                              {ol.product_detail && (
                                                                  <div className="text-[10px] text-slate-400">
                                                                      Detail: {ol.product_detail}
                                                                  </div>
                                                              )}
                                                          </div>

                                                          <div className="flex items-center gap-2 shrink-0">
                                                              <input
                                                                  type="number"
                                                                  min={1}
                                                                  max={activeArrivalLine.remaining_qty}
                                                                  disabled={!canMap || isMapping}
                                                                  value={inputVal}
                                                                  onChange={(e) => {
                                                                      const raw = e.target.value;
                                                                      if (raw === '') {
                                                                          setMapQtyByOrderLine((prev) => ({
                                                                              ...prev,
                                                                              [ol.id]: '',
                                                                          }));
                                                                          return;
                                                                      }
                                                                      const clamped = Math.min(
                                                                          activeArrivalLine.remaining_qty,
                                                                          Math.max(1, parseInt(raw, 10) || 1)
                                                                      );
                                                                      setMapQtyByOrderLine((prev) => ({
                                                                          ...prev,
                                                                          [ol.id]: clamped,
                                                                      }));
                                                                  }}
                                                                  className="w-16 h-8 px-2 text-center text-xs font-bold rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 tabular-nums disabled:opacity-40"
                                                              />
                                                              <AppButton
                                                                  variant="primary"
                                                                  size="sm"
                                                                  disabled={!canMap || isMapping || !inputVal || Number(inputVal) < 1}
                                                                  onClick={() => handleMapOrderLine(ol)}
                                                              >
                                                                  {isMapping ? 'Mapping...' : 'Map'}
                                                              </AppButton>
                                                          </div>
                                                      </div>
                                                  );
                                              })}
                                          </div>
                                      )}
                                  </div>
                              </div>
                          </aside>
                      </>,
                      document.body
                  )
                : null}

            {/* Ask Fully Close Modal when creating an Arrival with linked Supplier PO(s) */}
            {spoCloseModalOpen && typeof document !== 'undefined'
                ? createPortal(
                      <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                          <div className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                              <div className="px-5 py-4 border-b border-stone-200 dark:border-slate-800 flex items-start justify-between gap-3">
                                  <div>
                                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                          Fully Close Supplier PO(s) for This Arrival?
                                      </h3>
                                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                          Checked Supplier POs will be marked as <strong>Fully Closed (Arrived)</strong> and removed from future arrival references.
                                      </p>
                                  </div>
                                  <button
                                      type="button"
                                      disabled={submittingForm}
                                      onClick={() => setSpoCloseModalOpen(false)}
                                      className="p-1 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                                  >
                                      <X className="w-4 h-4" />
                                  </button>
                              </div>

                              <div className="p-5 space-y-2.5 max-h-72 overflow-y-auto">
                                  {selectedFormSpoObjects.map((spo) => {
                                      const checked = closeSpoIdsInModal.has(Number(spo.id));
                                      return (
                                          <label
                                              key={spo.id}
                                              className={`flex items-center justify-between gap-3 rounded-xl border p-3 cursor-pointer transition ${
                                                  checked
                                                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30'
                                                      : 'border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-800/50'
                                              }`}
                                          >
                                              <div className="flex items-center gap-2.5 min-w-0">
                                                  <input
                                                      type="checkbox"
                                                      checked={checked}
                                                      onChange={() => {
                                                          setCloseSpoIdsInModal((prev) => {
                                                              const next = new Set(prev);
                                                              const id = Number(spo.id);
                                                              if (next.has(id)) next.delete(id);
                                                              else next.add(id);
                                                              return next;
                                                          });
                                                      }}
                                                      className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                                                  />
                                                  <div className="min-w-0">
                                                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                          {spo.spo_number}
                                                      </div>
                                                      <div className="text-[11px] text-slate-500 truncate">
                                                          {spo.supplier_name} · {spo.total_qty} pcs ·{' '}
                                                          {Number(spo.total_grams || 0).toLocaleString()} g
                                                      </div>
                                                  </div>
                                              </div>
                                              <span
                                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                                      checked
                                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                  }`}
                                              >
                                                  {checked ? 'Fully Close' : 'Keep Open (Partial)'}
                                              </span>
                                          </label>
                                      );
                                  })}
                              </div>

                              <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-end gap-2">
                                  <AppButton
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={submittingForm}
                                      onClick={() => setSpoCloseModalOpen(false)}
                                  >
                                      Cancel
                                  </AppButton>
                                  <AppButton
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={submittingForm}
                                      onClick={() => executeSaveArrival([])}
                                  >
                                      Keep All Open (Partial)
                                  </AppButton>
                                  <AppButton
                                      type="button"
                                      variant="primary"
                                      size="sm"
                                      disabled={submittingForm}
                                      leftIcon={
                                          submittingForm ? (
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                              <CheckCircle2 className="w-3.5 h-3.5" />
                                          )
                                      }
                                      onClick={() => executeSaveArrival(Array.from(closeSpoIdsInModal))}
                                  >
                                      {submittingForm
                                          ? 'Saving...'
                                          : closeSpoIdsInModal.size > 0
                                            ? `Save & Close (${closeSpoIdsInModal.size})`
                                            : 'Save Arrival'}
                                  </AppButton>
                              </div>
                          </div>
                      </div>,
                      document.body
                  )
                : null}
        </AppLayout>
    );
}
