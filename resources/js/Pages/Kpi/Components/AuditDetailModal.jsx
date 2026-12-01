import React, { useEffect, useState, useRef } from 'react';
import { useForm, router } from '@inertiajs/react';
import { createPortal } from 'react-dom';
import PhotoCarouselModal from './PhotoCarouselModal';

// Robust image tile: shows skeleton while loading, retry on error
function EvidenceImage({ src, alt, label, remark, isSingle = false, onClick }) {
    const [status, setStatus] = useState('loading'); // loading | loaded | error
    const [retryKey, setRetryKey] = useState(0);

    useEffect(() => {
        setStatus('loading');
        setRetryKey(0);
    }, [src]);

    const handleLoad = () => setStatus('loaded');
    const handleError = () => setStatus('error');
    const handleRetry = (e) => {
        e.stopPropagation();
        setStatus('loading');
        setRetryKey((k) => k + 1);
    };

    const bustedSrc = retryKey > 0 ? `${src}${src.includes('?') ? '&' : '?'}_r=${retryKey}` : src;

    return (
        <div className="flex flex-col rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 shadow-xs">
            <button
                type="button"
                onClick={onClick}
                className={`group relative w-full overflow-hidden bg-slate-100 dark:bg-slate-900/70 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer ${
                    isSingle ? 'min-h-[260px] max-h-[68vh] flex items-center justify-center' : 'aspect-video'
                }`}
            >
                {status === 'loading' && (
                    <div className="absolute inset-0 animate-pulse bg-slate-200 dark:bg-slate-700 flex items-center justify-center">
                        <svg className="w-6 h-6 text-slate-400 dark:text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                    </div>
                )}

                {status === 'error' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-rose-50 dark:bg-rose-950/30">
                        <span className="text-[10px] text-rose-500 font-medium">Failed to load</span>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="text-[10px] px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 hover:bg-rose-200 transition font-semibold cursor-pointer"
                        >
                            Retry
                        </button>
                    </div>
                )}

                <img
                    key={bustedSrc}
                    src={bustedSrc}
                    alt={alt}
                    loading="eager"
                    decoding="async"
                    onLoad={handleLoad}
                    onError={handleError}
                    className={`${
                        isSingle
                            ? 'w-full max-h-[68vh] object-contain'
                            : 'w-full h-full object-cover group-hover:scale-105'
                    } transition duration-200 ${status === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
                />

                {status === 'loaded' && (
                    <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/30 transition flex items-center justify-center">
                        <svg className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7" />
                        </svg>
                    </div>
                )}
            </button>
            {(label || remark) && (
                <div className="px-2.5 py-1.5 border-t border-slate-100 dark:border-slate-700/80">
                    {label && <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">{label}</p>}
                    {remark && <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{remark}</p>}
                </div>
            )}
        </div>
    );
}

const PRIMARY_STATUS_STEPS = [
    { value: 'pending', label: 'Pending' },
    { value: 'waiting_first_approval', label: '1st Approval' },
    { value: 'waiting_final_approval', label: 'Final Approval' },
    { value: 'passed', label: 'Passed' },
];

const EXCEPTION_STATUS_STEPS = [
    { value: 'rejected', label: 'Rejected', tone: 'orange' },
    { value: 'failed_late', label: 'Failed (Late)', tone: 'rose' },
    { value: 'failed_missed', label: 'Failed (Missed)', tone: 'rose' },
    { value: 'excluded', label: 'Excluded', tone: 'slate' },
];

const ALL_STATUS_LABELS = {
    pending: 'Pending',
    waiting_first_approval: '1st Approval',
    waiting_final_approval: 'Final Approval',
    passed: 'Passed',
    rejected: 'Rejected',
    failed_late: 'Failed (Late)',
    failed_missed: 'Failed (Missed)',
    excluded: 'Excluded',
};

function getInitials(name) {
    if (!name) return '?';
    const parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function UserAvatarImage({ src, name, className = 'w-7 h-7' }) {
    const [imgError, setImgError] = useState(false);

    useEffect(() => {
        setImgError(false);
    }, [src]);

    if (src && !imgError) {
        return (
            <img
                src={src}
                alt={name || 'User'}
                onError={() => setImgError(true)}
                className={`${className} rounded-full object-cover`}
            />
        );
    }

    return <span>{getInitials(name)}</span>;
}

export default function AuditDetailModal({
    isOpen,
    onClose,
    selectedMarker,
    isSuperAdmin,
    canApproveTasks = false,
    authUserId = null,
    currentIndex = null,
    totalCount = 0,
    onNavigate,
    markerTypeFilter = null,
    markerTypeCounts = {},
    onTypeFilterChange,
    onlyMyApprovals = false,
    myPendingApprovalCount = 0,
    onToggleOnlyMyApproval,
}) {
    const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(null);
    const [rejectRemark, setRejectRemark] = useState('');
    const [rejectError, setRejectError] = useState('');
    const [showRejectDropdown, setShowRejectDropdown] = useState(false);
    const [showOverrideModal, setShowOverrideModal] = useState(false);
    const [activeApproverTooltipId, setActiveApproverTooltipId] = useState(null);
    const [actionProcessing, setActionProcessing] = useState(false);

    const rejectDropdownRef = useRef(null);
    const approversRowRef = useRef(null);

    const instance = selectedMarker?.instance || {};
    const template = instance.template || selectedMarker?.template || {};
    const latestSubmission = instance.latest_submission || null;
    const images = latestSubmission?.images || [];
    const approvalSteps = latestSubmission?.approval_steps || [];
    const todoTaskText = instance.todo_list?.task || null;

    const myPendingStep = canApproveTasks
        ? approvalSteps.find(
            (s) => s.status === 'pending' && String(s.approver_user_id) === String(authUserId)
        )
        : null;

    const isWaitingApproval = ['waiting_first_approval', 'waiting_final_approval'].includes(instance.status)
        || approvalSteps.some((s) => s.status === 'pending');
    const showApproveBar = !!(myPendingStep && isWaitingApproval);

    const { data, setData, post, processing, errors } = useForm({
        status: instance.status || 'pending',
        failure_reason: instance.failure_reason || '',
    });

    // Reset state when selectedMarker or instance changes
    useEffect(() => {
        if (selectedMarker) {
            setData({
                status: instance.status || 'pending',
                failure_reason: instance.failure_reason || '',
            });
            setSelectedPhotoIndex(null);
            setRejectRemark('');
            setRejectError('');
            setShowRejectDropdown(false);
            setShowOverrideModal(false);
            setActiveApproverTooltipId(null);
        }
    }, [selectedMarker, instance.status, instance.failure_reason, instance.id]);

    // Close popovers on outside click
    useEffect(() => {
        const handleOutside = (e) => {
            if (showRejectDropdown && rejectDropdownRef.current && !rejectDropdownRef.current.contains(e.target)) {
                setShowRejectDropdown(false);
            }
            if (activeApproverTooltipId !== null && approversRowRef.current && !approversRowRef.current.contains(e.target)) {
                setActiveApproverTooltipId(null);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [showRejectDropdown, activeApproverTooltipId]);

    // Body scroll lock
    useEffect(() => {
        if (isOpen && selectedMarker) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isOpen, selectedMarker]);

    // Keyboard: Escape closes inner overlays first, arrows navigate
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (selectedPhotoIndex !== null) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                if (showOverrideModal) {
                    setShowOverrideModal(false);
                } else if (showRejectDropdown) {
                    setShowRejectDropdown(false);
                } else if (activeApproverTooltipId !== null) {
                    setActiveApproverTooltipId(null);
                } else {
                    onClose();
                }
                return;
            }
            if (showOverrideModal || showRejectDropdown) return;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                onNavigate?.(1);
            }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                onNavigate?.(-1);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, selectedPhotoIndex, showOverrideModal, showRejectDropdown, activeApproverTooltipId, onClose, onNavigate]);

    const handleSubmitOverride = (e) => {
        e.preventDefault();
        post(`/kpi/audit/instance/${instance.id}/status`, {
            preserveScroll: true,
            onSuccess: () => setShowOverrideModal(false),
        });
    };

    const handleApprove = () => {
        if (!myPendingStep) return;
        setActionProcessing(true);
        router.post(`/kpi/audit/step/${myPendingStep.id}/approve`, { remark: '' }, {
            preserveScroll: true,
            onSuccess: () => setActionProcessing(false),
            onError: () => setActionProcessing(false),
        });
    };

    const handleReject = (e) => {
        if (e) e.preventDefault();
        if (!myPendingStep) return;
        if (!rejectRemark.trim()) {
            setRejectError('Remark is required to reject.');
            return;
        }
        setRejectError('');
        setActionProcessing(true);
        router.post(`/kpi/audit/step/${myPendingStep.id}/reject`, { remark: rejectRemark }, {
            preserveScroll: true,
            onSuccess: () => {
                setActionProcessing(false);
                setRejectError('');
                setRejectRemark('');
                setShowRejectDropdown(false);
            },
            onError: (errs) => {
                setActionProcessing(false);
                setRejectError(errs?.remark || 'Failed to reject.');
            },
        });
    };

    if (!isOpen || !selectedMarker || typeof document === 'undefined') return null;

    const hasPrev = currentIndex !== null && currentIndex > 0;
    const hasNext = currentIndex !== null && currentIndex < totalCount - 1;

    const activePrimaryIndex = PRIMARY_STATUS_STEPS.findIndex((s) => s.value === data.status);

    return createPortal(
        <>
            {/* Main Inspection Modal (Full-Page, counter-zoomed under html { zoom: 0.75 }) */}
            <div
                style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 9100, scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                className={`zoom-fullscreen-modal bg-white dark:bg-slate-900 flex flex-col overflow-hidden no-scrollbar ${selectedPhotoIndex !== null ? 'hidden' : ''}`}
            >
                <div
                    style={{ position: 'relative', zIndex: 9101, scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                    className="w-full h-full bg-white dark:bg-slate-900 flex flex-col overflow-hidden no-scrollbar"
                >
                    {/* ── Row 1: Compact Status Filter Pills & Need My Approval ── */}
                    {(Object.keys(markerTypeCounts).length > 0 || canApproveTasks) && (() => {
                        const typeMeta = {
                            pending: { label: 'Needs Approval', color: 'amber', icon: '•' },
                            approved: { label: 'Approved', color: 'emerald', icon: '✓' },
                            failed: { label: 'Failed', color: 'rose', icon: '✕' },
                            rejected: { label: 'Rejected', color: 'orange', icon: '!' },
                            overdue: { label: 'Overdue', color: 'rose', icon: '⚠' },
                        };
                        const colorMap = {
                            amber: { active: 'bg-amber-500 text-white border-amber-500', inactive: 'border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30' },
                            emerald: { active: 'bg-emerald-500 text-white border-emerald-500', inactive: 'border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30' },
                            rose: { active: 'bg-rose-500 text-white border-rose-500', inactive: 'border-rose-200 dark:border-rose-700 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30' },
                            orange: { active: 'bg-orange-500 text-white border-orange-500', inactive: 'border-orange-200 dark:border-orange-700 text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/30' },
                        };
                        return (
                            <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-0.5">View:</span>
                                    {Object.entries(markerTypeCounts).map(([type, count]) => {
                                        const meta = typeMeta[type] || { label: type, color: 'amber', icon: '•' };
                                        const colors = colorMap[meta.color] || colorMap.amber;
                                        const isActive = !onlyMyApprovals && markerTypeFilter === type;
                                        return (
                                            <button
                                                key={type}
                                                type="button"
                                                onClick={() => onTypeFilterChange?.(type)}
                                                className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${isActive ? colors.active : `bg-white dark:bg-slate-900 ${colors.inactive}`}`}
                                            >
                                                <span>{meta.icon}</span>
                                                <span>{meta.label}</span>
                                                <span className={`px-1 py-0.2 rounded-full text-[10px] font-bold ${isActive ? 'bg-white/30' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'}`}>
                                                    {count}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                {canApproveTasks && (
                                    <button
                                        type="button"
                                        onClick={() => onToggleOnlyMyApproval?.(!onlyMyApprovals)}
                                        className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                                            onlyMyApprovals
                                                ? 'bg-amber-500 text-white border-amber-600'
                                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-amber-400'
                                        }`}
                                    >
                                        <span>Need My Approval</span>
                                        <span className={`px-1.5 rounded-full text-[10px] font-bold ${onlyMyApprovals ? 'bg-white/30 text-white' : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'}`}>
                                            {myPendingApprovalCount}
                                        </span>
                                    </button>
                                )}
                            </div>
                        );
                    })()}

                    {/* ── Row 2: Compact Single-Row Top Bar (>= md one row) ── */}
                    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 flex flex-col gap-2 md:flex-row md:items-center md:justify-between flex-shrink-0">
                        {/* LEFT: Approve / Reject (with Reject dropdown) + Task Header (clickable for Super Admin Override) */}
                        <div className="flex items-center gap-3 min-w-0 flex-1 flex-wrap md:flex-nowrap">
                            {/* Approve / Reject Controls on Left Side of Page Top */}
                            {showApproveBar && (
                                <div className="flex items-center gap-1.5 shrink-0" ref={rejectDropdownRef}>
                                    <button
                                        type="button"
                                        disabled={actionProcessing}
                                        onClick={handleApprove}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-60 cursor-pointer"
                                    >
                                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                                        </svg>
                                        <span>{actionProcessing ? '…' : 'Approve'}</span>
                                    </button>

                                    <div className="relative">
                                        <button
                                            type="button"
                                            disabled={actionProcessing}
                                            onClick={() => setShowRejectDropdown((prev) => !prev)}
                                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs transition disabled:opacity-60 cursor-pointer ${
                                                showRejectDropdown
                                                    ? 'bg-rose-700 text-white ring-2 ring-rose-400/50'
                                                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                                            }`}
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                            <span>Reject</span>
                                        </button>

                                        {/* Reject Remark Dropdown Input Box */}
                                        {showRejectDropdown && (
                                            <form
                                                onSubmit={handleReject}
                                                className="absolute left-0 top-full mt-2 z-50 w-72 sm:w-80 rounded-2xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xl space-y-2.5"
                                            >
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-rose-700 dark:text-rose-400">
                                                        Reject Step {myPendingStep.step_order ?? myPendingStep.step}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowRejectDropdown(false)}
                                                        className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                                <textarea
                                                    rows={2}
                                                    autoFocus
                                                    value={rejectRemark}
                                                    onChange={(e) => {
                                                        setRejectRemark(e.target.value);
                                                        setRejectError('');
                                                    }}
                                                    placeholder="Enter rejection remark (required)…"
                                                    className="w-full px-3 py-2 text-xs rounded-xl border border-rose-200 dark:border-rose-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                                                />
                                                {rejectError && (
                                                    <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{rejectError}</p>
                                                )}
                                                <div className="flex items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowRejectDropdown(false)}
                                                        className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                                    >
                                                        Cancel
                                                    </button>
                                                    <button
                                                        type="submit"
                                                        disabled={actionProcessing}
                                                        className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition disabled:opacity-60 cursor-pointer"
                                                    >
                                                        {actionProcessing ? 'Rejecting…' : 'Confirm Reject'}
                                                    </button>
                                                </div>
                                            </form>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Clickable Task Header (Super Admin clicks header to open Override Stepper Modal) */}
                            <div
                                onClick={() => {
                                    if (isSuperAdmin) setShowOverrideModal(true);
                                }}
                                title={isSuperAdmin ? 'Click to open Super Admin Status Override' : undefined}
                                className={`min-w-0 flex-1 flex items-center gap-2 flex-wrap md:flex-nowrap ${
                                    isSuperAdmin
                                        ? 'cursor-pointer rounded-xl px-2 py-1 -mx-2 hover:bg-amber-50/80 dark:hover:bg-amber-950/30 transition'
                                        : ''
                                }`}
                            >
                                <span className={`px-2 py-0.5 text-[11px] font-bold rounded-full shrink-0 ${selectedMarker.classes}`}>
                                    {selectedMarker.label}
                                </span>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                    {template.title || 'Task Inspection'}
                                </h3>
                                <span className="hidden lg:inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                    {template.group?.name && (
                                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold">
                                            {template.group.name}
                                        </span>
                                    )}
                                    <span>#{instance.id}</span>
                                    <span>•</span>
                                    <span>{instance.task_date || 'N/A'}</span>
                                </span>
                            </div>
                        </div>

                        {/* RIGHT: Approver Avatars + Admin Override Trigger + Prev/Next + Close */}
                        <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0">
                            {/* Approvers in Top Row */}
                            {approvalSteps.length > 0 && (
                                <div className="flex items-center gap-2" ref={approversRowRef}>
                                    {approvalSteps.map((step) => {
                                        const isPendingStep = step.status === 'pending';
                                        const isApprovedStep = step.status === 'approved';
                                        const isRejectedStep = step.status === 'rejected';
                                        const approverName = step.approver?.name || `Step ${step.step_order ?? step.step}`;
                                        const avatarRing = isPendingStep
                                            ? 'border-amber-500 ring-2 ring-amber-400/70 bg-amber-50 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200'
                                            : isApprovedStep
                                            ? 'border-emerald-500 ring-2 ring-emerald-400/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                                            : isRejectedStep
                                            ? 'border-rose-500 ring-2 ring-rose-400/50 bg-rose-50 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                                            : 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300';

                                        const tooltipOpen = activeApproverTooltipId === step.id;

                                        return (
                                            <div key={step.id} className="relative flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveApproverTooltipId(tooltipOpen ? null : step.id)}
                                                    className={`w-8 h-8 rounded-full border-2 overflow-hidden flex items-center justify-center text-[10px] font-extrabold transition cursor-pointer shrink-0 ${avatarRing}`}
                                                    title={`${approverName} (${step.status})`}
                                                >
                                                    <UserAvatarImage
                                                        src={step.approver?.profile_photo_url}
                                                        name={approverName}
                                                        className="w-full h-full"
                                                    />
                                                </button>

                                                {/* >= md: show name inline */}
                                                <div className="hidden md:flex flex-col leading-tight max-w-[110px]">
                                                    <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                                                        {approverName}
                                                    </span>
                                                    <span className={`text-[9px] font-bold uppercase ${
                                                        isPendingStep ? 'text-amber-600 dark:text-amber-400' :
                                                        isApprovedStep ? 'text-emerald-600 dark:text-emerald-400' :
                                                        isRejectedStep ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                                                    }`}>
                                                        Step {step.step_order ?? step.step} • {step.status}
                                                    </span>
                                                </div>

                                                {/* < md (or on click): tooltip popover */}
                                                {tooltipOpen && (
                                                    <div className="md:hidden absolute right-0 top-full mt-1.5 z-50 whitespace-nowrap rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900 text-white px-2.5 py-1.5 text-[11px] shadow-xl">
                                                        <p className="font-bold">{approverName}</p>
                                                        <p className="text-[10px] text-slate-300 capitalize">
                                                            Step {step.step_order ?? step.step} • {step.status}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="flex items-center gap-1.5">
                                {/* Super Admin Override Trigger Button */}
                                {isSuperAdmin && (
                                    <button
                                        type="button"
                                        onClick={() => setShowOverrideModal(true)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold transition cursor-pointer"
                                        title="Super Admin Audit Status Override"
                                    >
                                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                                        </svg>
                                        <span className="hidden sm:inline">Override</span>
                                    </button>
                                )}

                                {/* Prev / Next Navigation */}
                                {totalCount > 1 && (
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            type="button"
                                            disabled={!hasPrev}
                                            onClick={() => onNavigate?.(-1)}
                                            className="w-7 h-7 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                            title="Previous (←)"
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
                                            </svg>
                                        </button>
                                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1 text-center">
                                            {(currentIndex ?? 0) + 1}/{totalCount}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={!hasNext}
                                            onClick={() => onNavigate?.(1)}
                                            className="w-7 h-7 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                            title="Next (→)"
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                                            </svg>
                                        </button>
                                    </div>
                                )}

                                {/* Close Button */}
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition cursor-pointer"
                                    title="Close (ESC)"
                                >
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* ── Compact Scrollable Body ── */}
                    <div className="flex-1 overflow-y-auto no-scrollbar">
                        <div className="max-w-6xl mx-auto w-full p-4 sm:p-5 space-y-4">
                            {/* Compact Meta Strip (mobile group/date + Todo text + failure note) */}
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="lg:hidden inline-flex items-center gap-1.5">
                                    {template.group?.name && (
                                        <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold">
                                            {template.group.name}
                                        </span>
                                    )}
                                    <span>#{instance.id} • {instance.task_date || 'N/A'}</span>
                                </span>
                                {todoTaskText && (
                                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium">
                                        Todo: <strong>{todoTaskText}</strong>
                                    </span>
                                )}
                                {latestSubmission && (
                                    <span className="ml-auto inline-flex items-center gap-1.5 text-[11px]">
                                        <span className="w-5 h-5 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[9px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                            <UserAvatarImage
                                                src={latestSubmission.submitted_by?.profile_photo_url}
                                                name={latestSubmission.submitted_by?.name || 'User'}
                                                className="w-full h-full"
                                            />
                                        </span>
                                        <span>
                                            Submitted by <strong className="text-slate-700 dark:text-slate-200">{latestSubmission.submitted_by?.name || 'User'}</strong>
                                            {' • '}
                                            {latestSubmission.submitted_at ? new Date(latestSubmission.submitted_at).toLocaleString() : 'N/A'}
                                        </span>
                                    </span>
                                )}
                            </div>

                            {instance.failure_reason && (
                                <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/50">
                                    <strong>Audit / Failure Note:</strong> {instance.failure_reason}
                                </div>
                            )}

                            {/* Submission Evidence */}
                            {latestSubmission ? (
                                <div className="space-y-3">
                                    {latestSubmission.remarks && (
                                        <div className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-200 text-xs">
                                            <span className="font-semibold text-slate-500 dark:text-slate-400 mr-1.5">Remark:</span>
                                            &ldquo;{latestSubmission.remarks}&rdquo;
                                        </div>
                                    )}

                                    {images.length > 0 ? (() => {
                                        const count = images.length;
                                        const photoGridClass =
                                            count === 1
                                                ? 'grid-cols-1'
                                                : count === 2
                                                ? 'grid-cols-1 md:grid-cols-2'
                                                : count <= 6
                                                ? 'grid-cols-2 md:grid-cols-3'
                                                : 'grid-cols-2 md:grid-cols-4';

                                        return (
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                        Evidence Photos ({count})
                                                    </span>
                                                    <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                                                        Click any photo for fullscreen carousel
                                                    </span>
                                                </div>
                                                <div className={`grid gap-3 ${photoGridClass}`}>
                                                    {images.map((img, idx) => (
                                                        <EvidenceImage
                                                            key={img.id ?? img.file_url ?? idx}
                                                            src={img.file_url}
                                                            alt={`Evidence ${idx + 1}`}
                                                            label={img.label || img.title}
                                                            remark={img.remark}
                                                            isSingle={count === 1}
                                                            onClick={() => setSelectedPhotoIndex(idx)}
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })() : (
                                        <div className="p-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 text-xs">
                                            Submitted without photo evidence.
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 text-sm">
                                    No submission evidence attached to this task instance yet.
                                </div>
                            )}

                            {/* Compact Description & Guidelines */}
                            {(template.description || template.guideline) && (
                                <div className="p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 grid gap-3 md:grid-cols-2">
                                    {template.description && (
                                        <div>
                                            <h4 className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300 mb-1">
                                                Task Description
                                            </h4>
                                            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                                {template.description}
                                            </p>
                                        </div>
                                    )}
                                    {template.guideline && (
                                        <div>
                                            <h4 className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300 mb-1">
                                                Guidelines
                                            </h4>
                                            <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                                {template.guideline}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Super Admin Status Override Stepper Popup Modal (Over Full-Page Detail Modal) ── */}
            {isSuperAdmin && showOverrideModal && (
                <div
                    style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 9200 }}
                    className="zoom-fullscreen-modal bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={() => setShowOverrideModal(false)}
                >
                    <form
                        onSubmit={handleSubmitOverride}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-5"
                    >
                        {/* Popup Header */}
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                                    Update Task Status #{instance.id}: {template.title || 'Task'}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Click any step on the progress stepper to transition status:
                                </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-blue-600 px-3 py-1 text-xs font-bold text-white shadow-xs">
                                {ALL_STATUS_LABELS[data.status] || data.status}
                            </span>
                        </div>

                        {/* Primary Workflow Stepper (matching screenshot style) */}
                        <div className="pt-1 pb-2">
                            <div className="flex items-center justify-between">
                                {PRIMARY_STATUS_STEPS.map((step, idx) => {
                                    const isSelected = data.status === step.value;
                                    const isCompleted = activePrimaryIndex >= 0 && idx < activePrimaryIndex;
                                    const isActiveOrPast = isSelected || isCompleted;

                                    return (
                                        <React.Fragment key={step.value}>
                                            <button
                                                type="button"
                                                onClick={() => setData('status', step.value)}
                                                className="group flex flex-col items-center gap-1.5 cursor-pointer focus:outline-none"
                                            >
                                                <div
                                                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition ${
                                                        isActiveOrPast
                                                            ? 'bg-blue-600 text-white shadow-md ring-4 ring-blue-100 dark:ring-blue-950'
                                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-600 group-hover:border-blue-400'
                                                    }`}
                                                >
                                                    {isCompleted || (isSelected && step.value === 'passed') ? (
                                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                                                        </svg>
                                                    ) : (
                                                        idx + 1
                                                    )}
                                                </div>
                                                <span
                                                    className={`text-xs font-bold transition ${
                                                        isSelected
                                                            ? 'text-blue-600 dark:text-blue-400'
                                                            : isCompleted
                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                            : 'text-slate-500 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {step.label}
                                                </span>
                                            </button>

                                            {idx < PRIMARY_STATUS_STEPS.length - 1 && (
                                                <div
                                                    className={`flex-1 h-0.5 mx-2 -mt-5 rounded-full transition ${
                                                        activePrimaryIndex > idx
                                                            ? 'bg-emerald-500'
                                                            : activePrimaryIndex === idx
                                                            ? 'bg-blue-500'
                                                            : 'bg-slate-200 dark:bg-slate-700'
                                                    }`}
                                                />
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Exception / Terminal Status Stepper Row */}
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                                Or set exception / terminal status:
                            </p>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {EXCEPTION_STATUS_STEPS.map((step) => {
                                    const isSelected = data.status === step.value;
                                    const toneClasses = {
                                        orange: isSelected
                                            ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                                            : 'border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/30',
                                        rose: isSelected
                                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                            : 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30',
                                        slate: isSelected
                                            ? 'bg-slate-700 text-white border-slate-700 shadow-sm'
                                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800',
                                    }[step.tone];

                                    return (
                                        <button
                                            key={step.value}
                                            type="button"
                                            onClick={() => setData('status', step.value)}
                                            className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${toneClasses}`}
                                        >
                                            {step.label}
                                        </button>
                                    );
                                })}
                            </div>
                            {errors.status && <p className="text-xs text-rose-500 mt-1.5">{errors.status}</p>}
                        </div>

                        {/* Override Reason */}
                        <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Override Reason / Audit Note <span className="text-rose-500">*</span>
                            </label>
                            <textarea
                                rows={2}
                                value={data.failure_reason}
                                onChange={(e) => setData('failure_reason', e.target.value)}
                                placeholder="Reason for manual audit status override..."
                                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none resize-none"
                            />
                            {errors.failure_reason && <p className="text-xs text-rose-500 mt-1">{errors.failure_reason}</p>}
                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={() => setShowOverrideModal(false)}
                                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={processing}
                                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-60 cursor-pointer"
                            >
                                {processing ? 'Updating…' : 'Apply Status Override'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Photo Carousel Modal */}
            <PhotoCarouselModal
                isOpen={selectedPhotoIndex !== null}
                images={images}
                selectedIndex={selectedPhotoIndex}
                onClose={() => setSelectedPhotoIndex(null)}
                onSelectIndex={(newIdx) => setSelectedPhotoIndex(newIdx)}
            />
        </>,
        document.body
    );
}
