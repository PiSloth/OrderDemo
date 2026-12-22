import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
    Clock,
    Inbox,
    Loader2,
    RefreshCw,
    ThumbsDown,
    ThumbsUp,
    X,
} from 'lucide-react';
import { cn } from '@/lib/cn';

const TYPE_META = {
    polish: { label: 'Polish Report', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/30' },
    new_report: { label: 'New Report', cls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/20 dark:text-violet-300 dark:border-violet-500/30' },
    data_issue: { label: 'Data Issue', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30' },
    helpful: { label: 'Helpful', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30' },
};

const STATUS_OPTIONS = [
    { id: 'open', label: 'Open' },
    { id: 'planned', label: 'Planned' },
    { id: 'done', label: 'Done' },
    { id: 'dismissed', label: 'Dismissed' },
];

export default function ReportFeedbackDrawer({ isOpen, onClose }) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [items, setItems] = useState([]);
    const [summaryByReport, setSummaryByReport] = useState([]);
    const [totalActive, setTotalActive] = useState(0);
    const [retentionDays, setRetentionDays] = useState(30);

    const [moduleFilter, setModuleFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [reportKeyFilter, setReportKeyFilter] = useState('');
    const [updatingId, setUpdatingId] = useState(null);

    const fetchFeedback = async () => {
        setLoading(true);
        setError(null);
        try {
            const { data } = await axios.get('/excellent/dashboard/feedback', {
                params: {
                    module: moduleFilter || undefined,
                    status: statusFilter || undefined,
                    report_key: reportKeyFilter || undefined,
                },
            });
            setItems(data?.items || []);
            setSummaryByReport(data?.summary_by_report || []);
            setTotalActive(data?.total_active ?? 0);
            setRetentionDays(data?.retention_days ?? 30);
        } catch (err) {
            setError(err?.response?.data?.message || 'Unable to load feedback inbox.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen) {
            fetchFeedback();
        }
    }, [isOpen, moduleFilter, statusFilter, reportKeyFilter]);

    const handleStatusChange = async (id, nextStatus) => {
        setUpdatingId(id);
        try {
            const { data } = await axios.patch(`/excellent/dashboard/feedback/${id}/status`, {
                status: nextStatus,
            });
            const updated = data?.feedback;
            if (updated) {
                setItems((prev) => prev.map((item) => (item.id === id ? updated : item)));
                fetchFeedback();
            }
        } catch (err) {
            setError(err?.response?.data?.message || 'Failed to update status.');
        } finally {
            setUpdatingId(null);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[260] flex justify-end">
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]" onClick={onClose} />

            <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white dark:bg-slate-900 shadow-2xl border-l border-stone-200 dark:border-slate-800">
                {/* Drawer Header */}
                <div className="flex items-start justify-between gap-3 border-b border-stone-200 dark:border-slate-800 px-5 py-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <Inbox className="h-5 w-5 text-teal-600" />
                            <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                Report Feedback Inbox
                            </h2>
                            <span className="rounded-full bg-teal-50 dark:bg-teal-500/20 px-2 py-0.5 text-[11px] font-bold text-teal-700 dark:text-teal-300">
                                {totalActive} active
                            </span>
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <Clock className="h-3 w-3" />
                            Monthly JSONL storage · Auto-expires after {retentionDays} days · Visible to super_admin &amp; technician
                        </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={fetchFeedback}
                            disabled={loading}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                            title="Refresh"
                        >
                            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                            aria-label="Close Feedback Inbox"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                {/* Filters */}
                <div className="border-b border-stone-100 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/40 px-5 py-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={moduleFilter}
                            onChange={(e) => {
                                setModuleFilter(e.target.value);
                                setReportKeyFilter('');
                            }}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                        >
                            <option value="">All Modules</option>
                            <option value="todo">Todo Report</option>
                            <option value="erp_issues">ERP Issues</option>
                        </select>

                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                        >
                            <option value="">All Statuses</option>
                            {STATUS_OPTIONS.map((s) => (
                                <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                        </select>

                        {reportKeyFilter ? (
                            <button
                                type="button"
                                onClick={() => setReportKeyFilter('')}
                                className="inline-flex items-center gap-1 rounded-full bg-slate-900 dark:bg-teal-600 px-2.5 py-1 font-mono text-[10px] font-semibold text-white"
                            >
                                {reportKeyFilter}
                                <X className="h-3 w-3" />
                            </button>
                        ) : null}
                    </div>

                    {/* Per-Report Summary Pills */}
                    {summaryByReport.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                            {summaryByReport.map((s) => (
                                <button
                                    key={s.report_key}
                                    type="button"
                                    onClick={() => setReportKeyFilter((prev) => (prev === s.report_key ? '' : s.report_key))}
                                    className={cn(
                                        'inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] transition',
                                        reportKeyFilter === s.report_key
                                            ? 'border-teal-600 bg-teal-600 text-white'
                                            : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-teal-400'
                                    )}
                                >
                                    <span className="font-mono font-semibold">{s.report_key}</span>
                                    <span className="rounded bg-black/10 dark:bg-white/10 px-1 py-0.5 font-bold">
                                        {s.open_count}/{s.total}
                                    </span>
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>

                {/* Items List */}
                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                    {error ? (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-200">
                            {error}
                        </div>
                    ) : null}

                    {loading && items.length === 0 ? (
                        <div className="flex items-center justify-center py-12 text-xs text-slate-500">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin text-teal-600" />
                            Loading feedback...
                        </div>
                    ) : null}

                    {!loading && items.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                            No active feedback entries match this filter.
                        </div>
                    ) : null}

                    {items.map((item) => {
                        const typeInfo = TYPE_META[item.feedback_type] || { label: item.feedback_type, cls: 'bg-stone-100 text-slate-700 border-stone-200' };
                        return (
                            <div
                                key={item.id}
                                className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800/40 p-4 space-y-2.5 shadow-sm"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="rounded bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                                            {item.report_key}
                                        </span>
                                        <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', typeInfo.cls)}>
                                            {typeInfo.label}
                                        </span>
                                        {item.rating === 1 ? (
                                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-600">
                                                <ThumbsUp className="h-3 w-3" />
                                            </span>
                                        ) : item.rating === -1 ? (
                                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-rose-600">
                                                <ThumbsDown className="h-3 w-3" />
                                            </span>
                                        ) : null}
                                    </div>
                                    <span className="text-[10px] text-slate-400">
                                        {item.created_at ? item.created_at.slice(0, 16).replace('T', ' ') : ''}
                                    </span>
                                </div>

                                {item.comment ? (
                                    <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                                        {item.comment}
                                    </p>
                                ) : (
                                    <p className="text-[11px] italic text-slate-400">No written comment (rating only).</p>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 dark:border-slate-700/70 pt-2">
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                        <strong className="text-slate-700 dark:text-slate-200">{item.user_name}</strong>
                                        {item.user_department ? ` · ${item.user_department}` : ''}
                                        {item.expires_at ? ` · Exp: ${item.expires_at.slice(0, 10)}` : ''}
                                    </div>

                                    <div className="inline-flex rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 p-0.5">
                                        {STATUS_OPTIONS.map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                disabled={updatingId === item.id}
                                                onClick={() => handleStatusChange(item.id, opt.id)}
                                                className={cn(
                                                    'rounded-md px-2 py-0.5 text-[10px] font-bold transition',
                                                    (item.status || 'open') === opt.id
                                                        ? opt.id === 'done'
                                                            ? 'bg-emerald-600 text-white'
                                                            : opt.id === 'planned'
                                                                ? 'bg-blue-600 text-white'
                                                                : opt.id === 'dismissed'
                                                                    ? 'bg-stone-500 text-white'
                                                                    : 'bg-slate-800 text-white dark:bg-teal-600'
                                                        : 'text-slate-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800'
                                                )}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </aside>
        </div>
    );
}
