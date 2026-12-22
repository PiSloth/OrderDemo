import React, { useState } from 'react';
import axios from 'axios';
import {
    Check,
    Copy,
    Loader2,
    MessageSquarePlus,
    Send,
    ThumbsDown,
    ThumbsUp,
    X,
} from 'lucide-react';
import { cn } from '@/lib/cn';

const FEEDBACK_TYPES = [
    { id: 'polish', label: 'Polish Report' },
    { id: 'new_report', label: 'Request New Report' },
    { id: 'data_issue', label: 'Data Issue' },
    { id: 'helpful', label: 'Helpful' },
];

export default function ReportFeedbackWidget({
    reportKey,
    reportTitle,
    module = 'todo',
    filterContext = {},
}) {
    const [copiedId, setCopiedId] = useState(false);
    const [isOpen, setIsOpen] = useState(false);
    const [rating, setRating] = useState(null);
    const [feedbackType, setFeedbackType] = useState('polish');
    const [comment, setComment] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState(null);
    const [submittedMessage, setSubmittedMessage] = useState(null);

    const handleCopyId = async () => {
        try {
            await navigator.clipboard.writeText(reportKey);
            setCopiedId(true);
            setTimeout(() => setCopiedId(false), 1800);
        } catch (_) {
            // ignore clipboard failure
        }
    };

    const openWithRating = (nextRating) => {
        setRating(nextRating);
        setFeedbackType(nextRating === 1 ? 'helpful' : 'polish');
        setSubmittedMessage(null);
        setError(null);
        setIsOpen(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (rating === null && comment.trim() === '') {
            setError('Please select a rating or enter a comment.');
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            const { data } = await axios.post('/excellent/dashboard/feedback', {
                report_key: reportKey,
                report_title: reportTitle,
                module,
                page_path: window.location.pathname,
                feedback_type: feedbackType,
                rating,
                comment: comment.trim(),
                filter_context: filterContext,
            });
            setSubmittedMessage(data?.message || 'Feedback recorded!');
            setComment('');
            setRating(null);
            setIsOpen(false);
            setTimeout(() => setSubmittedMessage(null), 4000);
        } catch (err) {
            setError(err?.response?.data?.message || 'Failed to save feedback. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="border-t border-stone-100 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-900/60 px-5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                    type="button"
                    onClick={handleCopyId}
                    title="Click to copy unique report ID"
                    className="inline-flex items-center gap-1.5 rounded-md border border-stone-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300 transition"
                >
                    <span>ID: {reportKey}</span>
                    {copiedId ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                        <Copy className="h-3 w-3 opacity-60" />
                    )}
                </button>

                <div className="flex flex-wrap items-center gap-1.5">
                    {submittedMessage ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Check className="h-3 w-3" />
                            {submittedMessage}
                        </span>
                    ) : null}

                    <button
                        type="button"
                        onClick={() => openWithRating(1)}
                        title="Helpful"
                        aria-label={`Mark ${reportKey} helpful`}
                        className={cn(
                            'inline-flex items-center justify-center rounded-lg border p-1.5 transition',
                            rating === 1 && isOpen
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:border-emerald-400 hover:text-emerald-600'
                        )}
                    >
                        <ThumbsUp className="h-3.5 w-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={() => openWithRating(-1)}
                        title="Needs improvement"
                        aria-label={`Mark ${reportKey} needs improvement`}
                        className={cn(
                            'inline-flex items-center justify-center rounded-lg border p-1.5 transition',
                            rating === -1 && isOpen
                                ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:border-rose-400 hover:text-rose-600'
                        )}
                    >
                        <ThumbsDown className="h-3.5 w-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setSubmittedMessage(null);
                            setError(null);
                            setIsOpen((prev) => !prev);
                        }}
                        className={cn(
                            'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                            isOpen
                                ? 'border-teal-600 bg-teal-600 text-white'
                                : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300'
                        )}
                    >
                        {isOpen ? <X className="h-3 w-3" /> : <MessageSquarePlus className="h-3 w-3" />}
                        {isOpen ? 'Close' : 'Feedback'}
                    </button>
                </div>
            </div>

            {isOpen ? (
                <form
                    onSubmit={handleSubmit}
                    className="mt-3 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5"
                >
                    <div className="flex flex-wrap items-center gap-1.5">
                        {FEEDBACK_TYPES.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setFeedbackType(t.id)}
                                className={cn(
                                    'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition',
                                    feedbackType === t.id
                                        ? 'border-teal-600 bg-teal-50 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-500'
                                        : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-800'
                                )}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <textarea
                        rows={2}
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="Share how to polish this report or request a new report (Myanmar / English)..."
                        className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/60 dark:bg-slate-800 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:ring-teal-500"
                    />

                    {error ? (
                        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{error}</p>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            Stored in monthly JSONL · auto-expires after 30 days
                        </span>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 transition"
                        >
                            {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                            Submit Feedback
                        </button>
                    </div>
                </form>
            ) : null}
        </div>
    );
}
