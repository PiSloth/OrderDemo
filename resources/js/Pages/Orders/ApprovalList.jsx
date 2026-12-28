import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import {
    ProductSelect,
    ProductDetailCombobox,
    SearchableFilterSelect,
} from '../../Components/UI/ProductSelect';
import SupplierMappingDrawer from '../../Components/Orders/SupplierMappingDrawer';
import { OrderSaleBalanceModal } from '../../Components/Orders/OrderSaleBalanceCard';
import GlobalTodoModal from '../../Components/Todo/GlobalTodoModal';
import {
    CheckCircle2,
    Layers,
    List,
    ListChecks,
    Package,
    Plus,
    RefreshCw,
    Save,
    Scale,
    Search,
    ShieldCheck,
    ShoppingCart,
    Trash2,
    Truck,
    X,
} from 'lucide-react';

function goldTypeToMeeLinFactor(goldType) {
    const raw = String(goldType || '').trim();
    if (!raw) return 1;
    const norm = raw.replace(/\s+/g, '').toLowerCase();
    if (norm.includes('18k')) {
        return 0.75;
    }
    if (norm.includes('မီးလင်း') || norm === '16p' || norm.includes('၁၆ပဲ') || norm.includes('16ပဲ')) {
        return 1;
    }
    if (norm.includes('၁၅ပဲ') || norm === '15p' || norm.includes('15ပဲ')) {
        return 16 / 17;
    }
    if (norm.includes('ဒင်္ဂါး') || norm.includes('dinga')) {
        return 16 / 17.5;
    }
    if (norm.includes('၁၄ပဲ') || norm === '14p' || norm.includes('14ပဲ')) {
        return 16 / 18;
    }
    if (norm.includes('၁၃ပဲ') || norm === '13p' || norm.includes('13ပဲ')) {
        return 16 / 18;
    }
    return 1;
}

const GROUP_OPTIONS = [
    { key: 'none', label: 'All', icon: List },
    { key: 'gold_type', label: 'Gold Type', icon: Layers },
    { key: 'product', label: 'Product', icon: Package },
    { key: 'gram', label: 'Gram', icon: Scale },
];

function formatWeightRange(min, max) {
    const a = Number(min || 0);
    const b = Number(max || 0);
    const aStr = Number.isFinite(a) ? String(Math.round(a * 1000) / 1000) : '0';
    const bStr = Number.isFinite(b) ? String(Math.round(b * 1000) / 1000) : '0';
    return aStr === bStr ? `${aStr} g` : `${aStr} – ${bStr} g`;
}

export default function ApprovalList({
    lines = [],
    hero = null,
    supplierGramStats = {},
    groupBy: initialGroupBy = 'none',
    filterOptions = { gold_types: [], item_names: [], branch_names: [] },
    filters = {},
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
    const currentUser = usePage().props.auth?.user ?? null;

    const [groupBy, setGroupBy] = useState(
        ['none', 'gold_type', 'product', 'gram'].includes(initialGroupBy) ? initialGroupBy : 'none'
    );
    const [search, setSearch] = useState(filters.search || '');
    const [goldType, setGoldType] = useState(filters.gold_type || '');
    const [itemName, setItemName] = useState(filters.item_name || '');
    const [branchName, setBranchName] = useState(filters.branch_name || '');
    const [openFilter, setOpenFilter] = useState(null);

    // Per-line chosen supplier_product_id (preselected from approved_order or sole requested quote)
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

    const [approvingLineId, setApprovingLineId] = useState(null);

    // Ordered multiselect queue (first checked at top, last checked at bottom of checked list)
    const [selectedLineIds, setSelectedLineIds] = useState([]);
    const [applyingBulkSupplier, setApplyingBulkSupplier] = useState(false);
    const [approvingQueue, setApprovingQueue] = useState(false);
    const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
    const [balanceModalOpen, setBalanceModalOpen] = useState(false);
    const [bulkSupplierDrawerOpen, setBulkSupplierDrawerOpen] = useState(false);

    // Inline Assign Product for legacy null-product lines
    const [assigningLineId, setAssigningLineId] = useState(null);
    const [pickedProduct, setPickedProduct] = useState(null);
    const [pickedProductDetail, setPickedProductDetail] = useState('');
    const [savingAssignedProduct, setSavingAssignedProduct] = useState(false);

    // Supplier Mapping Right Drawer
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

    // Queue of ready Todo Right Drawers when POs become fully approved
    const [readyTodoQueue, setReadyTodoQueue] = useState([]);
    const [activeQueueIndex, setActiveQueueIndex] = useState(0);
    const [headerTodoOpen, setHeaderTodoOpen] = useState(false);
    const currentReadyTodo = readyTodoQueue[activeQueueIndex] || null;

    // Sync supplierMap & qtyMap when lines reload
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
        setQtyMap((prev) => {
            const next = { ...prev };
            lines.forEach((l) => {
                if (next[l.id] === undefined) {
                    next[l.id] = l.confirmed_qty ?? l.requested_qty ?? 1;
                }
            });
            return next;
        });
        // Prune any selected IDs that are no longer in the pending lines list
        const validLineIdSet = new Set(lines.map((l) => l.id));
        setSelectedLineIds((prev) => {
            const pruned = prev.filter((id) => validLineIdSet.has(id));
            return pruned.length === prev.length ? prev : pruned;
        });
    }, [lines]);

    const selectedLineIdSet = useMemo(() => new Set(selectedLineIds), [selectedLineIds]);

    const lineById = useMemo(() => {
        const map = new Map();
        lines.forEach((l) => map.set(l.id, l));
        return map;
    }, [lines]);

    // Checked items in exact insertion order (first checked -> last checked at bottom)
    const queuedLines = useMemo(
        () => selectedLineIds.map((id) => lineById.get(id)).filter(Boolean),
        [selectedLineIds, lineById]
    );

    const queueTotals = useMemo(() => {
        let totalQty = 0;
        let totalGrams = 0;
        let totalMeeLinGrams = 0;
        let missingSupplierCount = 0;
        const selectedSupplierMap = new Map();

        queuedLines.forEach((l) => {
            const chosenSpId = supplierMap[l.id];
            if (!chosenSpId) {
                missingSupplierCount++;
            } else {
                const matchedOpt = (l.supplier_options || []).find(
                    (opt) => String(opt.supplier_product_id) === String(chosenSpId)
                );
                if (matchedOpt?.supplier_id) {
                    selectedSupplierMap.set(Number(matchedOpt.supplier_id), matchedOpt.supplier_name || 'Supplier');
                }
            }
            const q = Math.max(0, Number(qtyMap[l.id] ?? l.confirmed_qty ?? l.requested_qty ?? 0));
            totalQty += q;
            const avgW = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
            const lineRawG = avgW * q;
            totalGrams += lineRawG;
            totalMeeLinGrams += lineRawG * goldTypeToMeeLinFactor(l.gold_type);
        });

        // Sum Approved & Ordered MeeLin grams for the supplier(s) currently selected in the queue
        let approvedSupplierMeeLin = 0;
        let orderedSupplierMeeLin = 0;
        selectedSupplierMap.forEach((_name, sid) => {
            const st = supplierGramStats?.[sid] || supplierGramStats?.[String(sid)];
            if (st) {
                approvedSupplierMeeLin += Number(st.approved_meelin_gram || 0);
                orderedSupplierMeeLin += Number(st.ordered_meelin_gram || 0);
            }
        });

        const selectedSupplierNames = Array.from(selectedSupplierMap.values());
        const soleSupplierId = selectedSupplierMap.size === 1 ? Array.from(selectedSupplierMap.keys())[0] : null;

        return {
            count: queuedLines.length,
            totalQty,
            totalGrams: Math.round(totalGrams * 1000) / 1000,
            totalMeeLinGrams: Math.round(totalMeeLinGrams * 100) / 100,
            approvedSupplierMeeLin: Math.round(approvedSupplierMeeLin * 100) / 100,
            orderedSupplierMeeLin: Math.round(orderedSupplierMeeLin * 100) / 100,
            selectedSupplierNames,
            soleSupplierId,
            missingSupplierCount,
        };
    }, [queuedLines, supplierMap, qtyMap, supplierGramStats]);

    const toggleSelectLine = (lineId) => {
        setSelectedLineIds((prev) => {
            if (prev.includes(lineId)) {
                return prev.filter((id) => id !== lineId);
            }
            // Append so last checked item sits at the bottom of the checked list
            return [...prev, lineId];
        });
    };

    const toggleSelectAllVisible = () => {
        if (lines.length === 0) return;
        const allSelected = lines.every((l) => selectedLineIdSet.has(l.id));
        if (allSelected) {
            setSelectedLineIds([]);
        } else {
            // Preserve existing checked order, then append remaining unchecked lines
            const remaining = lines.map((l) => l.id).filter((id) => !selectedLineIdSet.has(id));
            setSelectedLineIds((prev) => [...prev, ...remaining]);
        }
    };

    const filteredBulkSuppliers = useMemo(() => {
        const q = bulkSupplierSearch.trim().toLowerCase();
        if (!q) return suppliers;
        return suppliers.filter((s) => String(s.name || '').toLowerCase().includes(q));
    }, [suppliers, bulkSupplierSearch]);

    const handleBulkAssignSupplier = async (supplierId) => {
        const sid = Number(supplierId || 0);
        if (!sid) {
            toast.error('Please choose a supplier first.');
            return;
        }
        if (queuedLines.length === 0) {
            toast.error('Select at least one order line.');
            return;
        }

        setApplyingBulkSupplier(true);
        try {
            const res = await axios.post('/order/approvals/bulk-assign-supplier', {
                order_line_ids: queuedLines.map((l) => l.id),
                supplier_id: sid,
            });
            const assignedMap = res.data?.assigned_map || {};
            setSupplierMap((prev) => {
                const next = { ...prev };
                Object.entries(assignedMap).forEach(([lid, spId]) => {
                    next[Number(lid)] = String(spId);
                });
                return next;
            });
            setBulkSupplierDrawerOpen(false);
            setBulkSupplierSearch('');
            toast.success(res.data?.message || 'Supplier assigned to all queued lines.');
            router.reload({ preserveScroll: true, preserveState: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to assign supplier to selected lines.';
            toast.error(msg);
        } finally {
            setApplyingBulkSupplier(false);
        }
    };

    const handleApproveQueue = async () => {
        if (queuedLines.length === 0) return;

        const missingSup = queuedLines.filter((l) => !supplierMap[l.id]);
        if (missingSup.length > 0) {
            toast.error(`${missingSup.length} queued line(s) still need a supplier before approving.`);
            return;
        }

        const invalidQty = queuedLines.filter((l) => Number(qtyMap[l.id] || 0) <= 0);
        if (invalidQty.length > 0) {
            toast.error('All queued lines must have Approved Qty > 0.');
            return;
        }

        setApprovingQueue(true);
        try {
            const payloadLines = queuedLines.map((l) => ({
                order_line_id: l.id,
                supplier_product_id: Number(supplierMap[l.id]),
                approved_qty: Number(qtyMap[l.id]),
            }));

            const res = await axios.post('/order/approvals/apply', {
                lines: payloadLines,
                approve_note: '',
            });
            toast.success(res.data?.message || `Approved ${payloadLines.length} line(s).`);

            setSelectedLineIds([]);
            setQueueDrawerOpen(false);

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
                'Failed to approve queued lines.';
            toast.error(msg);
        } finally {
            setApprovingQueue(false);
        }
    };

    const visitWithParams = useCallback(
        (overrides = {}) => {
            const next = {
                group_by: overrides.group_by ?? groupBy,
                search: overrides.search ?? search,
                gold_type: overrides.gold_type ?? goldType,
                item_name: overrides.item_name ?? itemName,
                branch_name: overrides.branch_name ?? branchName,
            };
            const params = {};
            if (next.group_by && next.group_by !== 'none') params.group_by = next.group_by;
            if (next.search) params.search = next.search;
            if (next.gold_type) params.gold_type = next.gold_type;
            if (next.item_name) params.item_name = next.item_name;
            if (next.branch_name) params.branch_name = next.branch_name;

            router.get('/order/approvals', params, { preserveState: true, preserveScroll: true, replace: true });
        },
        [groupBy, search, goldType, itemName, branchName]
    );

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            visitWithParams({ search });
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search, visitWithParams]);

    const handleGroupByChange = (nextGroup) => {
        setGroupBy(nextGroup);
        visitWithParams({ group_by: nextGroup });
    };

    const handleGoldTypeChange = (val) => {
        setGoldType(val);
        visitWithParams({ gold_type: val });
    };

    const handleItemNameChange = (val) => {
        setItemName(val);
        visitWithParams({ item_name: val });
    };

    const handleBranchNameChange = (val) => {
        setBranchName(val);
        visitWithParams({ branch_name: val });
    };

    const clearAllFilters = () => {
        setGoldType('');
        setItemName('');
        setBranchName('');
        setSearch('');
        setOpenFilter(null);
        visitWithParams({ gold_type: '', item_name: '', branch_name: '', search: '' });
    };

    const pageTotals = useMemo(() => {
        let missingSupplierCount = 0;
        let totalQty = 0;
        let totalGrams = 0;

        lines.forEach((l) => {
            if (!supplierMap[l.id]) missingSupplierCount++;
            const q = Math.max(0, Number(qtyMap[l.id] ?? l.confirmed_qty ?? l.requested_qty ?? 0));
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

    // Build inline grouped sections for UNCHECKED lines only (checked lines are hidden from main list
    // and displayed in the right Approval Queue Drawer in exact selection order).
    const uncheckedLines = useMemo(
        () => lines.filter((l) => !selectedLineIdSet.has(l.id)),
        [lines, selectedLineIdSet]
    );

    const groupedSections = useMemo(() => {
        if (uncheckedLines.length === 0) {
            return [];
        }

        if (groupBy === 'none') {
            return [
                {
                    key: 'all',
                    title: null,
                    lines: uncheckedLines,
                    totalQty: uncheckedLines.reduce(
                        (s, l) => s + Math.max(0, Number(qtyMap[l.id] ?? l.confirmed_qty ?? l.requested_qty ?? 0)),
                        0
                    ),
                    totalGrams:
                        Math.round(
                            uncheckedLines.reduce((s, l) => {
                                const q = Math.max(0, Number(qtyMap[l.id] ?? l.confirmed_qty ?? l.requested_qty ?? 0));
                                const avgW = (Number(l.weight_min || 0) + Number(l.weight_max || 0)) / 2;
                                return s + avgW * q;
                            }, 0) * 1000
                        ) / 1000,
                },
            ];
        }

        const map = new Map();
        uncheckedLines.forEach((line) => {
            let key = '';
            let title = '';
            let sortKey = '';
            let sortNum = 0;

            if (groupBy === 'gold_type') {
                const gt = String(line.gold_type || '').trim();
                key = gt || '__unspecified__';
                title = gt || 'Unspecified Gold Type';
                sortKey = gt ? gt.toLowerCase() : 'zzzz';
            } else if (groupBy === 'gram') {
                const label = formatWeightRange(line.weight_min, line.weight_max);
                key = `${Number(line.weight_min || 0)}-${Number(line.weight_max || 0)}`;
                title = label;
                sortNum = Number(line.weight_min || 0);
            } else {
                // product
                const ref = line.odoo_reference ? `[${line.odoo_reference}] ` : '';
                const name = line.product_name || 'Unlinked Product';
                key = String(line.product_id || name);
                title = `${ref}${name}`;
                sortKey = name.toLowerCase();
            }

            if (!map.has(key)) {
                map.set(key, {
                    key,
                    title,
                    sortKey,
                    sortNum,
                    lines: [],
                    totalQty: 0,
                    totalGrams: 0,
                });
            }
            const bucket = map.get(key);
            bucket.lines.push(line);
            const q = Math.max(0, Number(qtyMap[line.id] ?? line.confirmed_qty ?? line.requested_qty ?? 0));
            const avgW = (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
            bucket.totalQty += q;
            bucket.totalGrams = Math.round((bucket.totalGrams + avgW * q) * 1000) / 1000;
        });

        const arr = Array.from(map.values());
        if (groupBy === 'gram') {
            arr.sort((a, b) => a.sortNum - b.sortNum);
        } else {
            arr.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
        }
        return arr;
    }, [uncheckedLines, groupBy, qtyMap]);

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
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to assign product.');
        } finally {
            setSavingAssignedProduct(false);
        }
    };

    const handleApproveLine = async (line) => {
        const supplierProductId = Number(supplierMap[line.id] || 0);
        const approvedQty = Number(qtyMap[line.id] || 0);

        if (!supplierProductId) {
            toast.error('Please select a supplier from the right drawer first.');
            return;
        }
        if (approvedQty <= 0) {
            toast.error('Approved Qty must be greater than 0.');
            return;
        }

        setApprovingLineId(line.id);
        try {
            const res = await axios.post('/order/approvals/apply', {
                lines: [
                    {
                        order_line_id: line.id,
                        supplier_product_id: supplierProductId,
                        approved_qty: approvedQty,
                    },
                ],
                approve_note: line.approved_order?.approve_note || '',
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
                router.reload({ preserveScroll: true });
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
            router.reload({ preserveScroll: true });
        }
    };

    const hasActiveFilters = Boolean(goldType || itemName || branchName || search.trim());

    return (
        <AppLayout
            title="Approvals (Requested → Approved)"
            fullWidth
            header={
                <div className="flex items-center gap-3 min-w-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                                Approvals (Requested → Approved)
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
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {/* Group By Switcher: All (None) | Gold Type | Product | Gram */}
                    <div
                        role="group"
                        aria-label="Group approvals by"
                        className="inline-flex items-center rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shadow-2xs"
                    >
                        {GROUP_OPTIONS.map((opt) => {
                            const Icon = opt.icon;
                            const active = groupBy === opt.key;
                            return (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => handleGroupByChange(opt.key)}
                                    title={opt.key === 'none' ? 'Show all lines' : `Group by ${opt.label}`}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                                        active
                                            ? 'bg-indigo-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Icon className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">{opt.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Order vs Sale Balance Modal Trigger */}
                    {hero && (
                        <button
                            type="button"
                            onClick={() => setBalanceModalOpen(true)}
                            title="View Order vs Sale Balance"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 hover:bg-amber-100/80 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 text-xs font-bold text-amber-800 dark:text-amber-300 transition shadow-2xs"
                        >
                            <Scale className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>Order vs Sale</span>
                            <span className="hidden xl:inline text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                                ({Number(hero?.total_ordered_gram || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} /{' '}
                                {Number(hero?.total_sale_gram || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} g)
                            </span>
                        </button>
                    )}

                    {/* Combined Cart Icon + Count + Total Gram Button (opens wider right Approval Queue Drawer) */}
                    <button
                        type="button"
                        onClick={() => setQueueDrawerOpen(true)}
                        title="Open Approval Queue Drawer"
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-xs border ${
                            queuedLines.length > 0
                                ? 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600'
                                : 'bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-stone-200 dark:border-slate-700'
                        }`}
                    >
                        <span className="relative inline-flex items-center">
                            <ShoppingCart className="w-4 h-4" />
                            {queuedLines.length > 0 && (
                                <span className="ml-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-white text-indigo-700 text-[10px] font-extrabold tabular-nums">
                                    {queueTotals.count}
                                </span>
                            )}
                        </span>
                        <span
                            className={`tabular-nums ${
                                queuedLines.length > 0
                                    ? 'text-amber-200 font-extrabold'
                                    : 'text-amber-600 dark:text-amber-400 font-bold'
                            }`}
                        >
                            {queueTotals.totalGrams.toLocaleString()} g
                        </span>
                    </button>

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
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Refresh"
                        aria-label="Refresh"
                        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                        onClick={() => router.reload({ preserveScroll: true })}
                    >
                        Refresh
                    </AppButton>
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
            <div className="space-y-4">
                {/* Filters Bar */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search product, Odoo ref, PO, branch, supplier..."
                            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                    </div>

                    <SearchableFilterSelect
                        label="Gold Type"
                        value={goldType}
                        options={filterOptions.gold_types || []}
                        isOpen={openFilter === 'gold_type'}
                        onToggle={(next) => setOpenFilter(next ? 'gold_type' : null)}
                        onSelect={handleGoldTypeChange}
                        portal
                    />
                    <SearchableFilterSelect
                        label="Item Name"
                        value={itemName}
                        options={filterOptions.item_names || []}
                        isOpen={openFilter === 'item_name'}
                        onToggle={(next) => setOpenFilter(next ? 'item_name' : null)}
                        onSelect={handleItemNameChange}
                        portal
                    />
                    <SearchableFilterSelect
                        label="Branch Name"
                        value={branchName}
                        options={filterOptions.branch_names || []}
                        isOpen={openFilter === 'branch_name'}
                        onToggle={(next) => setOpenFilter(next ? 'branch_name' : null)}
                        onSelect={handleBranchNameChange}
                        portal
                    />

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearAllFilters}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition"
                        >
                            <X className="w-3.5 h-3.5" />
                            Clear
                        </button>
                    )}
                </div>

                {/* Detail Approval Lines Table (Checked items are hidden here and shown in the Queue Drawer) */}
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                    {lines.length === 0 ? (
                        <div className="p-12 text-center space-y-2">
                            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                No Requested order lines waiting for approval
                            </h3>
                            <p className="text-xs text-slate-500">
                                Order lines appear here when their Branch PO reaches Requested (Status 3) and needs supplier selection &amp; approval.
                            </p>
                        </div>
                    ) : uncheckedLines.length === 0 ? (
                        <div className="p-10 text-center space-y-3">
                            <ShoppingCart className="w-9 h-9 text-indigo-500 mx-auto" />
                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                All {queuedLines.length} pending line(s) are in your Approval Queue
                            </h3>
                            <p className="text-xs text-slate-500">
                                Open the Approval Queue drawer to choose a supplier and approve all queued lines at once.
                            </p>
                            <div>
                                <AppButton
                                    variant="primary"
                                    size="sm"
                                    leftIcon={<ShoppingCart className="w-3.5 h-3.5" />}
                                    onClick={() => setQueueDrawerOpen(true)}
                                >
                                    Open Approval Queue ({queuedLines.length} · {queueTotals.totalGrams.toLocaleString()} g)
                                </AppButton>
                            </div>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                    <tr>
                                        <th className="pl-4 pr-2 py-3 text-center w-10">
                                            <input
                                                type="checkbox"
                                                aria-label="Select all order lines"
                                                checked={lines.length > 0 && lines.every((l) => selectedLineIdSet.has(l.id))}
                                                onChange={toggleSelectAllVisible}
                                                className="rounded border-stone-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                            />
                                        </th>
                                        <th className="px-3 py-3 text-left font-semibold">Branch PO</th>
                                        <th className="px-3 py-3 text-left font-semibold">Product &amp; Weight</th>
                                        <th className="px-3 py-3 text-center font-semibold">Stock / Sale</th>
                                        <th className="px-3 py-3 text-left font-semibold min-w-[230px]">
                                            Supplier <span className="text-rose-500">*</span>
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold">Conf Qty</th>
                                        <th className="px-3 py-3 text-center font-semibold">Appr Qty</th>
                                        <th className="px-3 py-3 text-right font-semibold">Est. Grams</th>
                                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {groupedSections.map((section) => (
                                        <React.Fragment key={section.key}>
                                            {/* Separated Line Title Row (not a big heading card) */}
                                            {section.title !== null && (
                                                <tr
                                                    className={`border-y ${
                                                        section.isCheckedSection
                                                            ? 'bg-indigo-100/80 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800'
                                                            : 'bg-stone-100/90 dark:bg-slate-800/80 border-stone-200 dark:border-slate-700'
                                                    }`}
                                                >
                                                    <td colSpan={9} className="px-4 py-1.5">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <span
                                                                className={`text-xs font-bold inline-flex items-center gap-1.5 ${
                                                                    section.isCheckedSection
                                                                        ? 'text-indigo-800 dark:text-indigo-200'
                                                                        : 'text-slate-800 dark:text-slate-100'
                                                                }`}
                                                            >
                                                                {section.isCheckedSection && (
                                                                    <ListChecks className="w-3.5 h-3.5" />
                                                                )}
                                                                {section.title}
                                                            </span>
                                                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                                                {section.lines.length} line(s) · {section.totalQty} pcs ·{' '}
                                                                <strong className="text-amber-700 dark:text-amber-400">
                                                                    {Number(section.totalGrams || 0).toLocaleString()} g
                                                                </strong>
                                                            </span>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}

                                            {section.lines.map((line) => {
                                                const apprQty = qtyMap[line.id] ?? '';
                                                const avgWeight =
                                                    (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
                                                const estGrams =
                                                    Math.round(avgWeight * Math.max(0, Number(apprQty || 0)) * 1000) / 1000;
                                                const hasSupplier = Boolean(supplierMap[line.id]);
                                                const isApprovingThis = approvingLineId === line.id;
                                                const isChecked = selectedLineIdSet.has(line.id);
                                                const options = line.supplier_options || [];
                                                const selectedOpt = options.find(
                                                    (opt) =>
                                                        String(opt.supplier_product_id) ===
                                                        String(supplierMap[line.id] || '')
                                                );

                                                return (
                                                    <tr
                                                        key={line.id}
                                                        className={`transition ${
                                                            isChecked
                                                                ? 'bg-indigo-50/60 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/45'
                                                                : 'hover:bg-stone-50/70 dark:hover:bg-slate-800/40'
                                                        }`}
                                                    >
                                                        <td className="pl-4 pr-2 py-3 text-center">
                                                            <input
                                                                type="checkbox"
                                                                aria-label={`Select line ${line.id}`}
                                                                checked={isChecked}
                                                                onChange={() => toggleSelectLine(line.id)}
                                                                className="rounded border-stone-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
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
                                                            <div className="font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                                                                <span>
                                                                    {line.odoo_reference && (
                                                                        <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                                            [{line.odoo_reference}]
                                                                        </span>
                                                                    )}
                                                                    {line.product_name}
                                                                </span>
                                                                {line.gold_type && (
                                                                    <span className="px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                                                        {line.gold_type}
                                                                    </span>
                                                                )}
                                                                {line.length && (
                                                                    <span className="px-1.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/60 text-[10px] font-semibold">
                                                                        {line.length}
                                                                    </span>
                                                                )}
                                                                {(line.can_reassign_product || !line.product_id) &&
                                                                    assigningLineId !== line.id && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setAssigningLineId(line.id);
                                                                                setPickedProduct(null);
                                                                                setPickedProductDetail(
                                                                                    line.product_detail || ''
                                                                                );
                                                                            }}
                                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 transition"
                                                                        >
                                                                            {line.product_id
                                                                                ? 'Change Product'
                                                                                : '+ Assign Product'}
                                                                        </button>
                                                                    )}
                                                            </div>

                                                            {(line.can_reassign_product || !line.product_id) &&
                                                                assigningLineId === line.id && (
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
                                                                            disabled={
                                                                                !pickedProduct?.id ||
                                                                                savingAssignedProduct
                                                                            }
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

                                                            {line.product_detail && (
                                                                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                                                    {line.product_detail}
                                                                </div>
                                                            )}
                                                            <div className="text-[11px] text-slate-500 whitespace-nowrap">
                                                                {line.weight_min}–{line.weight_max} g
                                                                {line.size_min || line.size_max
                                                                    ? ` · Size ${line.size_min || '-'}-${line.size_max || '-'}`
                                                                    : ''}
                                                            </div>
                                                        </td>

                                                        <td className="px-3 py-3 text-center whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                            <div>
                                                                Stock: <strong>{line.counter_stock}</strong>
                                                            </div>
                                                            <div className="text-[10px] text-slate-400">
                                                                Sale/Mo: {line.sell_rate}
                                                            </div>
                                                        </td>

                                                        <td className="px-3 py-3">
                                                            <div className="space-y-1.5">
                                                                {selectedOpt ? (
                                                                    <div className="rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30 px-2.5 py-1.5">
                                                                        <div className="font-bold text-slate-900 dark:text-white leading-snug">
                                                                            {selectedOpt.supplier_name}
                                                                        </div>
                                                                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                                                            {selectedOpt.detail}
                                                                            {` · အလျော့:${selectedOpt.youktwat}g · လက်ခ:${Number(selectedOpt.laukkha || 0).toLocaleString()}`}
                                                                            {selectedOpt.lead_time_days
                                                                                ? ` · ${selectedOpt.lead_time_days}d`
                                                                                : ''}
                                                                        </div>
                                                                    </div>
                                                                ) : options.length > 0 ? (
                                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">
                                                                        {options.length} quote(s) attached — select in drawer
                                                                    </span>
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
                                                                        {selectedOpt
                                                                            ? 'Change / Edit Supplier'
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
                                                                        ? 'Select a supplier in the right drawer first'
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
                                        </React.Fragment>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* Wider Approval Queue Right App Drawer (Separated Queue List + One-Click Approve) */}
            {queueDrawerOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <>
                        <div
                            onClick={() => setQueueDrawerOpen(false)}
                            className="fixed inset-0 !m-0 z-[1340] bg-slate-900/35 dark:bg-black/55 backdrop-blur-xs transition-opacity"
                        />
                        <aside
                            aria-label="Approval Queue Drawer"
                            className="fixed top-0 right-0 bottom-0 !m-0 z-[1350] w-full max-w-4xl bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col"
                        >
                            {/* Drawer Header */}
                            <div className="px-5 py-4 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                            <ListChecks className="w-4 h-4" />
                                            Approval Queue List
                                        </div>
                                        <h3 className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-white">
                                            {queueTotals.count} Selected Order Line(s) · {queueTotals.totalQty} pcs ·{' '}
                                            <span className="text-amber-600 dark:text-amber-400">
                                                {queueTotals.totalGrams.toLocaleString()} g
                                            </span>
                                        </h3>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            Ordered by selection (last checked item at bottom) · Assign supplier &amp; approve all in one click
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setQueueDrawerOpen(false)}
                                        aria-label="Close approval queue drawer"
                                        className="p-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-700 transition"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Top Highlight Gram Insights (Converted to မီးလင်း Unit) */}
                                <div className="space-y-2">
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                                                Queued Total (မီးလင်း)
                                            </div>
                                            <div className="mt-0.5 text-lg font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
                                                {queueTotals.totalMeeLinGrams.toLocaleString(undefined, {
                                                    maximumFractionDigits: 2,
                                                })}{' '}
                                                <span className="text-xs font-bold text-amber-600 dark:text-amber-400">g</span>
                                            </div>
                                            <div className="text-[10px] text-amber-700/80 dark:text-amber-400/80 tabular-nums">
                                                Raw: {queueTotals.totalGrams.toLocaleString()} g · {queueTotals.totalQty} pcs
                                            </div>
                                        </div>

                                        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                                Approved Order (မီးလင်း)
                                            </div>
                                            <div className="mt-0.5 text-lg font-extrabold text-emerald-900 dark:text-emerald-200 tabular-nums">
                                                {queueTotals.approvedSupplierMeeLin.toLocaleString(undefined, {
                                                    maximumFractionDigits: 2,
                                                })}{' '}
                                                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">g</span>
                                            </div>
                                            <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 truncate">
                                                {queueTotals.selectedSupplierNames.length > 0
                                                    ? queueTotals.selectedSupplierNames.join(', ')
                                                    : 'Select supplier to view'}
                                            </div>
                                        </div>

                                        <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 px-3 py-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                                                Ordered Total (မီးလင်း)
                                            </div>
                                            <div className="mt-0.5 text-lg font-extrabold text-sky-900 dark:text-sky-200 tabular-nums">
                                                {queueTotals.orderedSupplierMeeLin.toLocaleString(undefined, {
                                                    maximumFractionDigits: 2,
                                                })}{' '}
                                                <span className="text-xs font-bold text-sky-600 dark:text-sky-400">g</span>
                                            </div>
                                            <div className="text-[10px] text-sky-700/80 dark:text-sky-400/80 truncate">
                                                {queueTotals.selectedSupplierNames.length > 0
                                                    ? `From ${queueTotals.selectedSupplierNames.join(', ')}`
                                                    : 'Select supplier to view'}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 px-0.5">
                                        မီးလင်း Conversion: မီးလင်း × 1 · ၁၅ပဲရည် × 16/17 · ဒင်္ဂါး × 16/17.5 · ၁၄ပဲရည် × 16/18 · ၁၃ပဲရည် × 16/18 · 18K × 0.75
                                    </div>
                                </div>

                                {/* Bulk Supplier Picker Trigger (opens SupplierMappingDrawer-style Picker) */}
                                <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                                    <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                                        <Truck className="w-3.5 h-3.5 text-indigo-600" />
                                        {queueTotals.selectedSupplierNames.length === 1
                                            ? `Queue Supplier: ${queueTotals.selectedSupplierNames[0]}`
                                            : 'Apply 1 Supplier to All Queue Items'}
                                    </span>
                                    <button
                                        type="button"
                                        disabled={queuedLines.length === 0}
                                        onClick={() => setBulkSupplierDrawerOpen(true)}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition shadow-xs"
                                    >
                                        <Truck className="w-3.5 h-3.5" />
                                        Select / Change Supplier
                                    </button>
                                </div>
                            </div>

                            {/* Separated Queue Items List */}
                            <div className="flex-1 overflow-y-auto px-5 py-4">
                                {queuedLines.length === 0 ? (
                                    <div className="py-16 text-center text-xs text-slate-400">
                                        No lines in the queue. Select checkboxes from the table to add lines.
                                    </div>
                                ) : (
                                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                        <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                            <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                                <tr>
                                                    <th className="px-3 py-2.5 text-center font-semibold w-10">#</th>
                                                    <th className="px-3 py-2.5 text-left font-semibold">Branch PO</th>
                                                    <th className="px-3 py-2.5 text-left font-semibold">Product &amp; Weight</th>
                                                    <th className="px-3 py-2.5 text-left font-semibold">Supplier</th>
                                                    <th className="px-3 py-2.5 text-center font-semibold">Appr Qty</th>
                                                    <th className="px-3 py-2.5 text-right font-semibold">Est. Grams</th>
                                                    <th className="px-3 py-2.5 text-right font-semibold w-10"></th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                                {queuedLines.map((line, idx) => {
                                                    const apprQty = qtyMap[line.id] ?? '';
                                                    const avgW =
                                                        (Number(line.weight_min || 0) + Number(line.weight_max || 0)) / 2;
                                                    const estG =
                                                        Math.round(avgW * Math.max(0, Number(apprQty || 0)) * 1000) /
                                                        1000;
                                                    const selectedOpt = (line.supplier_options || []).find(
                                                        (opt) =>
                                                            String(opt.supplier_product_id) ===
                                                            String(supplierMap[line.id] || '')
                                                    );

                                                    return (
                                                        <tr
                                                            key={line.id}
                                                            className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40"
                                                        >
                                                            <td className="px-3 py-2.5 text-center font-bold text-slate-400 tabular-nums">
                                                                {idx + 1}
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap">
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
                                                            <td className="px-3 py-2.5">
                                                                <div className="font-semibold text-slate-900 dark:text-white">
                                                                    {line.odoo_reference && (
                                                                        <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                                            [{line.odoo_reference}]
                                                                        </span>
                                                                    )}
                                                                    {line.product_name}
                                                                </div>
                                                                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                                                                    {line.gold_type && (
                                                                        <span className="px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                                                                            {line.gold_type}
                                                                        </span>
                                                                    )}
                                                                    <span>
                                                                        {line.weight_min}–{line.weight_max} g
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-2.5">
                                                                {selectedOpt ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setMappingLineId(line.id)}
                                                                        className="text-left rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 px-2.5 py-1 hover:bg-indigo-100/70 transition"
                                                                    >
                                                                        <div className="font-bold text-slate-900 dark:text-white leading-tight">
                                                                            {selectedOpt.supplier_name}
                                                                        </div>
                                                                        <div className="text-[10px] text-slate-500">
                                                                            အလျော့:{selectedOpt.youktwat}g · လက်ခ:
                                                                            {Number(selectedOpt.laukkha || 0).toLocaleString()}
                                                                        </div>
                                                                    </button>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setMappingLineId(line.id)}
                                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-300 hover:bg-amber-100 transition"
                                                                    >
                                                                        <Truck className="w-3 h-3" />
                                                                        Select Supplier
                                                                    </button>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2.5 text-center">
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
                                                                    className="no-spinner w-18 rounded-lg border-2 border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/40 px-2 py-1 text-center font-bold text-indigo-900 dark:text-indigo-200"
                                                                />
                                                            </td>
                                                            <td className="px-3 py-2.5 text-right font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap tabular-nums">
                                                                {estG.toLocaleString()} g
                                                            </td>
                                                            <td className="px-3 py-2.5 text-right">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => toggleSelectLine(line.id)}
                                                                    title="Remove from queue"
                                                                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* Sticky Drawer Footer with One-Click Approve All */}
                            <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
                                <div className="text-xs">
                                    {queueTotals.missingSupplierCount > 0 ? (
                                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                                            {queueTotals.missingSupplierCount} line(s) missing supplier — choose a supplier above to apply to all
                                        </span>
                                    ) : (
                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                            All {queueTotals.count} queued line(s) ready to approve
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    <AppButton
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            setSelectedLineIds([]);
                                            setQueueDrawerOpen(false);
                                        }}
                                    >
                                        Clear Queue
                                    </AppButton>
                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        disabled={
                                            queuedLines.length === 0 ||
                                            queueTotals.missingSupplierCount > 0 ||
                                            approvingQueue
                                        }
                                        leftIcon={<CheckCircle2 className="w-4 h-4" />}
                                        onClick={handleApproveQueue}
                                    >
                                        {approvingQueue
                                            ? 'Approving All...'
                                            : `Approve All (${queueTotals.count} Lines)`}
                                    </AppButton>
                                </div>
                            </div>
                        </aside>
                    </>,
                    document.body
                )}

            {/* Supplier Mapping Right Drawer (shared by both single-line picker & bulk queue picker!) */}
            <SupplierMappingDrawer
                isOpen={
                    (bulkSupplierDrawerOpen && queuedLines.length > 0) ||
                    (mappingLineId !== null && Boolean(activeMappingLine))
                }
                onClose={() => {
                    setBulkSupplierDrawerOpen(false);
                    setMappingLineId(null);
                }}
                order={bulkSupplierDrawerOpen ? null : activeMappingOrder}
                line={bulkSupplierDrawerOpen ? null : activeMappingLine}
                bulkLines={bulkSupplierDrawerOpen ? queuedLines : null}
                onBulkSaved={(assignedMap) => {
                    setSupplierMap((prev) => {
                        const next = { ...prev };
                        Object.entries(assignedMap || {}).forEach(([lid, spId]) => {
                            next[Number(lid)] = String(spId);
                        });
                        return next;
                    });
                }}
                suppliers={suppliers}
                qualities={qualities}
                designs={designs}
                supplierProducts={supplierProducts}
            />

            {/* Order vs Sale Balance Modal */}
            {hero && (
                <OrderSaleBalanceModal
                    isOpen={balanceModalOpen}
                    onClose={() => setBalanceModalOpen(false)}
                    hero={hero}
                    activeBranchName={branchName}
                    onSelectBranch={(b) => {
                        const next =
                            String(branchName).toLowerCase() === String(b.branch_name || '').toLowerCase()
                                ? ''
                                : b.branch_name;
                        handleBranchNameChange(next);
                    }}
                />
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
