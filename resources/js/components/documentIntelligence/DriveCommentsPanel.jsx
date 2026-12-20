import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { CheckCircle2, Loader2, Lock, MessageSquare, RotateCcw, Send, Trash2 } from 'lucide-react';

function formatDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function DriveCommentsPanel({ itemType, itemIdentifier }) {
    const [comments, setComments] = useState([]);
    const [canComment, setCanComment] = useState(false);
    const [loading, setLoading] = useState(true);
    const [body, setBody] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const fetchComments = useCallback(async () => {
        if (!itemType || !itemIdentifier) return;
        setLoading(true);
        try {
            const res = await axios.get(`/api/v1/di/comments/${itemType}/${itemIdentifier}`);
            setComments(res.data?.data ?? []);
            setCanComment(Boolean(res.data?.can_comment));
        } catch {
            toast.error('Failed to load comments.');
        } finally {
            setLoading(false);
        }
    }, [itemType, itemIdentifier]);

    useEffect(() => {
        fetchComments();
    }, [fetchComments]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmed = body.trim();
        if (!trimmed || !canComment) return;
        setSubmitting(true);
        try {
            const res = await axios.post(`/api/v1/di/comments/${itemType}/${itemIdentifier}`, { body: trimmed });
            if (res.data?.data) {
                setComments((prev) => [...prev, res.data.data]);
            }
            setBody('');
            toast.success('Comment posted.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to post comment.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleToggleResolve = async (comment) => {
        try {
            const res = await axios.patch(`/api/v1/di/comments/${comment.id}/resolve`);
            const updated = res.data?.data;
            if (updated) {
                setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to update comment.');
        }
    };

    const handleDelete = async (comment) => {
        try {
            await axios.delete(`/api/v1/di/comments/${comment.id}`);
            setComments((prev) => prev.filter((c) => c.id !== comment.id));
            toast.success('Comment deleted.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to delete comment.');
        }
    };

    return (
        <div className="space-y-3 text-xs">
            {!loading && !canComment && (
                <div className="flex items-start gap-2 rounded-lg border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-950/50 p-2.5 text-[11px] text-slate-500">
                    <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>Viewer (read-only) — you don&apos;t have permission to add comments.</span>
                </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center py-8 text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading comments...
                </div>
            ) : comments.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center text-slate-400">
                    <MessageSquare className="h-7 w-7 mb-1.5 opacity-40" />
                    <p>No comments yet.</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {comments.map((c) => (
                        <div
                            key={c.id}
                            className={`rounded-xl border p-2.5 space-y-1.5 ${
                                c.resolved_at
                                    ? 'border-emerald-200/70 bg-emerald-50/40 dark:border-emerald-800/40 dark:bg-emerald-950/20 opacity-80'
                                    : 'border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                        {c.user?.name || 'User'}
                                    </div>
                                    <div className="text-[10px] text-slate-400">{formatDateTime(c.created_at)}</div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    {canComment && (
                                        <button
                                            type="button"
                                            onClick={() => handleToggleResolve(c)}
                                            title={c.resolved_at ? 'Reopen comment' : 'Resolve comment'}
                                            className="rounded p-1 text-slate-400 hover:bg-stone-100 hover:text-emerald-600 dark:hover:bg-slate-800"
                                        >
                                            {c.resolved_at ? <RotateCcw className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                        </button>
                                    )}
                                    {c.can_delete && (
                                        <button
                                            type="button"
                                            onClick={() => handleDelete(c)}
                                            title="Delete comment"
                                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>
                            <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">{c.body}</p>
                            {c.resolved_at && (
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                                    Resolved by {c.resolver?.name || 'Team'}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {canComment && (
                <form onSubmit={handleSubmit} className="space-y-2 pt-2 border-t border-stone-100 dark:border-slate-800">
                    <textarea
                        rows={2}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="Write a comment..."
                        maxLength={4000}
                        className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs focus:border-blue-500 focus:ring-0"
                    />
                    <button
                        type="submit"
                        disabled={submitting || !body.trim()}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                        {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        <span>Post comment</span>
                    </button>
                </form>
            )}
        </div>
    );
}
