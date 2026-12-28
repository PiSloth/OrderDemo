import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    CheckCircle2,
    Edit3,
    Lock,
    Package,
    Plus,
    Save,
    Search,
    Trash2,
    Truck,
    X,
} from 'lucide-react';

function gramsToKpy(grams) {
    const g = Number(grams);
    if (!Number.isFinite(g) || g <= 0) return '';
    const totalKyat = g / 16.606;
    const kyat = Math.floor(totalKyat);
    const remPae = (totalKyat - kyat) * 16;
    const pae = Math.floor(remPae);
    const yway = Math.round((remPae - pae) * 8 * 100) / 100;
    const parts = [];
    if (kyat > 0) parts.push(`${kyat} ကျပ်`);
    if (pae > 0) parts.push(`${pae} ပဲ`);
    if (yway > 0 || parts.length === 0) parts.push(`${yway} ရွေး`);
    return parts.join(' ');
}

/**
 * Right Slide-Over Drawer for staging, editing, and saving Supplier Quotes & Locked Price Snapshot
 * for a specific Order Line. All changes stay local until the user clicks "Save Changes".
 */
export default function SupplierMappingDrawer({
    isOpen,
    onClose,
    order,
    line,
    bulkLines = null,
    onBulkSaved = null,
    suppliers = [],
    qualities = [],
    designs = [],
    supplierProducts = [],
}) {
    const isBulkMode = Array.isArray(bulkLines) && bulkLines.length > 0;
    const primaryLine = isBulkMode ? bulkLines[0] : line;

    const isLocked = isBulkMode
        ? false
        : Boolean(
              Number(order?.status_id) >= 5 ||
                  ['ordered', 'arrived', 'closed', 'canceled'].includes(line?.line_status)
          );
    // At Status 2 (Next: Submit to AGM), user only selects/attaches available suppliers for this product;
    // Supplier approval selection (choosing 1 final supplier) happens at Status 3+ (AGM stage).
    const canApproveSupplier = isBulkMode ? true : Number(order?.status_id) >= 3 && !isLocked;

    const [activeTab, setActiveTab] = useState('catalog'); // 'catalog' | 'create'
    const [catalogSearch, setCatalogSearch] = useState('');
    const [saving, setSaving] = useState(false);
    const [savingQuoteKey, setSavingQuoteKey] = useState(null);
    const [persistedSpOverrides, setPersistedSpOverrides] = useState({}); // { [spId]: updatedSp }

    // Local staged state (zero DB writes until Save!)
    const [stagedSpIds, setStagedSpIds] = useState([]); // number[]
    const [stagedNewQuotes, setStagedNewQuotes] = useState([]); // [{ temp_key, supplier_id, supplier_name, ... }]
    const [quoteEdits, setQuoteEdits] = useState({}); // { [spId]: { detail, weight, youktwat, youktwat_in_kpy, laukkha, lead_time_days, product_remark } }
    const [editingQuoteKey, setEditingQuoteKey] = useState(null); // "sp:{id}" | "new:{temp_key}" | null
    const [selectedApproveKey, setSelectedApproveKey] = useState(''); // "sp:{id}" | "new:{temp_key}" | ""
    const [toOrderDate, setToOrderDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [approveNote, setApproveNote] = useState('');
    const [isDirty, setIsDirty] = useState(false);

    // New quote draft form
    const [newForm, setNewForm] = useState({
        supplier_id: '',
        quality_id: '',
        design_id: '',
        detail: '',
        color: '',
        weight: '',
        weight_in_kpy: '',
        youktwat: '',
        youktwat_in_kpy: '',
        laukkha: '',
        lead_time_days: '30',
        remark: '',
    });

    // Hydrate local staged state whenever opening for a line or bulk queue
    useEffect(() => {
        if (!isOpen || !primaryLine) return;
        setActiveTab('catalog');
        setCatalogSearch('');
        setEditingQuoteKey(null);
        setSavingQuoteKey(null);
        setPersistedSpOverrides({});
        setStagedNewQuotes([]);
        setQuoteEdits({});
        setIsDirty(false);

        if (isBulkMode) {
            // Collect unique attached supplier_product_ids across all queued lines
            const seenIds = new Set();
            const existingIds = [];
            bulkLines.forEach((bl) => {
                (bl.requested_orders || []).forEach((ro) => {
                    const id = Number(ro.supplier_product_id);
                    if (id && !seenIds.has(id)) {
                        seenIds.add(id);
                        existingIds.push(id);
                    }
                });
                const apprId = Number(bl.approved_order?.supplier_product_id || 0);
                if (apprId && !seenIds.has(apprId)) {
                    seenIds.add(apprId);
                    existingIds.push(apprId);
                }
            });
            setStagedSpIds(existingIds);

            const distinctApprIds = Array.from(
                new Set(bulkLines.map((bl) => Number(bl.approved_order?.supplier_product_id || 0)).filter(Boolean))
            );
            setSelectedApproveKey(distinctApprIds.length === 1 ? `sp:${distinctApprIds[0]}` : '');
            setToOrderDate(primaryLine.approved_order?.to_order_date || new Date().toISOString().slice(0, 10));
            setApproveNote(primaryLine.approved_order?.approve_note || '');
        } else {
            const existingIds = (line.requested_orders || [])
                .map((ro) => Number(ro.supplier_product_id))
                .filter(Boolean);
            setStagedSpIds(existingIds);

            setSelectedApproveKey(
                line.approved_order?.supplier_product_id
                    ? `sp:${line.approved_order.supplier_product_id}`
                    : ''
            );
            setToOrderDate(line.approved_order?.to_order_date || new Date().toISOString().slice(0, 10));
            setApproveNote(line.approved_order?.approve_note || '');
        }

        const matchedQuality =
            qualities.find(
                (q) =>
                    primaryLine.product?.gold_type &&
                    String(q.name || '').toLowerCase() === String(primaryLine.product.gold_type).toLowerCase()
            ) ||
            qualities.find((q) => String(q.id) === String(order?.quality_id)) ||
            qualities[0];

        const matchedDesign =
            designs.find(
                (d) =>
                    primaryLine.product?.category &&
                    String(d.name || '').toLowerCase() === String(primaryLine.product.category).toLowerCase()
            ) ||
            designs.find((d) => String(d.id) === String(order?.design_id)) ||
            designs[0];

        setNewForm({
            supplier_id: String(suppliers[0]?.id || ''),
            quality_id: String(matchedQuality?.id || ''),
            design_id: String(matchedDesign?.id || ''),
            detail:
                primaryLine.product_detail ||
                primaryLine.product_name_snapshot ||
                primaryLine.product?.product_name ||
                '',
            color: '',
            weight: primaryLine.weight_min ?? '',
            weight_in_kpy: gramsToKpy(primaryLine.weight_min),
            youktwat: '',
            youktwat_in_kpy: '',
            laukkha: '',
            lead_time_days: '30',
            remark: '',
        });
    }, [isOpen, line?.id, isBulkMode, bulkLines?.length]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    // Lookup map of all known SupplierProducts (from catalog + existing requested_orders)
    const spById = useMemo(() => {
        const map = new Map();
        supplierProducts.forEach((sp) => map.set(Number(sp.id), sp));
        const sourceLines = isBulkMode ? bulkLines : line ? [line] : [];
        sourceLines.forEach((l) => {
            (l?.requested_orders || []).forEach((ro) => {
                if (ro.supplier_product) map.set(Number(ro.supplier_product.id), ro.supplier_product);
            });
            if (l?.approved_order?.supplier_product) {
                map.set(Number(l.approved_order.supplier_product.id), l.approved_order.supplier_product);
            }
        });
        Object.entries(persistedSpOverrides).forEach(([id, sp]) => {
            const existing = map.get(Number(id)) || {};
            map.set(Number(id), { ...existing, ...sp, supplier: sp.supplier || existing.supplier });
        });
        return map;
    }, [supplierProducts, line, bulkLines, isBulkMode, persistedSpOverrides]);

    // Combined staged quotes list (existing attached + newly staged)
    const stagedQuotes = useMemo(() => {
        const list = [];
        stagedSpIds.forEach((id) => {
            const base = spById.get(Number(id));
            if (!base) return;
            const edit = quoteEdits[id] || {};
            list.push({
                key: `sp:${id}`,
                isNew: false,
                spId: id,
                supplier_name: base.supplier?.name || 'Supplier',
                detail: edit.detail ?? base.detail ?? '',
                weight: edit.weight ?? base.weight ?? '',
                youktwat: edit.youktwat ?? base.youktwat ?? 0,
                youktwat_in_kpy: edit.youktwat_in_kpy ?? base.youktwat_in_kpy ?? '',
                laukkha: edit.laukkha ?? base.laukkha ?? 0,
                lead_time_days: edit.lead_time_days ?? base.lead_time_days ?? '',
                product_remark: edit.product_remark ?? base.product_remark ?? '',
                min_ar_date: base.min_ar_date,
                max_ar_date: base.max_ar_date,
                hasLocalEdit: Boolean(quoteEdits[id]),
            });
        });
        stagedNewQuotes.forEach((nq) => {
            list.push({
                key: `new:${nq.temp_key}`,
                isNew: true,
                temp_key: nq.temp_key,
                supplier_id: Number(nq.supplier_id),
                supplier_name: nq.supplier_name || 'New Supplier',
                detail: nq.detail,
                weight: nq.weight,
                youktwat: nq.youktwat || 0,
                youktwat_in_kpy: nq.youktwat_in_kpy || '',
                laukkha: nq.laukkha || 0,
                lead_time_days: nq.lead_time_days,
                product_remark: nq.remark || '',
                hasLocalEdit: true,
            });
        });
        return list;
    }, [stagedSpIds, stagedNewQuotes, spById, quoteEdits]);

    const attachedSpIdSet = useMemo(() => new Set(stagedSpIds.map(String)), [stagedSpIds]);

    const filteredCatalog = useMemo(() => {
        const q = catalogSearch.trim().toLowerCase();
        const bulkProductIds = isBulkMode
            ? new Set(bulkLines.map((bl) => Number(bl.product_id || 0)).filter(Boolean))
            : null;

        return supplierProducts.filter((sp) => {
            if (isBulkMode) {
                if (bulkProductIds.size > 0 && sp.product_id && !bulkProductIds.has(Number(sp.product_id))) {
                    return false;
                }
            } else if (line?.product_id && sp.product_id && Number(sp.product_id) !== Number(line.product_id)) {
                return false;
            }
            if (!q) return true;
            const hay = [
                sp.supplier?.name,
                sp.detail,
                sp.color,
                sp.weight,
                sp.product?.odoo_reference,
                sp.product?.product_name,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return hay.includes(q);
        });
    }, [supplierProducts, catalogSearch, line?.product_id, isBulkMode, bulkLines]);

    const selectedApprovedQuote = useMemo(
        () => stagedQuotes.find((q) => q.key === selectedApproveKey) || null,
        [stagedQuotes, selectedApproveKey]
    );

    if (!isOpen || !primaryLine || typeof document === 'undefined') return null;

    // Local-only handlers (no DB writes!)
    const stageAttachCatalog = (spId) => {
        if (isLocked) return;
        const numId = Number(spId);
        if (!stagedSpIds.includes(numId)) {
            setStagedSpIds((prev) => [...prev, numId]);
            setIsDirty(true);
        }
    };

    const stageRemoveQuote = (quote) => {
        if (isLocked) return;
        if (quote.isNew) {
            setStagedNewQuotes((prev) => prev.filter((q) => q.temp_key !== quote.temp_key));
        } else {
            setStagedSpIds((prev) => prev.filter((id) => Number(id) !== Number(quote.spId)));
        }
        if (selectedApproveKey === quote.key) {
            setSelectedApproveKey('');
        }
        if (editingQuoteKey === quote.key) {
            setEditingQuoteKey(null);
        }
        setIsDirty(true);
    };

    const stageAddNewQuote = (e) => {
        e.preventDefault();
        if (isLocked) return;
        if (!newForm.supplier_id || !newForm.detail.trim() || !newForm.lead_time_days) {
            toast.error('Supplier, detail, and lead time (days) are required.');
            return;
        }
        const supplierObj = suppliers.find((s) => String(s.id) === String(newForm.supplier_id));
        const tempKey = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setStagedNewQuotes((prev) => [
            ...prev,
            {
                ...newForm,
                weight: newForm.weight !== '' && newForm.weight !== null ? newForm.weight : (line?.weight_min ?? 0),
                temp_key: tempKey,
                supplier_name: supplierObj?.name || 'Supplier',
                lead_time_days: Number(newForm.lead_time_days),
                youktwat: newForm.youktwat === '' ? 0 : Number(newForm.youktwat),
                laukkha: newForm.laukkha === '' ? 0 : Number(newForm.laukkha),
            },
        ]);
        if (canApproveSupplier) {
            setSelectedApproveKey(`new:${tempKey}`);
        }
        setActiveTab('catalog');
        setIsDirty(true);
        toast.success('Quote staged — click "Save Changes" to persist.');
    };

    const updateStagedQuoteField = (quote, field, value) => {
        if (isLocked) return;
        if (quote.isNew) {
            setStagedNewQuotes((prev) =>
                prev.map((q) =>
                    q.temp_key === quote.temp_key
                        ? {
                              ...q,
                              [field]: value,
                              ...(field === 'youktwat' ? { youktwat_in_kpy: gramsToKpy(value) } : {}),
                          }
                        : q
                )
            );
        } else {
            const base = spById.get(Number(quote.spId)) || {};
            setQuoteEdits((prev) => {
                const cur = prev[quote.spId] || {
                    detail: base.detail ?? '',
                    weight: base.weight ?? '',
                    youktwat: base.youktwat ?? 0,
                    youktwat_in_kpy: base.youktwat_in_kpy ?? '',
                    laukkha: base.laukkha ?? 0,
                    lead_time_days: base.lead_time_days ?? '',
                    product_remark: base.product_remark ?? '',
                };
                return {
                    ...prev,
                    [quote.spId]: {
                        ...cur,
                        [field]: value,
                        ...(field === 'youktwat' ? { youktwat_in_kpy: gramsToKpy(value) } : {}),
                    },
                };
            });
        }
        setIsDirty(true);
    };

    const handleSaveInlineQuoteEdit = async (quote) => {
        if (isLocked) return;
        const detail = String(quote.detail || '').trim();
        if (!detail) {
            toast.error('Supplier detail is required.');
            return;
        }

        if (quote.isNew) {
            setEditingQuoteKey(null);
            toast.success('Staged quote updated.');
            return;
        }

        const base = spById.get(Number(quote.spId));
        if (!base) {
            setEditingQuoteKey(null);
            return;
        }

        setSavingQuoteKey(quote.key);
        try {
            const payload = {
                supplier_id: Number(base.supplier_id),
                product_id: base.product_id ? Number(base.product_id) : (line?.product_id ? Number(line.product_id) : null),
                quality_id: Number(base.quality_id || qualities[0]?.id || 1),
                design_id: Number(base.design_id || designs[0]?.id || 1),
                detail,
                color: base.color || '',
                weight: Number(quote.weight !== '' && quote.weight !== null ? quote.weight : (base.weight ?? 0)),
                weight_in_kpy: base.weight_in_kpy || '',
                youktwat: quote.youktwat === '' ? 0 : Number(quote.youktwat),
                youktwat_in_kpy: quote.youktwat_in_kpy || gramsToKpy(quote.youktwat),
                laukkha: quote.laukkha === '' ? 0 : Number(quote.laukkha),
                lead_time_days: quote.lead_time_days === '' || quote.lead_time_days === null
                    ? null
                    : Number(quote.lead_time_days),
                product_remark: quote.product_remark || '',
            };

            const res = await axios.put(`/order/supplier-products/${quote.spId}`, payload);
            const updatedSp = res.data?.supplier_product || payload;

            setPersistedSpOverrides((prev) => ({
                ...prev,
                [quote.spId]: {
                    ...base,
                    ...updatedSp,
                },
            }));
            setQuoteEdits((prev) => {
                const next = { ...prev };
                delete next[quote.spId];
                return next;
            });
            setEditingQuoteKey(null);
            toast.success(res.data?.message || 'Supplier info updated.');
            router.reload({ preserveScroll: true, preserveState: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to update supplier info.';
            toast.error(msg);
        } finally {
            setSavingQuoteKey(null);
        }
    };

    const handleCancelInlineQuoteEdit = (quote) => {
        if (!quote.isNew) {
            setQuoteEdits((prev) => {
                const next = { ...prev };
                delete next[quote.spId];
                return next;
            });
        }
        setEditingQuoteKey(null);
    };

    // Single atomic Save to backend
    const handleSaveAll = async () => {
        if (isLocked) return;
        if (selectedApproveKey && !toOrderDate) {
            toast.error('Please set To Order Date for the selected approved supplier.');
            return;
        }

        if (isBulkMode) {
            if (!selectedApprovedQuote) {
                toast.error('Please select 1 supplier quote to apply to all queued lines.');
                return;
            }

            const chosenSupplierId = selectedApprovedQuote.isNew
                ? Number(selectedApprovedQuote.supplier_id)
                : Number(spById.get(Number(selectedApprovedQuote.spId))?.supplier_id || 0);

            if (!chosenSupplierId) {
                toast.error('Unable to resolve supplier ID for the selected quote.');
                return;
            }

            setSaving(true);
            try {
                const res = await axios.post('/order/approvals/bulk-assign-supplier', {
                    order_line_ids: bulkLines.map((bl) => bl.id),
                    supplier_id: chosenSupplierId,
                    to_order_date: toOrderDate,
                    approve_note: approveNote,
                    detail: selectedApprovedQuote.detail || '',
                    youktwat: Number(selectedApprovedQuote.youktwat || 0),
                    youktwat_in_kpy:
                        selectedApprovedQuote.youktwat_in_kpy ||
                        gramsToKpy(selectedApprovedQuote.youktwat),
                    laukkha: Number(selectedApprovedQuote.laukkha || 0),
                    lead_time_days: selectedApprovedQuote.lead_time_days
                        ? Number(selectedApprovedQuote.lead_time_days)
                        : null,
                    product_remark: selectedApprovedQuote.product_remark || '',
                });
                toast.success(res.data?.message || 'Supplier applied to all queued lines.');
                setIsDirty(false);
                onBulkSaved?.(res.data?.assigned_map || {});
                onClose?.();
                router.reload({ preserveScroll: true, preserveState: true });
            } catch (err) {
                const msg =
                    err.response?.data?.message ||
                    Object.values(err.response?.data?.errors || {}).flat()[0] ||
                    'Failed to apply supplier to queued lines.';
                toast.error(msg);
            } finally {
                setSaving(false);
            }
            return;
        }

        setSaving(true);
        try {
            const quoteUpdatesPayload = Object.entries(quoteEdits).map(([spId, ed]) => ({
                supplier_product_id: Number(spId),
                detail: ed.detail,
                weight: Number(ed.weight || 0),
                youktwat: ed.youktwat === '' ? 0 : Number(ed.youktwat),
                youktwat_in_kpy: ed.youktwat_in_kpy || gramsToKpy(ed.youktwat),
                laukkha: ed.laukkha === '' ? 0 : Number(ed.laukkha),
                lead_time_days: ed.lead_time_days === '' ? null : Number(ed.lead_time_days),
                product_remark: ed.product_remark || '',
            }));

            const payload = {
                attached_supplier_product_ids: stagedSpIds,
                new_quotes: stagedNewQuotes.map((nq) => ({
                    temp_key: nq.temp_key,
                    supplier_id: Number(nq.supplier_id),
                    quality_id: nq.quality_id ? Number(nq.quality_id) : null,
                    design_id: nq.design_id ? Number(nq.design_id) : null,
                    detail: nq.detail,
                    color: nq.color || '',
                    weight: Number(nq.weight || 0),
                    weight_in_kpy: nq.weight_in_kpy || gramsToKpy(nq.weight),
                    youktwat: nq.youktwat === '' ? 0 : Number(nq.youktwat),
                    youktwat_in_kpy: nq.youktwat_in_kpy || gramsToKpy(nq.youktwat),
                    laukkha: nq.laukkha === '' ? 0 : Number(nq.laukkha),
                    lead_time_days: Number(nq.lead_time_days || 30),
                    remark: nq.remark || '',
                })),
                quote_updates: quoteUpdatesPayload,
                approved: selectedApprovedQuote
                    ? {
                          key: selectedApprovedQuote.key,
                          to_order_date: toOrderDate,
                          approve_note: approveNote,
                          youktwat: Number(selectedApprovedQuote.youktwat || 0),
                          youktwat_in_kpy:
                              selectedApprovedQuote.youktwat_in_kpy ||
                              gramsToKpy(selectedApprovedQuote.youktwat),
                          laukkha: Number(selectedApprovedQuote.laukkha || 0),
                      }
                    : null,
            };

            const res = await axios.post(
                `/order/orders/${order.id}/lines/${line.id}/supplier-mapping`,
                payload
            );
            toast.success(res.data?.message || 'Supplier mapping saved.');
            setIsDirty(false);
            onClose?.();
            router.reload({ preserveScroll: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to save supplier mapping.';
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    return createPortal(
        <>
            <div
                onClick={onClose}
                className="fixed inset-0 !m-0 z-[1400] bg-slate-900/35 dark:bg-black/55 backdrop-blur-sm transition-opacity"
            />
            <aside
                aria-label="Supplier Attach Drawer"
                className="fixed top-0 right-0 bottom-0 !m-0 z-[1410] w-full max-w-2xl bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col"
            >
                {/* Header with Full Product Info (or Bulk Queue Summary) */}
                {(() => {
                    if (isBulkMode) {
                        const bulkQty = bulkLines.reduce(
                            (sum, bl) => sum + Number(bl.confirmed_qty ?? bl.requested_qty ?? bl.qty ?? 0),
                            0
                        );
                        const bulkGrams =
                            Math.round(
                                bulkLines.reduce((sum, bl) => {
                                    const q = Number(bl.confirmed_qty ?? bl.requested_qty ?? bl.qty ?? 0);
                                    const avgW = (Number(bl.weight_min || 0) + Number(bl.weight_max || 0)) / 2;
                                    return sum + avgW * q;
                                }, 0) * 1000
                            ) / 1000;

                        return (
                            <div className="px-5 py-4 border-b border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-3 min-w-0">
                                        <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                                            <Package className="w-5 h-5" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                                <Truck className="w-3.5 h-3.5 shrink-0" />
                                                <span>Supplier Mapping · Approval Queue ({bulkLines.length} lines)</span>
                                            </div>
                                            <h3 className="mt-1 text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                                                Choose Supplier for {bulkLines.length} Queued Order Line(s)
                                            </h3>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={onClose}
                                        aria-label="Close supplier drawer"
                                        className="p-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-700 transition shrink-0"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>

                                <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/80 dark:bg-slate-800/50 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                                    <span>
                                        Queued Lines:{' '}
                                        <strong className="text-slate-900 dark:text-white">{bulkLines.length}</strong>
                                    </span>
                                    <span>
                                        Total Qty:{' '}
                                        <strong className="text-indigo-700 dark:text-indigo-300">{bulkQty} pcs</strong>
                                    </span>
                                    <span>
                                        Est. Weight:{' '}
                                        <strong className="text-amber-700 dark:text-amber-400">
                                            {bulkGrams.toLocaleString()} g
                                        </strong>
                                    </span>
                                </div>
                            </div>
                        );
                    }

                    const prodImage = line.image_path || line.product?.image_path || null;
                    const prodLength = line.length || line.product?.length || null;
                    const prodOdooRef = line.odoo_reference || line.odoo_reference_snapshot || line.product?.odoo_reference || null;
                    const prodName = line.product_name || line.product_name_snapshot || line.product?.product_name || 'Product';
                    const prodGoldType = line.gold_type || line.product?.gold_type || null;
                    const prodItemName = line.item_name || line.product?.item_name || null;
                    const prodCategory = line.category || line.product?.category || null;
                    const displayQty = line.confirmed_qty ?? line.effective_qty ?? line.requested_qty ?? line.qty ?? 0;

                    return (
                        <div className="px-5 py-4 border-b border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0">
                                    {prodImage ? (
                                        <img
                                            src={`/storage/${prodImage}`}
                                            alt=""
                                            className="w-12 h-12 rounded-xl object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                        />
                                    ) : (
                                        <div className="w-12 h-12 rounded-xl bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                            <Package className="w-5 h-5" />
                                        </div>
                                    )}
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                            <Truck className="w-3.5 h-3.5 shrink-0" />
                                            <span>
                                                Supplier Mapping · {order?.order_number ? `${order.order_number} · ` : ''}Line #{line.id}
                                            </span>
                                            {isLocked && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                                                    <Lock className="w-3 h-3" />
                                                    Price Locked
                                                </span>
                                            )}
                                        </div>
                                        <h3 className="mt-1 text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                                            {prodLength && (
                                                <span className="inline-flex items-center px-1.5 py-0.5 mr-1.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[11px] font-bold align-middle">
                                                    {prodLength}
                                                </span>
                                            )}
                                            {prodOdooRef && (
                                                <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                    [{prodOdooRef}]
                                                </span>
                                            )}
                                            {prodName}
                                        </h3>
                                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                                            {prodGoldType && (
                                                <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold text-[10px]">
                                                    {prodGoldType}
                                                </span>
                                            )}
                                            {prodItemName && (
                                                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[10px]">
                                                    {prodItemName}
                                                </span>
                                            )}
                                            {prodCategory && (
                                                <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px]">
                                                    {prodCategory}
                                                </span>
                                            )}
                                            {line.branch_name && (
                                                <span className="px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold text-[10px]">
                                                    Branch: {line.branch_name}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={onClose}
                                    aria-label="Close supplier drawer"
                                    className="p-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-700 transition shrink-0"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Full Product Spec Strip */}
                            <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/80 dark:bg-slate-800/50 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                                    <span>
                                        Weight:{' '}
                                        <strong className="text-slate-900 dark:text-white">
                                            {line.weight_min ?? '-'} – {line.weight_max ?? '-'} g
                                        </strong>
                                    </span>
                                    {(line.size_min || line.size_max) && (
                                        <span>
                                            Size:{' '}
                                            <strong className="text-slate-900 dark:text-white">
                                                {line.size_min || '-'} – {line.size_max || '-'}
                                            </strong>
                                        </span>
                                    )}
                                    <span>
                                        Qty:{' '}
                                        <strong className="text-indigo-700 dark:text-indigo-300">
                                            {displayQty} pcs
                                        </strong>
                                    </span>
                                    {line.counter_stock !== undefined && line.counter_stock !== null && (
                                        <span>
                                            Stock: <strong className="text-slate-900 dark:text-white">{line.counter_stock}</strong>
                                        </span>
                                    )}
                                    {line.sell_rate !== undefined && line.sell_rate !== null && (
                                        <span>
                                            Sale/Mo: <strong className="text-slate-900 dark:text-white">{line.sell_rate}</strong>
                                        </span>
                                    )}
                                </div>
                                {line.product_detail && (
                                    <div>
                                        Detail: <strong className="text-slate-900 dark:text-white">{line.product_detail}</strong>
                                    </div>
                                )}
                                {line.note && (
                                    <div className="italic text-slate-500 dark:text-slate-400">
                                        Line Note: {line.note}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {/* Body */}
                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                    {/* Locked Price History Callout (when already Ordered / Approved) */}
                    {!isBulkMode && line?.approved_order?.supplier_product && (
                        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 p-3.5 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                    {isLocked ? <Lock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-4 h-4" />}
                                    {isLocked ? 'Locked Order Price Snapshot' : 'Saved Approved Supplier'}:{' '}
                                    {line.approved_order.supplier_product.supplier?.name}
                                </span>
                                {line.approved_order.expected_arrival_date ? (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-semibold text-[11px]">
                                        ETA: {line.approved_order.expected_arrival_date}
                                    </span>
                                ) : line.approved_order.supplier_product.lead_time_days ? (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-semibold text-[11px]">
                                        {line.approved_order.supplier_product.lead_time_days}d from Ordered
                                    </span>
                                ) : null}
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-emerald-900/90 dark:text-emerald-200/90">
                                <span>
                                    Detail: <strong>{line.approved_order.supplier_product.detail}</strong>
                                </span>
                                <span>
                                    အလျော့တွက်: <strong>{line.approved_order.youktwat ?? 0}g</strong>
                                    {line.approved_order.youktwat_in_kpy
                                        ? ` (${line.approved_order.youktwat_in_kpy})`
                                        : ''}
                                </span>
                                <span>
                                    လက်ခ: <strong>{Number(line.approved_order.laukkha || 0).toLocaleString()}</strong>
                                </span>
                                <span>
                                    Order Date: <strong>{line.approved_order.to_order_date}</strong>
                                </span>
                            </div>
                            {line.approved_order.approve_note && (
                                <div className="text-emerald-800/80 dark:text-emerald-300/80 italic">
                                    Note: &ldquo;{line.approved_order.approve_note}&rdquo;
                                </div>
                            )}
                        </div>
                    )}

                    {/* Section 1: Staged Attached Quotes (with Inline Edit & Approve Selection) */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                Attached Supplier Quotes ({stagedQuotes.length})
                            </h4>
                            {!isLocked && (
                                <span className="text-[11px] text-slate-500">
                                    {canApproveSupplier
                                        ? 'Edit price or select 1 supplier to approve, then Save'
                                        : 'Attach available supplier(s) for this product, then Save'}
                                </span>
                            )}
                        </div>

                        {stagedQuotes.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 bg-white/60 dark:bg-slate-800/40 p-4 text-center text-xs text-slate-500">
                                No supplier quotes attached yet. Pick from catalog or stage a new quote below.
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {stagedQuotes.map((q) => {
                                    const isSelected = selectedApproveKey === q.key;
                                    const isEditing = editingQuoteKey === q.key;
                                    return (
                                        <div
                                            key={q.key}
                                            className={`rounded-xl border p-3 text-xs transition ${
                                                isSelected
                                                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500/30'
                                                    : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/70'
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div
                                                    className={`min-w-0 flex-1 ${canApproveSupplier ? 'cursor-pointer' : ''}`}
                                                    onClick={() => {
                                                        if (canApproveSupplier) {
                                                            setSelectedApproveKey(q.key);
                                                            setIsDirty(true);
                                                        }
                                                    }}
                                                >
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {canApproveSupplier && (
                                                            <input
                                                                type="radio"
                                                                name="approve_supplier_quote"
                                                                checked={isSelected}
                                                                onChange={() => {
                                                                    setSelectedApproveKey(q.key);
                                                                    setIsDirty(true);
                                                                }}
                                                                className="text-indigo-600 focus:ring-indigo-500"
                                                            />
                                                        )}
                                                        <span className="font-bold text-slate-900 dark:text-white">
                                                            {q.supplier_name}
                                                        </span>
                                                        {q.isNew && (
                                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                                New (Unsaved)
                                                            </span>
                                                        )}
                                                        {!q.isNew && q.hasLocalEdit && (
                                                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                                                                Edited
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 text-slate-600 dark:text-slate-300 pl-6">
                                                        {q.detail}
                                                        {q.weight ? ` · ${q.weight}g` : ''}
                                                        {` · အလျော့တွက်: ${q.youktwat || 0}g`}
                                                        {` · လက်ခ: ${Number(q.laukkha || 0).toLocaleString()}`}
                                                    </div>
                                                    {q.lead_time_days ? (
                                                        <div className="mt-0.5 text-[11px] text-indigo-700 dark:text-indigo-300 font-medium pl-6">
                                                            Lead Time: {q.lead_time_days} day(s) (starts when Ordered)
                                                        </div>
                                                    ) : null}
                                                </div>

                                                {!isLocked && (
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setEditingQuoteKey(isEditing ? null : q.key)
                                                            }
                                                            className={`p-1.5 rounded-lg transition ${
                                                                isEditing
                                                                    ? 'bg-indigo-100 text-indigo-700'
                                                                    : 'text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-700'
                                                            }`}
                                                            title="Edit supplier product detail & price"
                                                        >
                                                            <Edit3 className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => stageRemoveQuote(q)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                                                            title="Remove quote"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Inline Edit Panel for Supplier Detail, Price, Lead Time & Remark (Gram hidden) */}
                                            {isEditing && !isLocked && (
                                                <div className="mt-3 pt-3 border-t border-stone-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                                    <div className="col-span-2 sm:col-span-3">
                                                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                                            Supplier Detail
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={q.detail}
                                                            onChange={(e) =>
                                                                updateStagedQuoteField(q, 'detail', e.target.value)
                                                            }
                                                            placeholder="Enter supplier detail..."
                                                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                                            အလျော့တွက် (g)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            value={q.youktwat}
                                                            onChange={(e) =>
                                                                updateStagedQuoteField(q, 'youktwat', e.target.value)
                                                            }
                                                            className="no-spinner w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                                            လက်ခ
                                                        </label>
                                                        <input
                                                            type="number"
                                                            value={q.laukkha}
                                                            onChange={(e) =>
                                                                updateStagedQuoteField(q, 'laukkha', e.target.value)
                                                            }
                                                            className="no-spinner w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                                            Lead Time (Days)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            max={365}
                                                            value={q.lead_time_days}
                                                            onChange={(e) =>
                                                                updateStagedQuoteField(q, 'lead_time_days', e.target.value)
                                                            }
                                                            className="no-spinner w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                                                        />
                                                    </div>
                                                    <div className="col-span-2 sm:col-span-3">
                                                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                                            Remark
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={q.product_remark}
                                                            onChange={(e) =>
                                                                updateStagedQuoteField(q, 'product_remark', e.target.value)
                                                            }
                                                            placeholder="Enter supplier remark..."
                                                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                                                        />
                                                    </div>
                                                    <div className="col-span-2 sm:col-span-3 flex items-center justify-end gap-2 pt-1">
                                                        <button
                                                            type="button"
                                                            disabled={savingQuoteKey === q.key}
                                                            onClick={() => handleCancelInlineQuoteEdit(q)}
                                                            className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-700 transition"
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={savingQuoteKey === q.key}
                                                            onClick={() => handleSaveInlineQuoteEdit(q)}
                                                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold disabled:opacity-50 transition shadow-xs"
                                                        >
                                                            <Save className="w-3.5 h-3.5" />
                                                            {savingQuoteKey === q.key ? 'Saving...' : 'Save'}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Unified Approved Supplier & Price Snapshot inside the selected supplier box */}
                                            {isSelected && canApproveSupplier && (
                                                <div className="mt-3 pt-3 border-t border-indigo-200/80 dark:border-indigo-800/70 space-y-2.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                                                            <Lock className="w-3.5 h-3.5 text-indigo-500" />
                                                            Approved Supplier &amp; Price Snapshot ({q.supplier_name})
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedApproveKey('');
                                                                setIsDirty(true);
                                                            }}
                                                            className="text-[11px] text-slate-500 hover:text-rose-600 transition"
                                                        >
                                                            Clear Approval
                                                        </button>
                                                    </div>
                                                    <div className="text-[11px] text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-900/60 border border-indigo-100 dark:border-indigo-900/60 rounded-lg px-3 py-2 flex flex-wrap gap-x-4 gap-y-1">
                                                        <span>
                                                            Locked အလျော့တွက်: <strong>{q.youktwat || 0}g</strong>
                                                        </span>
                                                        <span>
                                                            Locked လက်ခ:{' '}
                                                            <strong>{Number(q.laukkha || 0).toLocaleString()}</strong>
                                                        </span>
                                                        {q.lead_time_days && (
                                                            <span>
                                                                Lead Time: <strong>{q.lead_time_days}d</strong>
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                        <div>
                                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                                To Order Date <span className="text-rose-500">*</span>
                                                            </label>
                                                            <input
                                                                type="date"
                                                                value={toOrderDate}
                                                                onChange={(e) => {
                                                                    setToOrderDate(e.target.value);
                                                                    setIsDirty(true);
                                                                }}
                                                                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                                Approval Note
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={approveNote}
                                                                onChange={(e) => {
                                                                    setApproveNote(e.target.value);
                                                                    setIsDirty(true);
                                                                }}
                                                                placeholder="Optional note..."
                                                                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Section 2: Add Quote Tabs (hidden when price-locked) */}
                    {!isLocked && (
                        <div className="pt-4 border-t border-stone-200/80 dark:border-slate-800 space-y-3">
                            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-stone-200/60 dark:bg-slate-800">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('catalog')}
                                    className={`py-2 px-3 rounded-lg text-xs font-bold transition ${
                                        activeTab === 'catalog'
                                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                    }`}
                                >
                                    Existing Supplier Catalog
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('create')}
                                    className={`py-2 px-3 rounded-lg text-xs font-bold transition ${
                                        activeTab === 'create'
                                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                    }`}
                                >
                                    + New Supplier Quote
                                </button>
                            </div>

                            {activeTab === 'catalog' ? (
                                <div className="space-y-3">
                                    <div className="relative">
                                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            value={catalogSearch}
                                            onChange={(e) => setCatalogSearch(e.target.value)}
                                            placeholder="Search supplier name, detail, weight, or product..."
                                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                                        />
                                    </div>

                                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                        {filteredCatalog.length === 0 ? (
                                            <div className="py-6 text-center text-xs text-slate-400">
                                                No matching supplier quotes found. Switch to &ldquo;+ New Supplier Quote&rdquo;.
                                            </div>
                                        ) : (
                                            filteredCatalog.map((sp) => {
                                                const alreadyAttached = attachedSpIdSet.has(String(sp.id));
                                                return (
                                                    <div
                                                        key={sp.id}
                                                        className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 p-3 text-xs"
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="font-bold text-slate-900 dark:text-white truncate">
                                                                {sp.supplier?.name || 'Supplier'} · {sp.detail}
                                                            </div>
                                                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                                                Weight: {sp.weight ?? '—'}g
                                                                {` · အလျော့တွက်: ${sp.youktwat || 0}g`}
                                                                {` · လက်ခ: ${Number(sp.laukkha || 0).toLocaleString()}`}
                                                                {sp.lead_time_days ? ` · Lead Time: ${sp.lead_time_days}d` : ''}
                                                            </div>
                                                        </div>
                                                        {alreadyAttached ? (
                                                            <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold shrink-0">
                                                                Attached ✓
                                                            </span>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => stageAttachCatalog(sp.id)}
                                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-[11px] font-semibold shrink-0 transition"
                                                            >
                                                                <Plus className="w-3.5 h-3.5" />
                                                                Attach
                                                            </button>
                                                        )}
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <form
                                    onSubmit={stageAddNewQuote}
                                    className="space-y-3 bg-white dark:bg-slate-800/70 rounded-2xl border border-stone-200 dark:border-slate-700 p-4 text-xs"
                                >
                                    {/* Locked Trigger Product Mapping Banner */}
                                    <div className="rounded-xl bg-stone-100/90 dark:bg-slate-900/70 border border-stone-200 dark:border-slate-700 px-3 py-2 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                                <Lock className="w-3 h-3 text-indigo-500" />
                                                {isBulkMode
                                                    ? `Applies to ${bulkLines.length} Queued Order Line(s)`
                                                    : 'Mapped to Current Trigger Product (Read-Only)'}
                                            </div>
                                            <div className="font-bold text-slate-900 dark:text-white truncate mt-0.5">
                                                {isBulkMode
                                                    ? `${bulkLines.length} queued lines selected`
                                                    : `${primaryLine.odoo_reference_snapshot ? `[${primaryLine.odoo_reference_snapshot}] ` : ''}${primaryLine.product_name_snapshot || primaryLine.product?.product_name || 'Product'}`}
                                            </div>
                                        </div>
                                        {!isBulkMode && (
                                            <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                                                {primaryLine.weight_min}–{primaryLine.weight_max} g
                                            </span>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                Supplier <span className="text-rose-500">*</span>
                                            </label>
                                            <select
                                                required
                                                value={newForm.supplier_id}
                                                onChange={(e) => setNewForm({ ...newForm, supplier_id: e.target.value })}
                                                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                            >
                                                <option value="">Select Supplier...</option>
                                                {suppliers.map((s) => (
                                                    <option key={s.id} value={s.id}>
                                                        {s.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                Supplier Detail <span className="text-rose-500">*</span>
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                value={newForm.detail}
                                                onChange={(e) => setNewForm({ ...newForm, detail: e.target.value })}
                                                placeholder="Enter supplier detail..."
                                                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                                                Quality (Read-Only)
                                            </label>
                                            <select
                                                disabled
                                                value={newForm.quality_id}
                                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-100 dark:bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-not-allowed"
                                            >
                                                <option value="">—</option>
                                                {qualities.map((q) => (
                                                    <option key={q.id} value={q.id}>
                                                        {q.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                                                Design (Read-Only)
                                            </label>
                                            <select
                                                disabled
                                                value={newForm.design_id}
                                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-100 dark:bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-not-allowed"
                                            >
                                                <option value="">—</option>
                                                {designs.map((d) => (
                                                    <option key={d.id} value={d.id}>
                                                        {d.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                Arrival Lead Time (Days) <span className="text-rose-500">*</span>
                                            </label>
                                            <input
                                                type="number"
                                                min={1}
                                                max={365}
                                                required
                                                value={newForm.lead_time_days}
                                                onChange={(e) => setNewForm({ ...newForm, lead_time_days: e.target.value })}
                                                className="no-spinner w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                အလျော့တွက် (g)
                                            </label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                value={newForm.youktwat}
                                                onChange={(e) =>
                                                    setNewForm({
                                                        ...newForm,
                                                        youktwat: e.target.value,
                                                        youktwat_in_kpy: gramsToKpy(e.target.value),
                                                    })
                                                }
                                                className="no-spinner w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                                လက်ခ
                                            </label>
                                            <input
                                                type="number"
                                                value={newForm.laukkha}
                                                onChange={(e) => setNewForm({ ...newForm, laukkha: e.target.value })}
                                                className="no-spinner w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                            />
                                        </div>
                                    </div>
                                    <div className="flex justify-end pt-1">
                                        <button
                                            type="submit"
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 text-white text-xs font-semibold transition"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            Add to Staged Quotes
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    )}
                </div>

                {/* Sticky Footer with Explicit Save Button */}
                <div className="px-5 py-3.5 border-t border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-900 flex items-center justify-between gap-3">
                    <div className="text-xs text-slate-500">
                        {isLocked ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <Lock className="w-3.5 h-3.5" />
                                Historical price snapshot is locked
                            </span>
                        ) : isDirty ? (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                Unsaved changes — click Save to apply
                            </span>
                        ) : (
                            <span>No unsaved changes</span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 transition"
                        >
                            {isLocked ? 'Close' : 'Cancel'}
                        </button>
                        {!isLocked && (
                            <button
                                type="button"
                                disabled={saving || !isDirty}
                                onClick={handleSaveAll}
                                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
                            >
                                <Save className="w-3.5 h-3.5" />
                                {saving ? 'Saving...' : 'Save Changes'}
                            </button>
                        )}
                    </div>
                </div>
            </aside>
        </>,
        document.body
    );
}
