import React, { useState } from 'react';
import axios from 'axios';
import { Check, Loader2, ThumbsDown, ThumbsUp, X } from 'lucide-react';

const FEEDBACK_REASONS = [
    { value: 'wrong_document', label: 'Wrong document retrieved' },
    { value: 'incorrect_answer', label: 'Answer is incorrect' },
    { value: 'missing_information', label: 'Information is missing' },
    { value: 'burmese_language', label: 'Burmese language problem' },
    { value: 'unsupported_by_source', label: 'Answer is not supported by source' },
    { value: 'other', label: 'Other' },
];

export default function RagFeedbackBar({ diagnosticId, messageId = null, initialRating = null, compact = false }) {
    const [rating, setRating] = useState(initialRating);
    const [showForm, setShowForm] = useState(false);
    const [reason, setReason] = useState('wrong_document');
    const [comment, setComment] = useState('');
    const [correctionText, setCorrectionText] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(Boolean(initialRating));
    const [errorMsg, setErrorMsg] = useState('');

    if (!diagnosticId) {
        return null;
    }

    const submitFeedback = async (nextRating, extra = {}) => {
        setSubmitting(true);
        setErrorMsg('');
        try {
            await axios.post('/api/v1/di/rag/feedback', {
                diagnostic_id: diagnosticId,
                message_id: messageId || undefined,
                rating: nextRating,
                reason: extra.reason || undefined,
                comment: extra.comment?.trim() || undefined,
                correction_text: extra.correction_text?.trim() || undefined,
            });
            setRating(nextRating);
            setSubmitted(true);
            setShowForm(false);
        } catch (err) {
            setErrorMsg(err?.response?.data?.message || 'Could not save feedback.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className={compact ? 'mt-2' : 'mt-1.5'}>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                <span className="mr-0.5 text-[10px]">Helpful?</span>
                <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitFeedback('helpful')}
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition-colors ${
                        rating === 'helpful'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-transparent hover:bg-stone-200/60 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                    title="Helpful answer"
                >
                    <ThumbsUp className="h-3 w-3" />
                    <span>Yes</span>
                </button>
                <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                        setRating('not_helpful');
                        setShowForm(true);
                        setSubmitted(false);
                        setErrorMsg('');
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition-colors ${
                        rating === 'not_helpful'
                            ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'border-transparent hover:bg-stone-200/60 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                    title="Report an issue with this answer"
                >
                    <ThumbsDown className="h-3 w-3" />
                    <span>No</span>
                </button>

                {submitted && !showForm && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3 w-3" />
                        Saved for review
                    </span>
                )}
            </div>

            {showForm && (
                <div className="mt-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/90 dark:bg-slate-900/90 p-3 text-xs space-y-2.5 max-w-md">
                    <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                            What went wrong? (Sent to admin review)
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowForm(false)}
                            className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    </div>

                    <select
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                    >
                        {FEEDBACK_REASONS.map((r) => (
                            <option key={r.value} value={r.value}>
                                {r.label}
                            </option>
                        ))}
                    </select>

                    <input
                        type="text"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="Optional note (e.g., which document or page should match)"
                        maxLength={500}
                        className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                    />

                    <textarea
                        value={correctionText}
                        onChange={(e) => setCorrectionText(e.target.value)}
                        placeholder="Optional expected answer note (for reviewer reference only)"
                        rows={2}
                        maxLength={1000}
                        className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                    />

                    {errorMsg && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">{errorMsg}</div>
                    )}

                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setShowForm(false)}
                            className="rounded-lg px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                                submitFeedback('not_helpful', {
                                    reason,
                                    comment,
                                    correction_text: correctionText,
                                })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60"
                        >
                            {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
                            Submit feedback
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
