import React, { useState, useMemo, useEffect } from 'react';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertCircle,
    CalendarClock,
    CheckCircle2,
    GitBranch,
    Lock,
    Send,
    ShieldCheck,
    XCircle,
} from 'lucide-react';
import { UserSelect } from '../UI/UserSelect';

/**
 * Global reusable Rule-Driven Todo Close & Approval panel.
 * Can be mounted inside GlobalTodoModal / TaskDetailModal for any module (Order, Repair, Inventory, etc.).
 */
export function TodoRuleClosePanel({
    activeTodo,
    users = [],
    currentUserId = null,
    proposedChanges = {},
    remarkChangePrefix = '',
    stagedChangesSummary = null,
    extraCloseContent = null,
    getExtraClosePayload = null,
    validateBeforeClose = null,
    onCompleted = null,
}) {
    const allowSkipTodo = Boolean(activeTodo?.rule?.allow_skip_approval);
    const [skipApproval, setSkipApproval] = useState(
        activeTodo?.skip_approval !== undefined && activeTodo?.skip_approval !== null
            ? Boolean(activeTodo.skip_approval)
            : allowSkipTodo
    );
    const [remark, setRemark] = useState('');
    const [scheduleDays, setScheduleDays] = useState(14);
    const [submitting, setSubmitting] = useState(false);

    const approverOptions = useMemo(
        () => users.filter((u) => String(u.id) !== String(currentUserId)),
        [users, currentUserId]
    );

    const eligibleDefaultApprovers = useMemo(
        () => (activeTodo?.default_approvers || []).filter((u) => String(u.id) !== String(currentUserId)),
        [activeTodo?.default_approvers, currentUserId]
    );

    const [approverUserId, setApproverUserId] = useState(
        () => eligibleDefaultApprovers[0]?.id ?? ''
    );

    useEffect(() => {
        setApproverUserId(eligibleDefaultApprovers[0]?.id ?? '');
    }, [activeTodo?.id, eligibleDefaultApprovers]);

    useEffect(() => {
        setSkipApproval(
            activeTodo?.skip_approval !== undefined && activeTodo?.skip_approval !== null
                ? Boolean(activeTodo.skip_approval)
                : Boolean(activeTodo?.rule?.allow_skip_approval)
        );
    }, [activeTodo?.id, activeTodo?.skip_approval, activeTodo?.rule?.allow_skip_approval]);

    if (!activeTodo || activeTodo.is_closed) return null;

    const pendingApproval = activeTodo.pending_approval || null;
    const qtyDiffs = pendingApproval?.qty_diffs || {};
    const hasQtyDiffs = Object.keys(qtyDiffs).length > 0;
    const totalDiffQty = Object.values(qtyDiffs).reduce((sum, v) => sum + Number(v || 0), 0);
    const isDirectClose = allowSkipTodo && skipApproval;

    const handleCloseSubmit = async () => {
        if (!remark.trim()) {
            toast.error('Closing / Validator remark is required.');
            return;
        }
        if (!isDirectClose && approverOptions.length > 0 && !approverUserId) {
            toast.error('Please select an approver before sending for approval.');
            return;
        }
        if (!isDirectClose && approverUserId && String(approverUserId) === String(currentUserId)) {
            toast.error('You cannot select yourself as the approver.');
            return;
        }
        if (validateBeforeClose && !validateBeforeClose({ isDirectClose })) {
            return;
        }

        setSubmitting(true);
        try {
            const combinedRemark = remarkChangePrefix
                ? `${remarkChangePrefix} ${remark.trim()}`
                : remark.trim();

            const extraPayload = getExtraClosePayload ? getExtraClosePayload({ isDirectClose }) : {};
            const payload = {
                remark: combinedRemark,
                skip_approval: allowSkipTodo ? skipApproval : false,
                proposed_changes: proposedChanges,
                ...extraPayload,
            };

            if (!isDirectClose && approverUserId) {
                payload.approver_user_id = approverUserId;
            }

            const res = await axios.patch(`/todo/tasks/${activeTodo.id}/close`, payload);
            toast.success(res.data?.message || 'Task updated.');
            setRemark('');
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
            setSubmitting(false);
        }
    };

    const handleApproveRespond = async (action, recreateDiff = false) => {
        const commentId = pendingApproval?.comment_id;
        if (!commentId) return;
        setSubmitting(true);
        try {
            const res = await axios.post(`/todo/task-comments/${commentId}/respond`, {
                action,
                reason: remark,
                recreate_diff_after_weeks: recreateDiff,
                schedule_days: Number(scheduleDays) || 14,
            });
            toast.success(res.data?.message || 'Response recorded.');
            setRemark('');
            if (onCompleted) {
                onCompleted(res.data);
            } else {
                router.reload();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to respond to approval request.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="rounded-2xl border border-indigo-200/90 dark:border-indigo-800/80 bg-[#FAF8F5] dark:bg-slate-900/90 p-4 sm:p-5 space-y-4 shadow-sm">
            {/* Rule Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                        {pendingApproval ? 'Rule Approval Action' : 'Close & Transition Action'}
                    </span>
                </div>
                {activeTodo.rule && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200">
                        <GitBranch className="w-3 h-3" />
                        {activeTodo.batch?.closed ?? 0}/{activeTodo.batch?.total ?? 1} Done ·{' '}
                        {(activeTodo.rule.completion_logic || 'and').toUpperCase()}
                        {activeTodo.rule.target_status_name ? ` → ${activeTodo.rule.target_status_name}` : ''}
                    </span>
                )}
            </div>

            {pendingApproval ? (
                /* APPROVER MODE */
                <div className="space-y-4">
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 space-y-2 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                            <ShieldCheck className="w-4 h-4 shrink-0" />
                            Pending Approval from {pendingApproval.requested_by?.name || 'Resolver'}
                        </div>
                        {pendingApproval.comment && (
                            <p className="text-amber-800 dark:text-amber-300 italic">
                                &ldquo;{pendingApproval.comment}&rdquo;
                            </p>
                        )}
                        {pendingApproval.proposed_changes &&
                            (Object.keys(pendingApproval.proposed_changes.lines || {}).length > 0 ||
                                Object.keys(pendingApproval.proposed_changes.header || {}).length > 0) && (
                                <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg p-2.5 border border-amber-200/60 dark:border-amber-800/60">
                                    <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                                        Proposed Edits (apply on approval)
                                    </div>
                                    <pre className="whitespace-pre-wrap text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                                        {JSON.stringify(pendingApproval.proposed_changes, null, 2)}
                                    </pre>
                                </div>
                            )}
                        {hasQtyDiffs && (
                            <div className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300 pt-1">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                Quantity Reduction Detected — Diff Qty: {totalDiffQty} unit(s)
                            </div>
                        )}
                    </div>

                    {activeTodo.can_approve ? (
                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                    Approver / Validator Remark
                                </label>
                                <textarea
                                    rows={2}
                                    value={remark}
                                    onChange={(e) => setRemark(e.target.value)}
                                    placeholder="Add approval or rejection remark..."
                                    className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                />
                            </div>

                            {hasQtyDiffs && (
                                <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 p-3 flex items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200 font-medium">
                                        <CalendarClock className="w-4 h-4 text-indigo-600 shrink-0" />
                                        <span>Schedule diff reorder in</span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="number"
                                            min={1}
                                            max={90}
                                            value={scheduleDays}
                                            onChange={(e) => setScheduleDays(e.target.value)}
                                            className="w-16 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs text-center font-semibold"
                                        />
                                        <span className="text-slate-600 dark:text-slate-300">days</span>
                                    </div>
                                </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleApproveRespond('accept', false)}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 transition"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    Approve Only
                                </button>
                                {hasQtyDiffs && (
                                    <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => handleApproveRespond('accept', true)}
                                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition"
                                    >
                                        <CalendarClock className="w-4 h-4" />
                                        Approve &amp; Schedule ({totalDiffQty})
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleApproveRespond('reject', false)}
                                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 transition"
                                >
                                    <XCircle className="w-4 h-4" />
                                    Reject
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white/70 dark:bg-slate-800/50 p-3 text-xs text-slate-600 dark:text-slate-300">
                            Waiting for designated approver to review and respond to this request.
                        </div>
                    )}
                </div>
            ) : activeTodo.is_resolver ? (
                /* RESOLVER MODE */
                <div className="space-y-3.5">
                    {stagedChangesSummary}

                    <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                            Closing / Validator Remark <span className="text-rose-500">*</span>
                        </label>
                        <div className="rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-400 transition">
                            {remarkChangePrefix && (
                                <div
                                    aria-readonly="true"
                                    className="px-3 py-2 bg-stone-100/90 dark:bg-slate-900/80 border-b border-stone-200 dark:border-slate-700 select-none"
                                >
                                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                                        <Lock className="w-3 h-3 text-indigo-500 shrink-0" />
                                        Auto Prefix (Original → Updated · Non-editable)
                                    </div>
                                    <div className="text-xs font-mono font-medium text-indigo-800 dark:text-indigo-200 break-words">
                                        {remarkChangePrefix}
                                    </div>
                                </div>
                            )}
                            <textarea
                                rows={3}
                                required
                                value={remark}
                                onChange={(e) => setRemark(e.target.value)}
                                placeholder="Enter remark (required — saved as Validator Remark on final transition)..."
                                className="block w-full border-0 bg-transparent p-3 text-sm text-slate-900 dark:text-white focus:border-0 focus:ring-0 focus:outline-none resize-y"
                            />
                        </div>
                    </div>

                    {allowSkipTodo && (
                        <label className="flex items-start gap-2.5 rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800/60 p-3 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={skipApproval}
                                onChange={(e) => setSkipApproval(e.target.checked)}
                                className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                <strong className="block text-slate-900 dark:text-white">
                                    Skip approval &amp; close directly
                                </strong>
                                Uncheck to select an approver and send for approval.
                            </span>
                        </label>
                    )}

                    {!isDirectClose && (
                        <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/25 p-3">
                            <UserSelect
                                label="Select Approver"
                                users={approverOptions}
                                value={approverUserId}
                                onChange={setApproverUserId}
                                defaultUserIds={eligibleDefaultApprovers.map((u) => u.id)}
                                placeholder="Choose approver..."
                                helperText={
                                    eligibleDefaultApprovers.length > 0
                                        ? `Default from rule: ${eligibleDefaultApprovers
                                              .map((u) => u.name)
                                              .join(', ')}`
                                        : 'Choose another user to approve (you cannot approve your own request).'
                                }
                            />
                        </div>
                    )}

                    {typeof extraCloseContent === 'function'
                        ? extraCloseContent({ isDirectClose })
                        : extraCloseContent}

                    <div className="flex justify-end pt-1">
                        <button
                            type="button"
                            disabled={submitting || !remark.trim()}
                            onClick={handleCloseSubmit}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
                        >
                            {isDirectClose ? (
                                <CheckCircle2 className="w-4 h-4" />
                            ) : (
                                <Send className="w-4 h-4" />
                            )}
                            {submitting
                                ? 'Submitting...'
                                : isDirectClose
                                  ? activeTodo.rule?.target_status_name
                                      ? `Confirm → ${activeTodo.rule.target_status_name}`
                                      : 'Close & Apply'
                                  : 'Send for Approval'}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="text-xs text-slate-600 dark:text-slate-400">
                    Assigned to <strong>{activeTodo.assigned_user?.name || 'Assignee'}</strong>.
                </div>
            )}
        </div>
    );
}

export default TodoRuleClosePanel;
