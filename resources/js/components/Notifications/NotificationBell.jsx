import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, usePage } from '@inertiajs/react';
import axios from 'axios';
import {
    Bell,
    ArrowUpRight,
    Clock,
    AlertTriangle,
    RefreshCw,
    CheckCircle2,
    ChevronRight,
} from 'lucide-react';

const PRIORITY_DOT = {
    urgent: 'bg-rose-500',
    high: 'bg-amber-500',
    medium: 'bg-sky-500',
    normal: 'bg-slate-400',
};

const PRIORITY_PILL = {
    urgent: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    high: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    medium: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
    normal: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

export default function NotificationBell({ variant = 'rail', onNavigate }) {
    const { props } = usePage();
    const sharedCount = Number(props?.notifications?.actionable_count ?? 0);

    const [open, setOpen] = useState(false);
    const [count, setCount] = useState(sharedCount);
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const containerRef = useRef(null);

    useEffect(() => {
        setCount(sharedCount);
    }, [sharedCount]);

    const fetchSummary = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await axios.get('/notifications/summary');
            setSummary(res.data);
            if (typeof res.data?.total_actionable === 'number') {
                setCount(res.data.total_actionable);
            }
        } catch {
            setError('Failed to load notification summary.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!open) return;
        fetchSummary();
    }, [open, fetchSummary]);

    useEffect(() => {
        if (!open) return undefined;
        const handleClickOutside = (event) => {
            if (containerRef.current && !containerRef.current.contains(event.target)) {
                setOpen(false);
            }
        };
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [open]);

    const badgeText = count > 99 ? '99+' : String(count);

    if (variant === 'drawer') {
        return (
            <Link
                href="/notifications"
                onClick={onNavigate}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50/60 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-100"
            >
                <span className="flex items-center gap-2.5">
                    <Bell className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>Notifications</span>
                </span>
                {count > 0 ? (
                    <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                        {badgeText}
                    </span>
                ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
            </Link>
        );
    }

    const orderSummary = summary?.modules?.order;
    const activeStatuses = (orderSummary?.statuses || []).filter((s) => s.count > 0);
    const urgentCount = Number(summary?.by_priority?.urgent ?? 0);

    return (
        <div ref={containerRef} className="relative shrink-0">
            <button
                type="button"
                aria-label={`Notifications (${count} actionable)`}
                aria-expanded={open}
                aria-haspopup="dialog"
                title={count > 0 ? `Notifications (${count} actionable)` : 'Notifications'}
                onClick={() => setOpen((prev) => !prev)}
                className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                    open
                        ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
            >
                <Bell className="h-5 w-5" />
                {count > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-[#FAF8F5] dark:ring-slate-900">
                        {badgeText}
                    </span>
                )}
            </button>

            {open && (
                <div
                    role="dialog"
                    aria-label="Actionable notifications summary"
                    className="absolute bottom-0 left-full z-[1270] ml-2.5 w-80 sm:w-96 overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-2xl shadow-slate-900/15 dark:border-slate-800 dark:bg-slate-900"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                        <div>
                            <div className="flex items-center gap-2">
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Actionable Alerts
                                </h3>
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                    {count}
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Orders grouped by status & delay time
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={fetchSummary}
                            disabled={loading}
                            title="Refresh"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </div>

                    {/* Urgent banner */}
                    {urgentCount > 0 && (
                        <div className="flex items-center gap-2 border-b border-rose-100 bg-rose-50/80 px-4 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                {urgentCount} {urgentCount === 1 ? 'order' : 'orders'} delayed over 7 days
                            </span>
                        </div>
                    )}

                    {/* Body */}
                    <div className="max-h-80 overflow-y-auto p-3">
                        {loading && !summary ? (
                            <div className="space-y-2 py-4">
                                {[1, 2, 3].map((i) => (
                                    <div
                                        key={i}
                                        className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"
                                    />
                                ))}
                            </div>
                        ) : error ? (
                            <p className="py-6 text-center text-xs text-rose-600 dark:text-rose-400">
                                {error}
                            </p>
                        ) : activeStatuses.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-8 text-center">
                                <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500" />
                                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                                    All caught up
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                    No pending orders require your action right now.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {activeStatuses.map((status) => (
                                    <div
                                        key={status.status_id}
                                        className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <Link
                                                href={status.workflow_url}
                                                onClick={() => setOpen(false)}
                                                className="group flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-800 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                                            >
                                                <span className="truncate">{status.label}</span>
                                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
                                            </Link>
                                            <span className="shrink-0 rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white dark:bg-slate-100 dark:text-slate-900">
                                                {status.count}
                                            </span>
                                        </div>

                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                            {status.delay_groups
                                                .filter((g) => g.count > 0)
                                                .map((group) => (
                                                    <Link
                                                        key={group.key}
                                                        href={group.action_url}
                                                        onClick={() => setOpen(false)}
                                                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-80 ${
                                                            PRIORITY_PILL[group.priority] || PRIORITY_PILL.normal
                                                        }`}
                                                    >
                                                        <span
                                                            className={`h-1.5 w-1.5 rounded-full ${
                                                                PRIORITY_DOT[group.priority] || PRIORITY_DOT.normal
                                                            }`}
                                                        />
                                                        <span>{group.short_label}:</span>
                                                        <span className="font-bold">{group.count}</span>
                                                    </Link>
                                                ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/80">
                        <Link
                            href="/notifications"
                            onClick={() => setOpen(false)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                        >
                            <Clock className="h-3.5 w-3.5" />
                            <span>Open Notification Center</span>
                        </Link>
                    </div>
                </div>
            )}
        </div>
    );
}
