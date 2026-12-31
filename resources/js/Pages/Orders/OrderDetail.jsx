import React, { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { ProductSelect, ProductDetailCombobox } from '../../Components/UI/ProductSelect';
import GlobalTodoModal from '../../Components/Todo/GlobalTodoModal';
import SupplierMappingDrawer from '../../Components/Orders/SupplierMappingDrawer';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Award,
    Building2,
    Calendar,
    CalendarClock,
    CheckCircle2,
    Clock,
    FileCheck2,
    FileText,
    Flag,
    GitBranch,
    History,
    Package,
    Play,
    Quote,
    Save,
    Send,
    ShieldCheck,
    User,
    XCircle,
} from 'lucide-react';

function getPriorityFlagStyle(priority) {
    const raw = `${priority?.color || ''} ${priority?.name || ''}`.toLowerCase();
    if (raw.includes('red') || raw.includes('rose') || raw.includes('urgent') || raw.includes('high') || raw.includes('အရေးကြီး')) {
        return {
            icon: 'text-rose-500 fill-rose-500/20',
            badge: 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300',
        };
    }
    if (raw.includes('amber') || raw.includes('orange') || raw.includes('yellow') || raw.includes('medium') || raw.includes('အမြန်')) {
        return {
            icon: 'text-amber-500 fill-amber-500/20',
            badge: 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300',
        };
    }
    if (raw.includes('green') || raw.includes('emerald') || raw.includes('low')) {
        return {
            icon: 'text-emerald-500 fill-emerald-500/20',
            badge: 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300',
        };
    }
    return {
        icon: 'text-indigo-500 fill-indigo-500/20',
        badge: 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300',
    };
}

export default function OrderDetail({
    order,
    nextOrderId = null,
    statuses = [],
    activeTodo = null,
    activeTodoTask = null,
    todoStatuses = [],
    hasOpenTodo = false,
    nextStatusId = null,
    nextStatusPermission = null,
    canAdvanceDirectly = false,
    directEditableFields = [],
    canViewSupplierInfo = false,
    canMapSupplier = false,
    canCancelOrder = false,
    canCancelLine = false,
    suppliers = [],
    qualities = [],
    designs = [],
    supplierProducts = [],
    products = [],
    productFilterOptions = null,
    users = [],
}) {
    const currentUser = usePage().props.auth?.user ?? null;

    const editableFields = useMemo(() => {
        if (activeTodo && !activeTodo.is_closed && !activeTodo.pending_approval) {
            return activeTodo.rule?.editable_fields || [];
        }
        if (!hasOpenTodo) {
            return directEditableFields || [];
        }
        return [];
    }, [activeTodo, hasOpenTodo, directEditableFields]);
    const canEditField = (field) => editableFields.includes(field);

    // Track inline edits keyed by order_line_id and header
    const [lineEdits, setLineEdits] = useState({});
    const [headerNote, setHeaderNote] = useState(order.note || '');
    const [headerNoteDirty, setHeaderNoteDirty] = useState(false);
    const headerNoteRef = useRef(null);
    const [savingValues, setSavingValues] = useState(false);

    const adjustHeaderNoteHeight = () => {
        const el = headerNoteRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    };

    useLayoutEffect(() => {
        adjustHeaderNoteHeight();
    }, [headerNote, editableFields]);

    useEffect(() => {
        window.addEventListener('resize', adjustHeaderNoteHeight);
        document.fonts?.ready?.then(adjustHeaderNoteHeight);
        return () => window.removeEventListener('resize', adjustHeaderNoteHeight);
    }, []);

    // Close Order Shortfall Modal
    const [closeModalOpen, setCloseModalOpen] = useState(false);
    const [closeRemark, setCloseRemark] = useState('');
    const [closingOrder, setClosingOrder] = useState(false);
    const [shortfallScheduleMode, setShortfallScheduleMode] = useState('now'); // 'now' | 'custom'
    const [shortfallScheduledDate, setShortfallScheduledDate] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() + 14);
        return d.toISOString().slice(0, 10);
    });
    const todayDateStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

    // Cancel Order Modal (requires order.cancel permission)
    const [cancelModalOpen, setCancelModalOpen] = useState(false);
    const [cancelReason, setCancelReason] = useState('');
    const [cancelingOrder, setCancelingOrder] = useState(false);

    // Cancel Single Order Line Modal (available when PO status is New #1)
    const [cancelLineTarget, setCancelLineTarget] = useState(null);
    const [cancelLineReason, setCancelLineReason] = useState('');
    const [cancelingLine, setCancelingLine] = useState(false);

    const handleCancelLine = async () => {
        if (!cancelLineTarget || cancelingLine) return;
        setCancelingLine(true);
        try {
            const res = await axios.post(`/order/orders/${order.id}/lines/${cancelLineTarget.id}/cancel`, {
                cancel_reason: cancelLineReason.trim() || null,
            });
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

    // Traditional Direct Advance Modal (when no Todo owner exists and user has next-state permission)
    const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
    const [advanceRemark, setAdvanceRemark] = useState('');
    const [advancingOrder, setAdvancingOrder] = useState(false);

    // Supplier Mapping Right Drawer
    const [supplierModalLineId, setSupplierModalLineId] = useState(null);
    const activeSupplierLine = useMemo(
        () => (order.lines || []).find((l) => String(l.id) === String(supplierModalLineId)) || null,
        [order.lines, supplierModalLineId]
    );

    // Global Todo Action Drawer/Modal state
    const allowSkipTodo = Boolean(activeTodo?.rule?.allow_skip_approval);
    const [todoGenerateShortfall, setTodoGenerateShortfall] = useState(true);
    const [actionDrawerOpen, setActionDrawerOpen] = useState(false);
    const [inspectedTodoTask, setInspectedTodoTask] = useState(null);

    const openActiveTodoDrawer = () => {
        setInspectedTodoTask(null);
        setActionDrawerOpen(true);
    };

    const openInspectedTodoDrawer = (todoTask) => {
        setInspectedTodoTask(todoTask);
        setActionDrawerOpen(true);
    };

    const modalTodoTask = inspectedTodoTask || activeTodoTask;
    const modalActiveTodo =
        !inspectedTodoTask || String(inspectedTodoTask.id) === String(activeTodo?.id) ? activeTodo : null;

    const isClosingOrderStage =
        Number(order.status_id) === 6 || Number(activeTodo?.rule?.target_status_id) === 7;

    // Require supplier mapping on all order lines before advancing from Status 2 -> 3 (quotes) or 3 -> 4 (approved supplier)
    const supplierMappingGate = useMemo(() => {
        const lines = order.lines || [];
        const total = lines.length;
        const currentStatusId = Number(order.status_id);
        const targetStatusId = Number(activeTodo?.rule?.target_status_id || 0);

        const needsQuoteMapping = currentStatusId === 2 || targetStatusId === 3;
        const needsApprovedSupplier = currentStatusId === 3 || targetStatusId === 4;

        if (!needsQuoteMapping && !needsApprovedSupplier) {
            return { required: false, complete: true, mapped: total, total, label: '', hint: '' };
        }

        if (needsApprovedSupplier) {
            const mapped = lines.filter((l) => Boolean(l.approved_order)).length;
            return {
                required: true,
                complete: total > 0 && mapped === total,
                mapped,
                total,
                label: `Approve Supplier (${mapped}/${total})`,
                hint: `Approve a supplier for all ${total} order line(s) to enable status change (${mapped}/${total} done).`,
            };
        }

        const mapped = lines.filter(
            (l) => Boolean(l.approved_order) || (l.requested_orders && l.requested_orders.length > 0)
        ).length;
        return {
            required: true,
            complete: total > 0 && mapped === total,
            mapped,
            total,
            label: `Map Supplier (${mapped}/${total})`,
            hint: `Attach supplier mapping to all ${total} order line(s) to enable status change (${mapped}/${total} done).`,
        };
    }, [order.lines, order.status_id, activeTodo?.rule?.target_status_id]);

    // Image preview modal state
    const [imagePreview, setImagePreview] = useState(null); // { images: [{ src, label }], index: number }

    useEffect(() => {
        if (!imagePreview) return;
        const onKey = (e) => {
            if (e.key === 'Escape') {
                setImagePreview(null);
            } else if (e.key === 'ArrowRight' && imagePreview.images.length > 1) {
                setImagePreview((prev) =>
                    prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
                );
            } else if (e.key === 'ArrowLeft' && imagePreview.images.length > 1) {
                setImagePreview((prev) =>
                    prev
                        ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length }
                        : null
                );
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [imagePreview]);

    // Qty history popover toggle
    const [expandedHistoryLineId, setExpandedHistoryLineId] = useState(null);

    // Inline Assign Product state for legacy null-product lines
    const [assigningLineId, setAssigningLineId] = useState(null);
    const [pickedProduct, setPickedProduct] = useState(null);
    const [pickedProductDetail, setPickedProductDetail] = useState('');
    const [savingAssignedProduct, setSavingAssignedProduct] = useState(false);

    const handleAssignProduct = async (lineId) => {
        if (!pickedProduct?.id) {
            toast.error('Please select a product first.');
            return;
        }
        setSavingAssignedProduct(true);
        try {
            const res = await axios.post(`/order/orders/${order.id}/lines/${lineId}/assign-product`, {
                product_id: pickedProduct.id,
                product_detail: pickedProductDetail,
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

    const handleLineEdit = (lineId, field, value) => {
        setLineEdits((prev) => ({
            ...prev,
            [lineId]: {
                ...(prev[lineId] || {}),
                [field]: value,
            },
        }));
    };

    const proposedChanges = useMemo(() => {
        const changes = {};
        if (headerNoteDirty && canEditField('note')) {
            changes.header = { note: headerNote };
        }
        if (Object.keys(lineEdits).length > 0) {
            changes.lines = lineEdits;
        }
        return changes;
    }, [lineEdits, headerNote, headerNoteDirty, editableFields]);

    // Auto-generated non-editable prefix summarizing Original → Updated values for the remark
    const remarkChangePrefix = useMemo(() => {
        const fieldLabels = {
            counter_stock: 'Counter Stock',
            sell_rate: 'Sale / Mo',
            confirmed_qty: 'Confirmed Qty',
            approved_qty: 'Approved Qty',
            arrived_qty: 'Arrived Qty',
            return_qty: 'Return Qty',
            closed_qty: 'Closed Qty',
            note: 'Order Note',
        };
        const getOriginalLineValue = (line, field) => {
            switch (field) {
                case 'confirmed_qty':
                    return line.confirmed_qty ?? line.requested_qty ?? 0;
                case 'approved_qty':
                    return line.approved_qty ?? line.confirmed_qty ?? line.requested_qty ?? 0;
                case 'counter_stock':
                    return line.counter_stock ?? 0;
                case 'sell_rate':
                    return line.sell_rate ?? 0;
                case 'arrived_qty':
                    return line.arrived_qty ?? 0;
                case 'return_qty':
                    return line.return_qty ?? 0;
                case 'closed_qty':
                    return line.closed_qty ?? 0;
                default:
                    return line[field] ?? '';
            }
        };

        const entries = [];
        const hasMultipleLines = (order.lines || []).length > 1;

        if (headerNoteDirty && canEditField('note') && String(headerNote) !== String(order.note || '')) {
            entries.push(`Order Note: "${order.note || '—'}" → "${headerNote || '—'}"`);
        }

        Object.entries(lineEdits).forEach(([lineId, fields]) => {
            const line = (order.lines || []).find((l) => String(l.id) === String(lineId));
            if (!line) return;
            const lineTag = hasMultipleLines
                ? `${line.odoo_reference_snapshot || line.product_name_snapshot || `Line #${lineId}`} · `
                : '';

            Object.entries(fields || {}).forEach(([field, newVal]) => {
                const origVal = getOriginalLineValue(line, field);
                if (String(newVal) !== String(origVal)) {
                    const label = fieldLabels[field] || field;
                    entries.push(`${lineTag}${label}: ${origVal} → ${newVal}`);
                }
            });
        });

        return entries.length > 0 ? `[${entries.join('; ')}]` : '';
    }, [lineEdits, headerNote, headerNoteDirty, order.lines, order.note, editableFields]);

    const shortfallInfo = useMemo(() => {
        let total = 0;
        const lines = (order.lines || []).map((line) => {
            const edits = lineEdits[line.id] || {};
            const effQty =
                Number(edits.approved_qty ?? line.approved_qty ?? edits.confirmed_qty ?? line.confirmed_qty ?? line.requested_qty ?? line.qty ?? 0);
            const arrived = Number(edits.arrived_qty ?? line.arrived_qty ?? 0);
            const diff = Math.max(0, effQty - arrived);
            total += diff;
            return { ...line, diff };
        });
        return { total, lines };
    }, [order.lines, lineEdits]);

    const handleCloseOrder = async (generateShortfall) => {
        if (generateShortfall && shortfallScheduleMode === 'custom' && !shortfallScheduledDate) {
            toast.error('Please select a custom schedule date for the shortfall order.');
            return;
        }
        setClosingOrder(true);
        try {
            const combinedRemark = [remarkChangePrefix, closeRemark.trim()].filter(Boolean).join(' ');
            const res = await axios.post(`/order/orders/${order.id}/close`, {
                generate_shortfall_order: generateShortfall,
                shortfall_schedule_mode: generateShortfall ? shortfallScheduleMode : 'now',
                shortfall_scheduled_date:
                    generateShortfall && shortfallScheduleMode === 'custom' ? shortfallScheduledDate : null,
                remark: combinedRemark,
                proposed_changes: Object.keys(proposedChanges).length > 0 ? proposedChanges : undefined,
            });
            toast.success(res.data?.message || 'Order closed.');
            setCloseModalOpen(false);
            setLineEdits({});
            setHeaderNoteDirty(false);
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to close order.');
        } finally {
            setClosingOrder(false);
        }
    };

    const handleCancelOrder = async (e) => {
        e.preventDefault();
        if (!cancelReason.trim()) {
            toast.error('Please enter a cancel reason.');
            return;
        }
        setCancelingOrder(true);
        try {
            const res = await axios.post(`/order/orders/${order.id}/cancel`, {
                cancel_reason: cancelReason.trim(),
            });
            toast.success(res.data?.message || 'Order canceled.');
            setCancelModalOpen(false);
            setCancelReason('');
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to cancel order.');
        } finally {
            setCancelingOrder(false);
        }
    };

    const handleAdvanceOrder = async (e) => {
        e.preventDefault();
        setAdvancingOrder(true);
        try {
            const combinedRemark = [remarkChangePrefix, advanceRemark.trim()].filter(Boolean).join(' ');
            const res = await axios.post(`/order/orders/${order.id}/advance`, {
                remark: combinedRemark,
                proposed_changes: Object.keys(proposedChanges).length > 0 ? proposedChanges : undefined,
            });
            toast.success(res.data?.message || 'Order status updated.');
            setAdvanceModalOpen(false);
            setAdvanceRemark('');
            setLineEdits({});
            setHeaderNoteDirty(false);
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to advance order status.');
        } finally {
            setAdvancingOrder(false);
        }
    };

    const handleSaveDirectValues = async () => {
        if (Object.keys(proposedChanges).length === 0) return;
        setSavingValues(true);
        try {
            const res = await axios.post(`/order/orders/${order.id}/update-values`, {
                proposed_changes: proposedChanges,
                remark: remarkChangePrefix || undefined,
            });
            toast.success(res.data?.message || 'Order values updated.');
            setLineEdits({});
            setHeaderNoteDirty(false);
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to save changes.');
        } finally {
            setSavingValues(false);
        }
    };

    const handleActivateScheduled = async (childId) => {
        try {
            const res = await axios.post(`/order/orders/${childId}/activate-scheduled`);
            toast.success(res.data?.message || 'Scheduled order activated.');
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to activate scheduled order.');
        }
    };

    const openPendingTodo = useMemo(
        () => (order.todo_references || []).map((r) => r.todo).find((t) => t && !t.closed_at) || null,
        [order.todo_references]
    );

    const renderNextActionButton = () => {
        const statusId = Number(order.status_id);

        // Status 3 (Requested -> Approved), Status 4 (Approved -> Ordered), and Status 5 (Ordered -> Arrived)
        // are handled on their dedicated Approvals / Purchases / Issued SPO Receive pages.
        if (statusId === 3 && canViewSupplierInfo) {
            return (
                <AppButton
                    variant="outline"
                    size="sm"
                    iconOnlyOnMobile
                    title="Handle Approval on Approvals Page"
                    aria-label="Go to Approvals"
                    leftIcon={<CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" />}
                    onClick={() => router.visit('/order/approvals')}
                >
                    Go to Approvals →
                </AppButton>
            );
        }

        if (statusId === 4 && canViewSupplierInfo) {
            const firstSupplierId = (order.lines || []).find(
                (l) => l.approved_order?.supplier_product?.supplier_id
            )?.approved_order?.supplier_product?.supplier_id;
            const targetUrl = firstSupplierId
                ? `/order/purchases/supplier/${firstSupplierId}`
                : '/order/purchases';
            return (
                <AppButton
                    variant="outline"
                    size="sm"
                    iconOnlyOnMobile
                    title="Handle Ordering on Purchases Page"
                    aria-label="Go to Purchases"
                    leftIcon={<Send className="w-3.5 h-3.5 text-indigo-600" />}
                    onClick={() => router.visit(targetUrl)}
                >
                    Go to Purchases →
                </AppButton>
            );
        }

        if (statusId === 5 && canViewSupplierInfo) {
            const firstSpoId = (order.lines || []).find((l) => l.supplier_purchase_order?.id)
                ?.supplier_purchase_order?.id;
            const targetUrl = firstSpoId
                ? `/order/arrivals/spo/${firstSpoId}/slip`
                : '/order/arrivals?tab=issued';
            return (
                <AppButton
                    variant="outline"
                    size="sm"
                    iconOnlyOnMobile
                    title="Receive Arrival on Issued Supplier PO Page"
                    aria-label="Go to Receive (SPO)"
                    leftIcon={<Package className="w-3.5 h-3.5 text-indigo-600" />}
                    onClick={() => router.visit(targetUrl)}
                >
                    Receive on Arrivals →
                </AppButton>
            );
        }

        // 1. User is responsible for an active open Todo -> clicking opens the Right Action Drawer
        if (activeTodo && !activeTodo.is_closed) {
            if (activeTodo.pending_approval && activeTodo.can_approve) {
                return (
                    <AppButton
                        variant="primary"
                        size="sm"
                        iconOnlyOnMobile
                        title="Review & Approve Todo"
                        aria-label="Review & Approve Todo"
                        leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
                        onClick={openActiveTodoDrawer}
                    >
                        Review &amp; Approve
                    </AppButton>
                );
            }

            if (activeTodo.is_resolver && !activeTodo.pending_approval) {
                const isDirect = allowSkipTodo && (activeTodo.skip_approval ?? true);
                const targetName = activeTodo.rule?.target_status_name;
                const blockedBySupplier = supplierMappingGate.required && !supplierMappingGate.complete;
                const label = blockedBySupplier
                    ? supplierMappingGate.label
                    : isDirect
                      ? targetName
                          ? `Confirm → ${targetName}`
                          : 'Close & Apply'
                      : 'Send for Approval';

                return (
                    <AppButton
                        variant="primary"
                        size="sm"
                        iconOnlyOnMobile
                        disabled={blockedBySupplier}
                        title={blockedBySupplier ? supplierMappingGate.hint : label}
                        aria-label={label}
                        leftIcon={isDirect ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                        onClick={openActiveTodoDrawer}
                    >
                        {label}
                    </AppButton>
                );
            }
        }

        // 2. Scheduled order -> Activate Now
        if (order.is_scheduled) {
            return (
                <AppButton
                    variant="primary"
                    size="sm"
                    iconOnlyOnMobile
                    title="Activate Scheduled Order"
                    aria-label="Activate Scheduled Order"
                    leftIcon={<Play className="w-3.5 h-3.5" />}
                    onClick={() => handleActivateScheduled(order.id)}
                >
                    Activate Now
                </AppButton>
            );
        }

        // 3. Arrived order -> Close Order (requires order.close when no open Todo)
        if (Number(order.status_id) === 6 && (!hasOpenTodo && canAdvanceDirectly)) {
            return (
                <AppButton
                    variant="primary"
                    size="sm"
                    iconOnlyOnMobile
                    title="Close Order"
                    aria-label="Close Order"
                    leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                    onClick={() => setCloseModalOpen(true)}
                >
                    Close Order
                </AppButton>
            );
        }

        // 4. Traditional next-state button when NO Todo owner exists and user has permission (order.confirm/request/approve/ordered/arrive)
        if (!hasOpenTodo && canAdvanceDirectly && nextStatusId && Number(order.status_id) < 6) {
            const nextStatusName =
                statuses.find((s) => Number(s.id) === Number(nextStatusId))?.name || `Status #${nextStatusId}`;
            const blockedBySupplier = supplierMappingGate.required && !supplierMappingGate.complete;
            const label = blockedBySupplier ? supplierMappingGate.label : `Next → ${nextStatusName}`;

            return (
                <AppButton
                    variant="primary"
                    size="sm"
                    iconOnlyOnMobile
                    disabled={blockedBySupplier}
                    title={blockedBySupplier ? supplierMappingGate.hint : `${label} (${nextStatusPermission || ''})`}
                    aria-label={label}
                    leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                    onClick={() => setAdvanceModalOpen(true)}
                >
                    {label}
                </AppButton>
            );
        }

        // 5. Always show next-action status pill/button even when waiting or completed
        if (Number(order.status_id) === 7) {
            return (
                <AppButton variant="outline" size="sm" iconOnlyOnMobile disabled leftIcon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}>
                    Order Closed
                </AppButton>
            );
        }
        if (Number(order.status_id) === 8) {
            return (
                <AppButton variant="outline" size="sm" iconOnlyOnMobile disabled leftIcon={<XCircle className="w-3.5 h-3.5 text-rose-500" />}>
                    Canceled
                </AppButton>
            );
        }

        const waitingLabel =
            supplierMappingGate.required && !supplierMappingGate.complete
                ? supplierMappingGate.label
                : openPendingTodo?.assigned_user?.name
                  ? `Waiting: ${openPendingTodo.assigned_user.name}`
                  : `Next: ${statuses.find((s) => Number(s.id) === Number(order.status_id) + 1)?.name || 'In Progress'}`;

        return (
            <AppButton
                variant="outline"
                size="sm"
                iconOnlyOnMobile
                disabled
                title={waitingLabel}
                leftIcon={<Clock className="w-3.5 h-3.5 text-amber-500" />}
            >
                {waitingLabel}
            </AppButton>
        );
    };

    const resolvedNextOrderId = useMemo(() => {
        try {
            const raw = sessionStorage.getItem('order_list_return_state');
            if (raw) {
                const saved = JSON.parse(raw);
                if (Array.isArray(saved?.orderIds)) {
                    const idx = saved.orderIds.findIndex((id) => String(id) === String(order.id));
                    if (idx !== -1 && idx + 1 < saved.orderIds.length) {
                        return saved.orderIds[idx + 1];
                    }
                }
            }
        } catch {
            // fallback to backend nextOrderId
        }
        return nextOrderId;
    }, [order.id, nextOrderId]);

    return (
        <AppLayout
            title={order.order_number || `Order #${order.id}`}
            fullWidth
            header={
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Orders"
                        aria-label="Orders"
                        leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                        onClick={() => {
                            try {
                                const raw = sessionStorage.getItem('order_list_return_state');
                                if (raw) {
                                    const saved = JSON.parse(raw);
                                    if (saved?.url && saved.url.startsWith('/order/list')) {
                                        sessionStorage.setItem(
                                            'order_list_return_state',
                                            JSON.stringify({ ...saved, restorePending: true })
                                        );
                                        router.visit(saved.url);
                                        return;
                                    }
                                }
                            } catch {
                                // fallback below
                            }
                            router.visit('/order/list');
                        }}
                    >
                        Orders
                    </AppButton>
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        disabled={!resolvedNextOrderId}
                        title={resolvedNextOrderId ? 'Open Next Order' : 'No next order'}
                        aria-label="Next Order"
                        rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                        onClick={() => resolvedNextOrderId && router.visit(`/order/orders/${resolvedNextOrderId}`)}
                    >
                        Next
                    </AppButton>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                                {order.order_number || `Order #${order.id}`}
                            </h1>
                            {(() => {
                                const activeL = (order.lines || []).filter((l) => l.line_status !== 'canceled');
                                const requestedL = activeL.filter((l) =>
                                    ['requested', 'approved', 'ordered', 'arrived', 'closed'].includes(l.line_status)
                                ).length;
                                const isPartialReq =
                                    Number(order.status_id) === 2 &&
                                    requestedL > 0 &&
                                    requestedL < activeL.length;
                                if (isPartialReq) {
                                    return (
                                        <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 shrink-0">
                                            Partial Request ({requestedL}/{activeL.length})
                                        </span>
                                    );
                                }
                                return (
                                    <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 shrink-0">
                                        {order.status?.name || `Status #${order.status_id}`}
                                    </span>
                                );
                            })()}
                            {order.is_scheduled && (
                                <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 shrink-0">
                                    <CalendarClock className="w-3.5 h-3.5" />
                                    Scheduled for {order.scheduled_for ? new Date(order.scheduled_for).toLocaleDateString() : 'TBD'}
                                </span>
                            )}
                        </div>
                        <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            Branch: {order.branch?.name || '-'} · Department: {order.department?.name || '-'} ·
                            {order.grade?.name ? ` Grade: ${order.grade.name} ·` : ''} Requester: {order.user?.name || '-'}
                        </p>
                    </div>
                </div>
            }
            actions={
                <>
                    {renderNextActionButton()}
                    {canCancelOrder && Number(order.status_id) !== 8 && (
                        <AppButton
                            variant="danger"
                            size="sm"
                            iconOnlyOnMobile
                            title="Cancel Order"
                            aria-label="Cancel Order"
                            leftIcon={<XCircle className="w-3.5 h-3.5" />}
                            onClick={() => setCancelModalOpen(true)}
                        >
                            Cancel Order
                        </AppButton>
                    )}
                </>
            }
        >
            <div className="space-y-6">
                {/* Order Requester Info, Grade Badge & Priority Flag Card */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
                            <div className="flex items-start gap-2.5">
                                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
                                    <User className="h-4 w-4" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[11px] font-medium text-slate-400">Requested By</div>
                                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                                        {order.user?.name || 'Unknown'}
                                    </div>
                                    {order.department?.name && (
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                            {order.department.name}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-start gap-2.5">
                                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    <Building2 className="h-4 w-4" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[11px] font-medium text-slate-400">Branch</div>
                                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                                        {order.branch?.name || 'Unassigned'}
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-start gap-2.5">
                                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    <Calendar className="h-4 w-4" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[11px] font-medium text-slate-400">Order Date</div>
                                    <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                                        {order.created_at
                                            ? new Date(order.created_at).toLocaleDateString(undefined, {
                                                  year: 'numeric',
                                                  month: 'short',
                                                  day: '2-digit',
                                              })
                                            : '—'}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Grade Badge & Priority Flag */}
                        <div className="flex flex-wrap items-center gap-2.5 lg:pl-4 lg:border-l lg:border-stone-200/80 dark:lg:border-slate-800 shrink-0">
                            {order.grade?.name && (
                                <span
                                    title={`Order Grade: ${order.grade.name}`}
                                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-violet-200/90 dark:border-violet-800/70 bg-violet-50/80 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 text-xs font-semibold shadow-2xs"
                                >
                                    <Award className="h-3.5 w-3.5 text-violet-500 dark:text-violet-400" />
                                    <span className="text-[10px] uppercase tracking-wider text-violet-500/90 dark:text-violet-400 font-bold">
                                        Grade
                                    </span>
                                    <span className="font-bold">{order.grade.name}</span>
                                </span>
                            )}
                            {order.priority?.name &&
                                (() => {
                                    const pStyle = getPriorityFlagStyle(order.priority);
                                    return (
                                        <span
                                            title={`Priority: ${order.priority.name}`}
                                            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border text-xs font-semibold shadow-2xs ${pStyle.badge}`}
                                        >
                                            <Flag className={`h-3.5 w-3.5 ${pStyle.icon}`} />
                                            <span>{order.priority.name}</span>
                                        </span>
                                    );
                                })()}
                        </div>
                    </div>

                    {/* Linked Ordered Form (SPO) & Arrival Form (ARR) Slip Links */}
                    {(() => {
                        const spoMap = new Map();
                        const arrMap = new Map();
                        (order.lines || []).forEach((l) => {
                            if (l.supplier_purchase_order?.id) {
                                spoMap.set(l.supplier_purchase_order.id, l.supplier_purchase_order);
                            }
                            (l.arrival_mappings || []).forEach((m) => {
                                const arr = m.arrival_line?.arrival;
                                if (arr?.id) {
                                    arrMap.set(arr.id, arr);
                                }
                            });
                        });
                        const linkedSpos = Array.from(spoMap.values());
                        const linkedArrivals = Array.from(arrMap.values());
                        if (linkedSpos.length === 0 && linkedArrivals.length === 0) return null;

                        return (
                            <div className="mt-4 pt-3.5 border-t border-stone-200/80 dark:border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                                {linkedSpos.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            Ordered Form:
                                        </span>
                                        {linkedSpos.map((spo) => (
                                            <Link
                                                key={spo.id}
                                                href={`/order/arrivals/spo/${spo.id}/slip`}
                                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold hover:bg-indigo-100 dark:hover:bg-indigo-950/70 transition"
                                                title="Open A4 Order Slip"
                                            >
                                                <FileCheck2 className="w-3 h-3" />
                                                {spo.spo_number}
                                            </Link>
                                        ))}
                                    </div>
                                )}
                                {linkedArrivals.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            Arrival Form:
                                        </span>
                                        {linkedArrivals.map((arr) => (
                                            <Link
                                                key={arr.id}
                                                href={`/order/arrivals/${arr.id}/slip`}
                                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition"
                                                title="Open A4 Arrival Slip"
                                            >
                                                <FileText className="w-3 h-3" />
                                                {arr.arrival_number}
                                            </Link>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </div>

                {/* Quote-Style Order Creator Note */}
                {(order.note || canEditField('note')) && (
                    <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
                        <div className="flex items-start gap-3 border-l-4 border-amber-400/90 dark:border-amber-500/80 pl-4">
                            <Quote className="h-5 w-5 text-amber-500/80 shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Order Note {order.user?.name ? `· ${order.user.name}` : ''}
                                    </span>
                                    {canEditField('note') && (
                                        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                                            Editable
                                        </span>
                                    )}
                                </div>
                                {canEditField('note') ? (
                                    <textarea
                                        ref={headerNoteRef}
                                        rows={1}
                                        value={headerNote}
                                        onChange={(e) => {
                                            setHeaderNote(e.target.value);
                                            setHeaderNoteDirty(true);
                                        }}
                                        placeholder="Write any special instructions or remarks for this order..."
                                        className="w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-sm italic leading-relaxed text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-0 focus:outline-none"
                                    />
                                ) : (
                                    <p className="text-sm italic leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-line">
                                        {order.note}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Validator Remark Callout */}
                {order.validator_remark && (
                    <div className="mb-6 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
                        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                                Validator Remark {order.validated_by?.name ? `· ${order.validated_by.name}` : ''}
                            </div>
                            <p className="text-sm text-emerald-950 dark:text-emerald-100 mt-0.5">
                                {order.validator_remark}
                            </p>
                        </div>
                    </div>
                )}

                {/* Parent / Child Backorders & Scheduled Reorders */}
                {(order.parent_order || (order.child_orders && order.child_orders.length > 0)) && (
                    <div className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                            <GitBranch className="w-4 h-4" />
                            Linked Backorders &amp; Scheduled Reorders
                        </div>
                        {order.parent_order && (
                            <div className="text-sm">
                                Parent Order:{' '}
                                <Link
                                    href={`/order/orders/${order.parent_order.id}`}
                                    className="text-indigo-600 hover:underline font-semibold"
                                >
                                    Order #{order.parent_order.id}
                                </Link>
                                {order.backorder_reason && (
                                    <span className="ml-2 text-xs text-slate-500">({order.backorder_reason})</span>
                                )}
                            </div>
                        )}
                        {order.child_orders?.map((child) => (
                            <div
                                key={child.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-sm bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2"
                            >
                                <div>
                                    <Link
                                        href={`/order/orders/${child.id}`}
                                        className="font-semibold text-indigo-600 hover:underline"
                                    >
                                        Child Order #{child.id}
                                    </Link>
                                    <span className="ml-2 text-xs text-slate-500">
                                        Qty: {child.qty} · {child.backorder_reason || 'backorder'}
                                    </span>
                                    {child.is_scheduled && (
                                        <span className="ml-2 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                                            Scheduled: {child.scheduled_for ? new Date(child.scheduled_for).toLocaleDateString() : ''}
                                        </span>
                                    )}
                                </div>
                                {child.is_scheduled && (
                                    <button
                                        type="button"
                                        onClick={() => handleActivateScheduled(child.id)}
                                        className="text-xs font-semibold text-amber-700 hover:underline"
                                    >
                                        Activate Now
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {/* Order Lines Table (with inline Todo-unlocked editable fields & Supplier mapping) */}
                <div className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                            <Package className="w-4 h-4 text-indigo-500" />
                            <span>Order Lines ({order.lines?.length || 0})</span>
                            {(() => {
                                const allLines = order.lines || [];
                                const activeLines = allLines.filter((l) => l.line_status !== 'canceled');
                                const totalL = allLines.length;
                                const requestedL = activeLines.filter((l) =>
                                    ['requested', 'approved', 'ordered', 'arrived', 'closed'].includes(l.line_status)
                                ).length;
                                const approvedL = allLines.filter(
                                    (l) =>
                                        Boolean(l.approved_order) ||
                                        ['approved', 'ordered', 'arrived', 'closed'].includes(l.line_status)
                                ).length;
                                const orderedL = allLines.filter(
                                    (l) => l.line_status === 'ordered' || l.supplier_purchase_order_id
                                ).length;
                                if (Number(order.status_id) === 2 && requestedL > 0 && requestedL < activeLines.length) {
                                    return (
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                            Partial Request ({requestedL}/{activeLines.length} lines)
                                        </span>
                                    );
                                }
                                if (Number(order.status_id) === 3 && approvedL > 0 && approvedL < totalL) {
                                    return (
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                            Approved {approvedL}/{totalL} lines
                                        </span>
                                    );
                                }
                                if (Number(order.status_id) === 4 && orderedL > 0 && orderedL < totalL) {
                                    return (
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                            Ordered {orderedL}/{totalL} lines
                                        </span>
                                    );
                                }
                                return null;
                            })()}
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                            {!hasOpenTodo && Object.keys(proposedChanges).length > 0 && (
                                <AppButton
                                    variant="primary"
                                    size="sm"
                                    disabled={savingValues}
                                    leftIcon={<Save className="w-3.5 h-3.5" />}
                                    onClick={handleSaveDirectValues}
                                >
                                    {savingValues ? 'Saving...' : 'Save Changes'}
                                </AppButton>
                            )}
                        </div>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                <tr>
                                    <th className="px-4 py-3 text-left font-semibold">Product &amp; Detail</th>
                                    <th className="px-3 py-3 text-center font-semibold">Counter Stock</th>
                                    <th className="px-3 py-3 text-center font-semibold">Sale / Mo</th>
                                    <th className="px-3 py-3 text-left font-semibold">Weight Range (g)</th>
                                    <th className="px-3 py-3 text-left font-semibold">Size Range</th>
                                    <th className="px-2 py-3 text-center font-semibold">Req</th>
                                    <th className="px-2 py-3 text-center font-semibold">Conf</th>
                                    <th className="px-2 py-3 text-center font-semibold">Appr</th>
                                    <th className="px-2 py-3 text-center font-semibold">Arr</th>
                                    <th className="px-2 py-3 text-center font-semibold">Ret</th>
                                    <th className="px-2 py-3 text-center font-semibold">Closed</th>
                                    {canViewSupplierInfo && (
                                        <th className="px-3 py-3 text-left font-semibold">Supplier</th>
                                    )}
                                    <th className="px-3 py-3 text-right font-semibold">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {(order.lines || []).map((line) => {
                                    const isLineCanceled = line.line_status === 'canceled';
                                    const edits = lineEdits[line.id] || {};
                                    const renderEditableNumber = (field, fallbackVal) => {
                                        const val = edits[field] !== undefined ? edits[field] : fallbackVal ?? '';
                                        if (isLineCanceled || !canEditField(field)) {
                                            return <span className="font-medium">{fallbackVal ?? '-'}</span>;
                                        }
                                        return (
                                            <input
                                                type="number"
                                                min={0}
                                                value={val}
                                                onChange={(e) => handleLineEdit(line.id, field, e.target.value)}
                                                className="w-16 rounded-lg border-2 border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/40 px-1.5 py-1 text-center font-bold text-indigo-900 dark:text-indigo-200"
                                            />
                                        );
                                    };

                                    return (
                                        <React.Fragment key={line.id}>
                                            <tr
                                                className={
                                                    isLineCanceled
                                                        ? 'bg-rose-50/40 dark:bg-rose-950/20 opacity-65'
                                                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                                                }
                                            >
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-2.5">
                                                        {line.product?.image_path ? (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setImagePreview({
                                                                        images: [
                                                                            {
                                                                                src: `/storage/${line.product.image_path}`,
                                                                                label:
                                                                                    line.product_name_snapshot ||
                                                                                    line.product?.product_name ||
                                                                                    'Product Image',
                                                                            },
                                                                        ],
                                                                        index: 0,
                                                                    })
                                                                }
                                                                className="shrink-0 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-indigo-500 transition cursor-zoom-in"
                                                                title="Click to preview image"
                                                            >
                                                                <img
                                                                    src={`/storage/${line.product.image_path}`}
                                                                    alt=""
                                                                    className="w-9 h-9 object-cover block"
                                                                />
                                                            </button>
                                                        ) : (
                                                            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                                                                <Package className="w-4 h-4" />
                                                            </div>
                                                        )}
                                                        {(() => {
                                                            const canReassignProduct =
                                                                Number(order.status_id) < 7 &&
                                                                (!line.product_id ||
                                                                    line.product?.source_product_key === 'LEGACY-UNMAPPED' ||
                                                                    line.product?.odoo_reference === 'LEGACY' ||
                                                                    !line.odoo_reference_snapshot);
                                                            return (
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                                                                        <span className={isLineCanceled ? 'line-through text-slate-500 dark:text-slate-400' : ''}>
                                                                            {line.product?.length && (
                                                                                <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                                                                    {line.product.length}
                                                                                </span>
                                                                            )}
                                                                            {line.odoo_reference_snapshot && (
                                                                                <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                                                    [{line.odoo_reference_snapshot}]
                                                                                </span>
                                                                            )}
                                                                            {line.product_name_snapshot || line.product?.product_name || 'Product'}
                                                                        </span>
                                                                        {isLineCanceled && (
                                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60">
                                                                                <XCircle className="w-3 h-3" />
                                                                                Canceled
                                                                            </span>
                                                                        )}
                                                                        {!isLineCanceled &&
                                                                            Number(order.status_id) === 2 &&
                                                                            ['requested', 'approved', 'ordered', 'arrived', 'closed'].includes(
                                                                                line.line_status
                                                                            ) && (
                                                                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 capitalize">
                                                                                    {line.line_status}
                                                                                </span>
                                                                            )}
                                                                        {canReassignProduct && assigningLineId !== line.id && (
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
                                                                    {line.product_detail && (
                                                                        <div className="text-[11px] text-slate-500">
                                                                            Detail: {line.product_detail}
                                                                        </div>
                                                                    )}
                                                                    {canReassignProduct && assigningLineId === line.id && (
                                                                        <div className="mt-2 flex flex-wrap items-center gap-1.5 max-w-2xl">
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
                                                                                onClick={() => handleAssignProduct(line.id)}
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
                                                                </div>
                                                            );
                                                        })()}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-center">
                                                    {renderEditableNumber('counter_stock', line.counter_stock)}
                                                </td>
                                                <td className="px-3 py-3 text-center">
                                                    {renderEditableNumber('sell_rate', line.sell_rate ?? 0)}
                                                </td>
                                                <td className="px-3 py-3 whitespace-nowrap">
                                                    {line.weight_min} – {line.weight_max} g
                                                </td>
                                                <td className="px-3 py-3 whitespace-nowrap">
                                                    {line.size_min || line.size_max
                                                        ? `${line.size_min || '-'} – ${line.size_max || '-'}`
                                                        : '—'}
                                                </td>
                                                <td className="px-2 py-3 text-center font-semibold">{line.requested_qty}</td>
                                                <td className="px-2 py-3 text-center">
                                                    {renderEditableNumber('confirmed_qty', line.confirmed_qty ?? line.requested_qty)}
                                                </td>
                                                <td className="px-2 py-3 text-center">
                                                    {renderEditableNumber('approved_qty', line.approved_qty ?? line.confirmed_qty ?? line.requested_qty)}
                                                </td>
                                                <td className="px-2 py-3 text-center">
                                                    {renderEditableNumber('arrived_qty', line.arrived_qty)}
                                                    {Array.isArray(line.arrival_mappings) && line.arrival_mappings.length > 0 && (
                                                        <div className="mt-1 flex flex-col items-center gap-0.5">
                                                            {Array.from(
                                                                new Map(
                                                                    line.arrival_mappings
                                                                        .map((m) => m.arrival_line?.arrival)
                                                                        .filter((a) => a?.id)
                                                                        .map((a) => [a.id, a])
                                                                ).values()
                                                            ).map((arr) => (
                                                                <Link
                                                                    key={arr.id}
                                                                    href={`/order/arrivals/${arr.id}/slip`}
                                                                    className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                                                                    title="View A4 Arrival Slip"
                                                                >
                                                                    {arr.arrival_number}
                                                                </Link>
                                                            ))}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-2 py-3 text-center">
                                                    {renderEditableNumber('return_qty', line.return_qty)}
                                                </td>
                                                <td className="px-2 py-3 text-center">
                                                    {renderEditableNumber('closed_qty', line.closed_qty)}
                                                </td>
                                                {canViewSupplierInfo && (
                                                    <td className="px-3 py-3">
                                                        {line.approved_order?.supplier_product?.supplier?.name ? (
                                                            <div>
                                                                <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                                                                    {line.approved_order.supplier_product.supplier.name}
                                                                </div>
                                                                {line.approved_order.expected_arrival_date ? (
                                                                    <div className="text-[10px] text-slate-500">
                                                                        ETA: {line.approved_order.expected_arrival_date}
                                                                    </div>
                                                                ) : line.approved_order.supplier_product?.lead_time_days ? (
                                                                    <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                                                        {line.approved_order.supplier_product.lead_time_days}d from Ordered
                                                                    </div>
                                                                ) : null}
                                                                {line.supplier_purchase_order?.spo_number && (
                                                                    <Link
                                                                        href={`/order/arrivals/spo/${line.supplier_purchase_order.id}/slip`}
                                                                        className="block text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline mt-0.5"
                                                                        title="View A4 Order Slip"
                                                                    >
                                                                        {line.supplier_purchase_order.spo_number}
                                                                    </Link>
                                                                )}
                                                                {line.line_status === 'pending_approval' && (
                                                                    <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold">
                                                                        Pending Todo ({line.ordered_qty} vs {line.approved_qty ?? line.qty})
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <span className="text-slate-400">
                                                                {line.requested_orders?.length || 0} quote(s)
                                                            </span>
                                                        )}
                                                    </td>
                                                )}
                                                <td className="px-3 py-3 text-right whitespace-nowrap space-x-2">
                                                    {canViewSupplierInfo && canMapSupplier && !isLineCanceled && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSupplierModalLineId(line.id)}
                                                            className="text-indigo-600 hover:underline font-medium"
                                                        >
                                                            Supplier
                                                        </button>
                                                    )}
                                                    {Number(order.status_id) === 1 && canCancelLine && !isLineCanceled && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setCancelLineTarget(line);
                                                                setCancelLineReason('');
                                                            }}
                                                            className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline font-semibold"
                                                            title="Cancel this order line"
                                                        >
                                                            <XCircle className="w-3.5 h-3.5" />
                                                            Cancel
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setExpandedHistoryLineId(
                                                                expandedHistoryLineId === line.id ? null : line.id
                                                            )
                                                        }
                                                        className="text-slate-600 dark:text-slate-400 hover:underline"
                                                    >
                                                        Qty Log ({line.qty_histories?.length || 0})
                                                    </button>
                                                </td>
                                            </tr>

                                            {expandedHistoryLineId === line.id && (
                                                <tr className="bg-slate-50/80 dark:bg-slate-800/30">
                                                    <td colSpan={canViewSupplierInfo ? 13 : 12} className="px-6 py-3">
                                                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                                                            Quantity Audit Trail — Line #{line.id}
                                                        </div>
                                                        <div className="space-y-1">
                                                            {(line.qty_histories || []).map((qh) => (
                                                                <div
                                                                    key={qh.id}
                                                                    className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300"
                                                                >
                                                                    <span className="uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700">
                                                                        {qh.stage}
                                                                    </span>
                                                                    <span>
                                                                        {qh.old_qty ?? '—'} → <strong>{qh.new_qty}</strong> (
                                                                        {qh.diff_qty >= 0 ? `+${qh.diff_qty}` : qh.diff_qty})
                                                                    </span>
                                                                    <span>by {qh.changed_by?.name || 'System'}</span>
                                                                    {qh.approved_by?.name && (
                                                                        <span className="text-emerald-600">
                                                                            approved by {qh.approved_by.name}
                                                                        </span>
                                                                    )}
                                                                    {qh.remark && <span className="italic">"{qh.remark}"</span>}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                            {(order.lines || []).length > 0 && (() => {
                                const totals = (order.lines || []).reduce(
                                    (acc, line) => {
                                        const ed = lineEdits[line.id] || {};
                                        const num = (v) => {
                                            const n = Number(v);
                                            return Number.isFinite(n) ? n : 0;
                                        };
                                        const minW = parseFloat(line.weight_min);
                                        const maxW = parseFloat(line.weight_max);
                                        const avgGram =
                                            !Number.isNaN(minW) && !Number.isNaN(maxW)
                                                ? (minW + maxW) / 2
                                                : !Number.isNaN(minW)
                                                  ? minW
                                                  : !Number.isNaN(maxW)
                                                    ? maxW
                                                    : 0;

                                        const req = num(line.requested_qty);
                                        const conf = num(ed.confirmed_qty ?? line.confirmed_qty ?? line.requested_qty);
                                        const appr = num(ed.approved_qty ?? line.approved_qty ?? line.confirmed_qty ?? line.requested_qty);
                                        const arr = num(ed.arrived_qty ?? line.arrived_qty ?? 0);
                                        const ret = num(ed.return_qty ?? line.return_qty ?? 0);
                                        const closed = num(ed.closed_qty ?? line.closed_qty ?? 0);

                                        acc.req += req;
                                        acc.conf += conf;
                                        acc.appr += appr;
                                        acc.arr += arr;
                                        acc.ret += ret;
                                        acc.closed += closed;

                                        acc.reqGrams += req * avgGram;
                                        acc.confGrams += conf * avgGram;
                                        acc.apprGrams += appr * avgGram;
                                        acc.arrGrams += arr * avgGram;
                                        acc.retGrams += ret * avgGram;
                                        acc.closedGrams += closed * avgGram;
                                        return acc;
                                    },
                                    {
                                        req: 0,
                                        conf: 0,
                                        appr: 0,
                                        arr: 0,
                                        ret: 0,
                                        closed: 0,
                                        reqGrams: 0,
                                        confGrams: 0,
                                        apprGrams: 0,
                                        arrGrams: 0,
                                        retGrams: 0,
                                        closedGrams: 0,
                                    }
                                );
                                const fmtGrams = (g) =>
                                    `${(Math.round(g * 1000) / 1000).toLocaleString('en-US', {
                                        minimumFractionDigits: 0,
                                        maximumFractionDigits: 3,
                                    })} g`;
                                const renderTotalCell = (qty, grams) => (
                                    <td className="px-2 py-3 text-center tabular-nums">
                                        <div className="font-bold text-slate-900 dark:text-white">{qty}</div>
                                        <div className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                                            {fmtGrams(grams)}
                                        </div>
                                    </td>
                                );
                                return (
                                    <tfoot className="bg-slate-50/90 dark:bg-slate-800/70 border-t-2 border-slate-200 dark:border-slate-700">
                                        <tr>
                                            <td colSpan={5} className="px-4 py-3 text-right uppercase tracking-wider text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                                Grand Total
                                                <div className="text-[10px] font-normal normal-case tracking-normal text-slate-400">
                                                    Qty / Est. Grams (qty × avg g)
                                                </div>
                                            </td>
                                            {renderTotalCell(totals.req, totals.reqGrams)}
                                            {renderTotalCell(totals.conf, totals.confGrams)}
                                            {renderTotalCell(totals.appr, totals.apprGrams)}
                                            {renderTotalCell(totals.arr, totals.arrGrams)}
                                            {renderTotalCell(totals.ret, totals.retGrams)}
                                            {renderTotalCell(totals.closed, totals.closedGrams)}
                                            <td colSpan={canViewSupplierInfo ? 2 : 1} />
                                        </tr>
                                    </tfoot>
                                );
                            })()}
                        </table>
                    </div>

                    {/* System-generated Burmese alert when requested qty + stock is lower than monthly sale rate */}
                    {(() => {
                        const alerts = (order.lines || [])
                            .map((line) => {
                                const ed = lineEdits[line.id] || {};
                                const sellRate = Number(ed.sell_rate ?? line.sell_rate ?? 0);
                                const counterStock = Number(ed.counter_stock ?? line.counter_stock ?? 0);
                                const reqQty = Number(line.requested_qty ?? 0);
                                if (sellRate > 0 && counterStock + reqQty < sellRate) {
                                    const nameParts = [
                                        line.product?.length || null,
                                        line.odoo_reference_snapshot ? `[${line.odoo_reference_snapshot}]` : null,
                                        line.product_name_snapshot || line.product?.product_name || 'Product',
                                    ].filter(Boolean);
                                    const shortfall = Math.max(0, Math.round((sellRate - (counterStock + reqQty)) * 100) / 100);
                                    return {
                                        id: line.id,
                                        productName: nameParts.join(' '),
                                        sellRate,
                                        counterStock,
                                        reqQty,
                                        shortfall,
                                    };
                                }
                                return null;
                            })
                            .filter(Boolean);

                        if (alerts.length === 0) return null;

                        return (
                            <div className="border-t border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-5 py-4">
                                <div className="flex items-start gap-2.5">
                                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                        <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                            စနစ်မှ အလိုအလျောက် သတိပေးချက် (မှာယူမှု အရေအတွက် စစ်ဆေးရန်)
                                        </div>
                                        <ul className="space-y-1 text-xs text-amber-950/90 dark:text-amber-100/90 list-disc pl-4">
                                            {alerts.map((a) => (
                                                <li key={a.id} className="leading-relaxed">
                                                    <span className="font-semibold text-slate-900 dark:text-white">
                                                        {a.productName}
                                                    </span>
                                                    {' — '}
                                                    တစ်လပျမ်းမျှအရောင်း (Sale/Mo) <strong>{a.sellRate}</strong> ခု ရှိပြီး
                                                    လက်ကျန် (Counter Stock) <strong>{a.counterStock}</strong> ခုသာ ရှိသော်လည်း
                                                    မှာယူသည့်အရေအတွက် (Req) မှာ <strong>{a.reqQty}</strong> ခုသာ ဖြစ်နေပါသည်။
                                                    (လစဉ်ရောင်းအားထက် <strong>{a.shortfall}</strong> ခု လျော့နည်းနေပါသဖြင့် ပြန်လည်စစ်ဆေးပါ။)
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}
                </div>

                {/* Uploaded Reference Photos */}
                {order.images && order.images.length > 0 && (
                    <div className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                            Reference Photos ({order.images.length})
                        </h3>
                        <div className="flex flex-wrap gap-3">
                            {order.images.map((img, idx) => (
                                <button
                                    key={img.id}
                                    type="button"
                                    onClick={() =>
                                        setImagePreview({
                                            images: order.images.map((item, i) => ({
                                                src: `/storage/${item.orderimg}`,
                                                label: `Reference Photo ${i + 1} of ${order.images.length}`,
                                            })),
                                            index: idx,
                                        })
                                    }
                                    className="block w-24 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-indigo-500 transition cursor-zoom-in"
                                    title="Click to view full image"
                                >
                                    <img
                                        src={`/storage/${img.orderimg}`}
                                        alt="Order reference"
                                        className="w-full h-full object-cover"
                                    />
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Bottom Grid: Linked Todos & Order History */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Linked Todos */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                            <Clock className="w-4 h-4 text-indigo-500" />
                            Workflow Todos ({order.todo_references?.length || 0})
                        </h3>
                        <div className="space-y-2">
                            {(order.todo_references || []).map((ref) => {
                                const t = ref.todo;
                                if (!t) return null;
                                return (
                                    <button
                                        key={ref.id}
                                        type="button"
                                        onClick={() => openInspectedTodoDrawer(t)}
                                        className="w-full text-left block rounded-xl border border-slate-200 dark:border-slate-800 p-3 hover:border-indigo-400 hover:bg-indigo-50/30 dark:hover:bg-slate-800/60 transition cursor-pointer"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                                                #{t.id} · {t.task}
                                            </span>
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                                                    t.closed_at
                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                                }`}
                                            >
                                                {t.status?.status || (t.closed_at ? 'Closed' : 'Open')}
                                            </span>
                                        </div>
                                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                                            <span>
                                                Assignee: {t.assigned_user?.name || '-'}
                                                {t.creation_rule?.name ? ` · Rule: ${t.creation_rule.name}` : ''}
                                            </span>
                                            <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                                View Detail →
                                            </span>
                                        </div>
                                        {t.closing_remark && (
                                            <div className="mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 line-clamp-1 italic">
                                                &ldquo;{t.closing_remark}&rdquo;
                                            </div>
                                        )}
                                    </button>
                                );
                            })}
                            {(!order.todo_references || order.todo_references.length === 0) && (
                                <p className="text-xs text-slate-400">No linked Todos yet.</p>
                            )}
                        </div>
                    </div>

                    {/* Order History Timeline */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                            <History className="w-4 h-4 text-indigo-500" />
                            Order History &amp; Validator Remarks
                        </h3>
                        <div className="space-y-3">
                            {(order.histories || []).map((h) => (
                                <div key={h.id} className="border-l-2 border-indigo-200 dark:border-indigo-800 pl-3">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                                            {h.status?.name || `Status #${h.status_id}`} · {h.user?.name || 'System'}
                                        </span>
                                        <span className="text-[11px] text-slate-400">
                                            {h.created_at ? new Date(h.created_at).toLocaleString() : ''}
                                        </span>
                                    </div>
                                    {h.content && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{h.content}</p>}
                                    {h.validator_remark && (
                                        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 mt-0.5">
                                            Validator Remark: &ldquo;{h.validator_remark}&rdquo;
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Global Todo Drawer / Fullscreen Modal (includes Rule Close, Due Date Change, Request Resolver, Discussion) */}
            {modalTodoTask && (
                <GlobalTodoModal
                    task={modalTodoTask}
                    activeTodo={modalActiveTodo}
                    isOpen={actionDrawerOpen}
                    onClose={() => {
                        setActionDrawerOpen(false);
                        setInspectedTodoTask(null);
                    }}
                    onRuleCompleted={() => router.reload()}
                    defaultPresentation="drawer"
                    hideOpenRelatedDetail
                    users={users}
                    statuses={todoStatuses}
                    currentUser={currentUser}
                    proposedChanges={proposedChanges}
                    remarkChangePrefix={remarkChangePrefix}
                    stagedChangesSummary={
                        (Object.keys(proposedChanges.lines || {}).length > 0 ||
                            Object.keys(proposedChanges.header || {}).length > 0) && (
                            <div className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 p-3 text-xs space-y-2">
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    Staged Inline Edits
                                </div>
                                {proposedChanges.header?.note !== undefined && (
                                    <div className="text-slate-600 dark:text-slate-300">
                                        Order Note:{' '}
                                        <span className="font-medium">&ldquo;{proposedChanges.header.note}&rdquo;</span>
                                    </div>
                                )}
                                {Object.entries(proposedChanges.lines || {}).map(([lineId, fields]) => {
                                    const matchedLine = (order.lines || []).find((l) => String(l.id) === String(lineId));
                                    const lineLabel =
                                        matchedLine?.product_name_snapshot ||
                                        matchedLine?.product?.product_name ||
                                        `Line #${lineId}`;
                                    return (
                                        <div
                                            key={lineId}
                                            className="rounded-lg bg-stone-50 dark:bg-slate-900/70 px-2.5 py-1.5 space-y-0.5"
                                        >
                                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                                                {lineLabel}
                                            </div>
                                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-indigo-700 dark:text-indigo-300">
                                                {Object.entries(fields).map(([k, v]) => (
                                                    <span key={k}>
                                                        {k}: <strong>{v}</strong>
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )
                    }
                    extraCloseContent={({ isDirectClose }) =>
                        isClosingOrderStage && shortfallInfo.total > 0 && isDirectClose ? (
                            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-3 space-y-3">
                                <label className="flex items-start gap-2.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={todoGenerateShortfall}
                                        onChange={(e) => setTodoGenerateShortfall(e.target.checked)}
                                        className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                                    />
                                    <span className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                                        <strong className="block">
                                            Generate Shortfall Order for {shortfallInfo.total} unit(s)
                                        </strong>
                                        Creates a linked backorder at close for quantities not yet arrived.
                                    </span>
                                </label>

                                {todoGenerateShortfall && (
                                    <div className="pt-2 border-t border-amber-200/80 dark:border-amber-800/70 space-y-2">
                                        <div className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                            <CalendarClock className="w-3.5 h-3.5" />
                                            Schedule Date
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setShortfallScheduleMode('now')}
                                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                                    shortfallScheduleMode === 'now'
                                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-amber-200 dark:border-slate-700 hover:bg-amber-100/50'
                                                }`}
                                            >
                                                Now (Immediate)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setShortfallScheduleMode('custom')}
                                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                                    shortfallScheduleMode === 'custom'
                                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-amber-200 dark:border-slate-700 hover:bg-amber-100/50'
                                                }`}
                                            >
                                                Custom Date
                                            </button>
                                        </div>
                                        {shortfallScheduleMode === 'custom' && (
                                            <input
                                                type="date"
                                                min={todayDateStr}
                                                value={shortfallScheduledDate}
                                                onChange={(e) => setShortfallScheduledDate(e.target.value)}
                                                className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                            />
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : null
                    }
                    validateBeforeClose={({ isDirectClose }) => {
                        const willGenerate =
                            isClosingOrderStage && shortfallInfo.total > 0 && isDirectClose && todoGenerateShortfall;
                        if (willGenerate && shortfallScheduleMode === 'custom' && !shortfallScheduledDate) {
                            toast.error('Please select a custom schedule date for the shortfall order.');
                            return false;
                        }
                        return true;
                    }}
                    getExtraClosePayload={() =>
                        isClosingOrderStage && shortfallInfo.total > 0
                            ? {
                                  generate_shortfall_order: todoGenerateShortfall,
                                  shortfall_schedule_mode: todoGenerateShortfall ? shortfallScheduleMode : 'now',
                                  shortfall_scheduled_date:
                                      todoGenerateShortfall && shortfallScheduleMode === 'custom'
                                          ? shortfallScheduledDate
                                          : null,
                              }
                            : {}
                    }
                />
            )}

            {/* Traditional Next-State Confirm Modal (when no Todo owner exists) */}
            {advanceModalOpen && nextStatusId && (
                <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
                    <form
                        onSubmit={handleAdvanceOrder}
                        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4"
                    >
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <CheckCircle2 className="w-5 h-5 text-indigo-600" />
                            Move to{' '}
                            {statuses.find((s) => Number(s.id) === Number(nextStatusId))?.name ||
                                `Status #${nextStatusId}`}
                        </h3>

                        <p className="text-xs text-slate-600 dark:text-slate-400">
                            No Todo task is assigned for this step. Add an optional remark to advance{' '}
                            <strong>{order.order_number || `Order #${order.id}`}</strong> directly using your{' '}
                            <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                                {nextStatusPermission || 'permission'}
                            </code>{' '}
                            permission.
                        </p>

                        {remarkChangePrefix && (
                            <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 px-3 py-2 text-xs text-indigo-800 dark:text-indigo-200">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500 mb-0.5">
                                    Value Changes To Apply
                                </div>
                                <div className="font-mono">{remarkChangePrefix}</div>
                            </div>
                        )}

                        <textarea
                            rows={3}
                            value={advanceRemark}
                            onChange={(e) => setAdvanceRemark(e.target.value)}
                            placeholder="Optional validator remark..."
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />

                        <div className="flex justify-end gap-2">
                            <AppButton variant="outline" onClick={() => setAdvanceModalOpen(false)}>
                                Cancel
                            </AppButton>
                            <AppButton type="submit" variant="primary" disabled={advancingOrder}>
                                {advancingOrder ? 'Updating...' : 'Confirm Status Change'}
                            </AppButton>
                        </div>
                    </form>
                </div>
            )}

            {/* Cancel Order Modal */}
            {cancelModalOpen && (
                <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
                    <form
                        onSubmit={handleCancelOrder}
                        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4"
                    >
                        <h3 className="text-lg font-bold text-rose-700 dark:text-rose-400 flex items-center gap-2">
                            <XCircle className="w-5 h-5" />
                            Cancel {order.order_number || `Order #${order.id}`}
                        </h3>

                        <p className="text-xs text-slate-600 dark:text-slate-400">
                            Canceling this order will mark it as Canceled from its current state and auto-close any open
                            linked Todo tasks. Please provide a reason.
                        </p>

                        <textarea
                            rows={3}
                            required
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            placeholder="Enter cancel reason..."
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                        />

                        <div className="flex justify-end gap-2">
                            <AppButton
                                variant="outline"
                                onClick={() => setCancelModalOpen(false)}
                            >
                                Keep Order
                            </AppButton>
                            <AppButton
                                type="submit"
                                variant="danger"
                                disabled={cancelingOrder || !cancelReason.trim()}
                            >
                                {cancelingOrder ? 'Canceling...' : 'Confirm Cancel'}
                            </AppButton>
                        </div>
                    </form>
                </div>
            )}

            {/* Close Order Shortfall Modal */}
            {closeModalOpen && (
                <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
                    <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                            Close {order.order_number || `Order #${order.id}`}
                        </h3>

                        {shortfallInfo.total > 0 ? (
                            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-3">
                                <div>
                                    <strong>Arrival Shortfall Detected:</strong> {shortfallInfo.total} unit(s) have not
                                    arrived yet. You can generate a shortfall order for the remaining diff qty (now or on
                                    a custom schedule date), or close without generating.
                                </div>
                                <div className="pt-2 border-t border-amber-200/80 dark:border-amber-800/70 space-y-2">
                                    <div className="text-[11px] font-semibold flex items-center gap-1.5">
                                        <CalendarClock className="w-3.5 h-3.5" />
                                        Shortfall Order Schedule
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setShortfallScheduleMode('now')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                                shortfallScheduleMode === 'now'
                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-amber-200 dark:border-slate-700 hover:bg-amber-100/50'
                                            }`}
                                        >
                                            Now (Immediate)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShortfallScheduleMode('custom')}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                                shortfallScheduleMode === 'custom'
                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-amber-200 dark:border-slate-700 hover:bg-amber-100/50'
                                            }`}
                                        >
                                            Custom Schedule Date
                                        </button>
                                    </div>
                                    {shortfallScheduleMode === 'custom' && (
                                        <input
                                            type="date"
                                            min={todayDateStr}
                                            value={shortfallScheduledDate}
                                            onChange={(e) => setShortfallScheduledDate(e.target.value)}
                                            className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                        />
                                    )}
                                </div>
                            </div>
                        ) : (
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                                All ordered quantities have arrived. Add a closing remark if needed.
                            </p>
                        )}

                        <textarea
                            rows={3}
                            value={closeRemark}
                            onChange={(e) => setCloseRemark(e.target.value)}
                            placeholder="Closing / Validator remark..."
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm"
                        />

                        <div className="flex flex-wrap justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setCloseModalOpen(false)}
                                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={closingOrder}
                                onClick={() => handleCloseOrder(false)}
                                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-50"
                            >
                                Close Without Generating
                            </button>
                            {shortfallInfo.total > 0 && (
                                <button
                                    type="button"
                                    disabled={
                                        closingOrder ||
                                        (shortfallScheduleMode === 'custom' && !shortfallScheduledDate)
                                    }
                                    onClick={() => handleCloseOrder(true)}
                                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                    {shortfallScheduleMode === 'custom'
                                        ? `Close & Schedule (${shortfallScheduledDate || '...'})`
                                        : `Close & Create Now (${shortfallInfo.total})`}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Image Preview Lightbox Modal */}
            {imagePreview &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4"
                        onClick={() => setImagePreview(null)}
                    >
                        <div
                            className="relative max-w-4xl w-full flex flex-col items-center"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="w-full flex items-center justify-between mb-2 px-1 text-white">
                                <span className="text-xs font-medium opacity-90 truncate">
                                    {imagePreview.images[imagePreview.index]?.label}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setImagePreview(null)}
                                    className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
                                    aria-label="Close image preview"
                                >
                                    <XCircle className="w-5 h-5" />
                                </button>
                            </div>

                            <div className="relative flex items-center justify-center w-full">
                                {imagePreview.images.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setImagePreview((prev) => ({
                                                ...prev,
                                                index:
                                                    (prev.index - 1 + prev.images.length) %
                                                    prev.images.length,
                                            }))
                                        }
                                        className="absolute left-2 z-10 p-2 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white transition"
                                        aria-label="Previous image"
                                    >
                                        <ArrowLeft className="w-5 h-5" />
                                    </button>
                                )}

                                <img
                                    src={imagePreview.images[imagePreview.index]?.src}
                                    alt={imagePreview.images[imagePreview.index]?.label || 'Preview'}
                                    className="max-h-[82vh] max-w-full rounded-2xl object-contain shadow-2xl bg-slate-900"
                                />

                                {imagePreview.images.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setImagePreview((prev) => ({
                                                ...prev,
                                                index: (prev.index + 1) % prev.images.length,
                                            }))
                                        }
                                        className="absolute right-2 z-10 p-2 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white transition"
                                        aria-label="Next image"
                                    >
                                        <ArrowRight className="w-5 h-5" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}

            {/* Supplier Mapping Right Drawer (mirrors legacy PerOrder attach/create/remove/approve flow) */}
            {canViewSupplierInfo && canMapSupplier && (
                <SupplierMappingDrawer
                    isOpen={supplierModalLineId !== null}
                    onClose={() => setSupplierModalLineId(null)}
                    order={order}
                    line={activeSupplierLine}
                    suppliers={suppliers}
                    qualities={qualities}
                    designs={designs}
                    supplierProducts={supplierProducts}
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
                                        {cancelLineTarget.product_name_snapshot ||
                                            cancelLineTarget.product?.product_name ||
                                            `Line #${cancelLineTarget.id}`}
                                    </strong>{' '}
                                    from {order.order_number || `Order #${order.id}`}?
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
                                    onClick={handleCancelLine}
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
