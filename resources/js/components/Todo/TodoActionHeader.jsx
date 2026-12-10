import React, { useState } from 'react';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertCircle,
    CalendarClock,
    CheckCircle2,
    Clock,
    GitBranch,
    Send,
    ShieldCheck,
    XCircle,
} from 'lucide-react';

/**
 * Reusable sticky Todo Action Header mounted on any module detail page when `?todo_id=` is active.
 */
export default function TodoActionHeader({
    activeTodo,
    proposedChanges = {},
    hasArrivalShortfall = false,
    shortfallTotal = 0,
    onCompleted,
    // Optional controlled state from parent (so Top App Bar Next Action button shares exact state)
    skipApproval: controlledSkipApproval,
    onSkipApprovalChange,
    remark: controlledRemark,
    onRemarkChange,
    generateShortfallOrder: controlledGenerateShortfall,
    onGenerateShortfallOrderChange,
    submitting: controlledSubmitting,
    onSubmitClose,
    onApproveRespond,
}) {
    if (!activeTodo) return null;

    const allowSkip = Boolean(activeTodo.rule?.allow_skip_approval);
    const [internalSkipApproval, setInternalSkipApproval] = useState(
        activeTodo.skip_approval !== undefined && activeTodo.skip_approval !== null
            ? Boolean(activeTodo.skip_approval)
            : allowSkip
    );
    const [internalRemark, setInternalRemark] = useState('');
    const [internalGenerateShortfall, setInternalGenerateShortfall] = useState(true);
    const [scheduleDays, setScheduleDays] = useState(14);
    const [internalSubmitting, setInternalSubmitting] = useState(false);

    const skipApproval = controlledSkipApproval !== undefined ? controlledSkipApproval : internalSkipApproval;
    const setSkipApproval = onSkipApprovalChange || setInternalSkipApproval;
    const remark = controlledRemark !== undefined ? controlledRemark : internalRemark;
    const setRemark = onRemarkChange || setInternalRemark;
    const generateShortfallOrder =
        controlledGenerateShortfall !== undefined ? controlledGenerateShortfall : internalGenerateShortfall;
    const setGenerateShortfallOrder = onGenerateShortfallOrderChange || setInternalGenerateShortfall;
    const submitting = controlledSubmitting !== undefined ? controlledSubmitting : internalSubmitting;

    const pending = activeTodo.pending_approval;
    const qtyDiffs = pending?.qty_diffs || {};
    const hasQtyDiffs = Object.keys(qtyDiffs).length > 0;
    const totalDiffQty = Object.values(qtyDiffs).reduce((sum, v) => sum + Number(v || 0), 0);

    const handleCloseSubmit = async () => {
        if (onSubmitClose) {
            return onSubmitClose();
        }
        setInternalSubmitting(true);
        try {
            const payload = {
                remark,
                skip_approval: allowSkip ? skipApproval : false,
                proposed_changes: proposedChanges,
            };
            if (hasArrivalShortfall) {
                payload.generate_shortfall_order = generateShortfallOrder;
            }
            const res = await axios.patch(`/todo/tasks/${activeTodo.id}/close`, payload);
            toast.success(res.data?.message || 'Task updated.');
            if (onCompleted) {
                onCompleted(res.data);
            } else {
                router.reload();
            }
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to submit task closure.';
            toast.error(msg);
        } finally {
            setInternalSubmitting(false);
        }
    };

    const handleApproveRespond = async (action, recreateDiff = false) => {
        if (onApproveRespond) {
            return onApproveRespond(action, recreateDiff, Number(scheduleDays) || 14);
        }
        if (!pending?.comment_id) return;
        setInternalSubmitting(true);
        try {
            const res = await axios.post(`/todo/task-comments/${pending.comment_id}/respond`, {
                action,
                reason: remark,
                recreate_diff_after_weeks: recreateDiff,
                schedule_days: Number(scheduleDays) || 14,
            });
            toast.success(res.data?.message || 'Response recorded.');
            if (onCompleted) {
                onCompleted(res.data);
            } else {
                router.reload();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to respond to approval request.');
        } finally {
            setInternalSubmitting(false);
        }
    };

    const isDirectClose = allowSkip && skipApproval;

    return (
        <div className="sticky top-2 z-30 mb-6 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-gradient-to-r from-indigo-50 via-white to-sky-50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/60 shadow-lg p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-indigo-100 dark:border-slate-800 pb-3 mb-3">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-600 text-white">
                            Todo #{activeTodo.id}
                        </span>
                        {activeTodo.rule && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200">
                                <GitBranch className="w-3.5 h-3.5" />
                                {activeTodo.batch?.closed}/{activeTodo.batch?.total} Done ·{' '}
                                {(activeTodo.rule.completion_logic || 'and').toUpperCase()}
                                {activeTodo.rule.target_status_name
                                    ? ` → ${activeTodo.rule.target_status_name}`
                                    : ''}
                            </span>
                        )}
                        {activeTodo.is_closed ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Closed ({activeTodo.status})
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                                <Clock className="w-3.5 h-3.5" />
                                {activeTodo.due_date
                                    ? `Due: ${new Date(activeTodo.due_date).toLocaleString()}`
                                    : 'No SLA Due Date'}
                            </span>
                        )}
                    </div>
                    <h2 className="mt-1.5 text-base font-bold text-slate-900 dark:text-white">
                        {activeTodo.task}
                    </h2>
                    {activeTodo.rule?.editable_fields?.length > 0 && !activeTodo.is_closed && (
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            Editable fields unlocked below:{' '}
                            <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                                {activeTodo.rule.editable_fields.join(', ')}
                            </span>
                        </p>
                    )}
                </div>
            </div>

            {activeTodo.is_closed ? (
                <div className="text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                        This Todo is completed.
                        {activeTodo.closing_remark ? ` Remark: "${activeTodo.closing_remark}"` : ''}
                    </span>
                </div>
            ) : pending ? (
                /* APPROVER MODE */
                <div className="space-y-3">
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-sm">
                        <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                            <ShieldCheck className="w-4 h-4" />
                            Pending Close Approval from {pending.requested_by?.name || 'Resolver'}
                        </div>
                        {pending.comment && (
                            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                                Remark: &ldquo;{pending.comment}&rdquo;
                            </p>
                        )}
                        {pending.proposed_changes &&
                            (Object.keys(pending.proposed_changes.lines || {}).length > 0 ||
                                Object.keys(pending.proposed_changes.header || {}).length > 0) && (
                                <div className="mt-2 bg-white/80 dark:bg-slate-900/70 rounded-lg p-2.5 text-xs">
                                    <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                                        Proposed Edits (will apply upon approval):
                                    </div>
                                    <pre className="whitespace-pre-wrap text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                                        {JSON.stringify(pending.proposed_changes, null, 2)}
                                    </pre>
                                </div>
                            )}
                        {hasQtyDiffs && (
                            <div className="mt-2 flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                                <AlertCircle className="w-4 h-4" />
                                Quantity Reduction Detected — Diff Qty: {totalDiffQty} unit(s)
                            </div>
                        )}
                    </div>

                    {activeTodo.can_approve ? (
                        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
                            <input
                                type="text"
                                value={remark}
                                onChange={(e) => setRemark(e.target.value)}
                                placeholder="Approver / Validator remark..."
                                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                            />
                            {hasQtyDiffs && (
                                <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                                    <CalendarClock className="w-4 h-4 text-indigo-500" />
                                    <span>Reorder in</span>
                                    <input
                                        type="number"
                                        min={1}
                                        max={90}
                                        value={scheduleDays}
                                        onChange={(e) => setScheduleDays(e.target.value)}
                                        className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs text-center"
                                    />
                                    <span>days</span>
                                </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleApproveRespond('accept', false)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    Approve Only
                                </button>
                                {hasQtyDiffs && (
                                    <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => handleApproveRespond('accept', true)}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
                                    >
                                        <CalendarClock className="w-4 h-4" />
                                        Approve &amp; Schedule Diff ({totalDiffQty})
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleApproveRespond('reject', false)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                                >
                                    <XCircle className="w-4 h-4" />
                                    Reject
                                </button>
                            </div>
                        </div>
                    ) : (
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                            Waiting for designated Rule Approver to review this closure request.
                        </p>
                    )}
                </div>
            ) : (
                /* RESOLVER MODE */
                <div className="space-y-3">
                    <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
                        <input
                            type="text"
                            value={remark}
                            onChange={(e) => setRemark(e.target.value)}
                            placeholder="Closing / Validator remark..."
                            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />

                        {allowSkip && (
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none px-2">
                                <input
                                    type="checkbox"
                                    checked={skipApproval}
                                    onChange={(e) => setSkipApproval(e.target.checked)}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span>Skip Approval (uncheck to inform &amp; request approver)</span>
                            </label>
                        )}

                        <button
                            type="button"
                            disabled={submitting || !activeTodo.is_resolver}
                            onClick={handleCloseSubmit}
                            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white transition disabled:opacity-50 ${
                                isDirectClose
                                    ? 'bg-emerald-600 hover:bg-emerald-700'
                                    : 'bg-indigo-600 hover:bg-indigo-700'
                            }`}
                        >
                            {isDirectClose ? (
                                <>
                                    <CheckCircle2 className="w-4 h-4" />
                                    Close &amp; Apply
                                </>
                            ) : (
                                <>
                                    <Send className="w-4 h-4" />
                                    Send for Approval
                                </>
                            )}
                        </button>
                    </div>

                    {hasArrivalShortfall && isDirectClose && (
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={generateShortfallOrder}
                                onChange={(e) => setGenerateShortfallOrder(e.target.checked)}
                                className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                            />
                            <span>
                                Arrival shortfall detected ({shortfallTotal} unit(s) remaining) — Auto-generate a new
                                Draft Order for diff qty on close
                            </span>
                        </label>
                    )}
                </div>
            )}
        </div>
    );
}
