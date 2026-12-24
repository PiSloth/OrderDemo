import React, { useState } from 'react';
import { Link } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import {
    AlertTriangle,
    ArrowLeft,
    BookOpenCheck,
    CheckCircle2,
    Download,
    FlaskConical,
    Loader2,
    MessageSquareWarning,
    RefreshCw,
    ShieldCheck,
    Sparkles,
    X,
    XCircle,
} from 'lucide-react';
import AppLayout from '../../Layouts/AppLayout';

export default function LearningCenter({
    summary: initialSummary,
    initialFeedback = [],
    initialExamples = [],
    learningConfig = {},
}) {
    const [summary, setSummary] = useState(initialSummary || { kpis: {}, knowledge_gaps: [] });
    const [feedbackList, setFeedbackList] = useState(initialFeedback);
    const [examples, setExamples] = useState(initialExamples);
    const [activeTab, setActiveTab] = useState('review');
    const [inspecting, setInspecting] = useState(null);
    const [inspectData, setInspectData] = useState(null);
    const [loadingInspect, setLoadingInspect] = useState(false);

    const [expectedAction, setExpectedAction] = useState('answer');
    const [selectedRevisionId, setSelectedRevisionId] = useState(null);
    const [selectedChunkIds, setSelectedChunkIds] = useState([]);
    const [reviewNotes, setReviewNotes] = useState('');
    const [publishNow, setPublishNow] = useState(false);
    const [saving, setSaving] = useState(false);

    const [evalReport, setEvalReport] = useState(null);
    const [runningEval, setRunningEval] = useState(false);

    const kpis = summary?.kpis || {};
    const knowledgeGaps = summary?.knowledge_gaps || [];

    const refreshAll = async () => {
        try {
            const [sumRes, fbRes, exRes] = await Promise.all([
                axios.get('/api/v1/ai/admin/learning/summary'),
                axios.get('/api/v1/ai/admin/learning/feedback'),
                axios.get('/api/v1/ai/admin/learning/examples'),
            ]);
            if (sumRes.data?.data) setSummary(sumRes.data.data);
            if (fbRes.data?.data?.data) setFeedbackList(fbRes.data.data.data);
            if (exRes.data?.data) setExamples(exRes.data.data);
        } catch {
            toast.error('Failed to refresh Learning Center data.');
        }
    };

    const openInspect = async (fb) => {
        setInspecting(fb);
        setLoadingInspect(true);
        setSelectedChunkIds([]);
        setSelectedRevisionId(null);
        setReviewNotes('');
        setPublishNow(false);
        setExpectedAction(fb.reason === 'missing_information' ? 'abstain' : 'answer');
        try {
            const res = await axios.get(`/api/v1/ai/admin/learning/feedback/${fb.id}`);
            const data = res.data?.data;
            setInspectData(data);
            const firstDoc = data?.candidate_documents?.[0];
            if (firstDoc?.active_revision_id) {
                setSelectedRevisionId(firstDoc.active_revision_id);
            }
        } catch {
            toast.error('Could not load diagnostic details.');
            setInspecting(null);
        } finally {
            setLoadingInspect(false);
        }
    };

    const toggleChunk = (chunkId, revisionId) => {
        if (selectedRevisionId !== revisionId) {
            setSelectedRevisionId(revisionId);
            setSelectedChunkIds([chunkId]);
            return;
        }
        setSelectedChunkIds((prev) =>
            prev.includes(chunkId) ? prev.filter((id) => id !== chunkId) : [...prev, chunkId]
        );
    };

    const handleApprove = async () => {
        if (!inspecting) return;
        if (expectedAction === 'answer' && (!selectedRevisionId || selectedChunkIds.length === 0)) {
            toast.error('Select at least one verified chunk from a document revision.');
            return;
        }
        setSaving(true);
        try {
            await axios.post(`/api/v1/ai/admin/learning/feedback/${inspecting.id}/approve`, {
                expected_action: expectedAction,
                company_document_revision_id: expectedAction === 'answer' ? selectedRevisionId : undefined,
                relevant_chunk_ids: expectedAction === 'answer' ? selectedChunkIds : undefined,
                publish: publishNow,
                notes: reviewNotes || undefined,
            });
            toast.success('Feedback approved into revision-pinned learning example.');
            setInspecting(null);
            setInspectData(null);
            await refreshAll();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Approval failed.');
        } finally {
            setSaving(false);
        }
    };

    const handleReject = async () => {
        if (!inspecting) return;
        setSaving(true);
        try {
            await axios.post(`/api/v1/ai/admin/learning/feedback/${inspecting.id}/reject`, {
                notes: reviewNotes || undefined,
            });
            toast.success('Feedback rejected.');
            setInspecting(null);
            setInspectData(null);
            await refreshAll();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Rejection failed.');
        } finally {
            setSaving(false);
        }
    };

    const handleTogglePublish = async (ex) => {
        try {
            const url = `/api/v1/ai/admin/learning/examples/${ex.id}/${ex.is_published ? 'unpublish' : 'publish'}`;
            await axios.post(url);
            toast.success(ex.is_published ? 'Example unpublished.' : 'Example published.');
            await refreshAll();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Could not update publish state.');
        }
    };

    const handleRunEvaluation = async () => {
        setRunningEval(true);
        try {
            const res = await axios.post('/api/v1/ai/admin/learning/evaluate');
            setEvalReport(res.data?.data || null);
            toast.success('Evaluation completed.');
        } catch {
            toast.error('Evaluation failed.');
        } finally {
            setRunningEval(false);
        }
    };

    const handleExportDataset = async () => {
        try {
            const res = await axios.get('/api/v1/ai/admin/learning/export-dataset');
            const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `rag-learning-dataset-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            toast.error('Failed to export dataset.');
        }
    };

    return (
        <AppLayout
            title="AI Learning Center"
            subtitle={
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>Review employee feedback, verify revision-pinned evidence, and gate RAG updates.</span>
                    <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            learningConfig.retrieval_enabled
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-stone-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                    >
                        Retrieval integration: {learningConfig.retrieval_enabled ? 'ON' : 'OFF (review mode)'}
                    </span>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={refreshAll}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Refresh</span>
                    </button>
                    <Link
                        href="/ai/usage-dashboard"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>AI Dashboard</span>
                    </Link>
                </div>
            }
        >
            <Toaster position="top-right" />

            {/* KPI Summary */}
            <div className="mb-5 grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Feedback Received</span>
                        <MessageSquareWarning className="h-4 w-4 text-blue-500" />
                    </div>
                    <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{kpis.feedback_total ?? 0}</div>
                    <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                        {kpis.feedback_pending ?? 0} pending review
                    </div>
                </div>
                <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Approved Examples</span>
                        <BookOpenCheck className="h-4 w-4 text-emerald-500" />
                    </div>
                    <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{kpis.examples_approved ?? 0}</div>
                    <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        {kpis.examples_published ?? 0} published
                    </div>
                </div>
                <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Retrieval Issues</span>
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                    </div>
                    <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{kpis.retrieval_issues ?? 0}</div>
                    <div className="mt-1 text-[11px] text-slate-400">
                        {kpis.stale_examples ?? 0} stale examples
                    </div>
                </div>
                <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Knowledge Gaps</span>
                        <Sparkles className="h-4 w-4 text-indigo-500" />
                    </div>
                    <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{kpis.knowledge_gaps ?? 0}</div>
                    <div className="mt-1 text-[11px] text-slate-400">Missing doc signals</div>
                </div>
            </div>

            {/* Tabs + Controls */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 dark:border-slate-800 pb-3">
                <div className="flex gap-2">
                    {[
                        ['review', 'Review Queue'],
                        ['examples', 'Approved Examples'],
                        ['gaps', 'Knowledge Gaps'],
                    ].map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setActiveTab(id)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                                activeTab === id
                                    ? 'bg-blue-600 text-white'
                                    : 'border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={handleRunEvaluation}
                        disabled={runningEval}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-50"
                    >
                        {runningEval ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5 text-blue-500" />}
                        <span>Run Evaluation</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleExportDataset}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-50"
                    >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export JSON</span>
                    </button>
                </div>
            </div>

            {evalReport && (
                <div className="mb-4 rounded-xl border border-blue-200 dark:border-blue-800/50 bg-blue-50/70 dark:bg-blue-950/20 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                        <span className="font-semibold text-blue-900 dark:text-blue-200">
                            Evaluation Gate: {evalReport.passed_cases}/{evalReport.total_cases} passed
                        </span>
                        <span>Pass Rate: {(evalReport.pass_rate * 100).toFixed(1)}%</span>
                        <span>Abstention: {(evalReport.abstention_accuracy * 100).toFixed(1)}%</span>
                        <span>Citation: {(evalReport.citation_accuracy * 100).toFixed(1)}%</span>
                        <span>Permissions: {evalReport.permission_isolation_passed ? 'OK' : 'FAIL'}</span>
                    </div>
                </div>
            )}

            {activeTab === 'review' && (
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-950/50 text-slate-500">
                            <tr>
                                <th className="px-4 py-2.5">Question</th>
                                <th className="px-4 py-2.5">Rating / Reason</th>
                                <th className="px-4 py-2.5">Judge</th>
                                <th className="px-4 py-2.5">Status</th>
                                <th className="px-4 py-2.5 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {feedbackList.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                        No employee feedback submitted yet.
                                    </td>
                                </tr>
                            ) : (
                                feedbackList.map((fb) => (
                                    <tr key={fb.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                        <td className="px-4 py-3 max-w-xs truncate font-medium text-slate-800 dark:text-slate-100">
                                            {fb.diagnostic?.query_preview || `Diagnostic #${fb.diagnostic_id}`}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className="capitalize">{fb.rating}</span>
                                            {fb.reason && <span className="ml-1.5 text-slate-400">· {fb.reason.replaceAll('_', ' ')}</span>}
                                        </td>
                                        <td className="px-4 py-3 text-slate-500">{fb.diagnostic?.judge_status || '—'}</td>
                                        <td className="px-4 py-3 capitalize">{fb.review_status}</td>
                                        <td className="px-4 py-3 text-right">
                                            <button
                                                type="button"
                                                onClick={() => openInspect(fb)}
                                                className="rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                            >
                                                Review
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {activeTab === 'examples' && (
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-950/50 text-slate-500">
                            <tr>
                                <th className="px-4 py-2.5">Question</th>
                                <th className="px-4 py-2.5">Action</th>
                                <th className="px-4 py-2.5">Pinned Source</th>
                                <th className="px-4 py-2.5">Integrity</th>
                                <th className="px-4 py-2.5 text-right">Release</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {examples.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                        No approved learning examples yet.
                                    </td>
                                </tr>
                            ) : (
                                examples.map((ex) => (
                                    <tr key={ex.id}>
                                        <td className="px-4 py-3 max-w-xs truncate font-medium">{ex.question}</td>
                                        <td className="px-4 py-3 capitalize">{ex.expected_action}</td>
                                        <td className="px-4 py-3 text-slate-500">
                                            {ex.document?.title
                                                ? `${ex.document.title} (rev #${ex.company_document_revision_id})`
                                                : 'Non-blocking abstain'}
                                        </td>
                                        <td className="px-4 py-3">
                                            {ex.freshness_valid ? (
                                                <span className="inline-flex items-center gap-1 text-emerald-600">
                                                    <ShieldCheck className="h-3.5 w-3.5" /> Valid
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 text-amber-600">
                                                    <AlertTriangle className="h-3.5 w-3.5" /> Stale ({ex.freshness_reason})
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePublish(ex)}
                                                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                                                    ex.is_published
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'border border-stone-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-stone-100'
                                                }`}
                                            >
                                                {ex.is_published ? 'Published' : 'Publish'}
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {activeTab === 'gaps' && (
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-950/50 text-slate-500">
                            <tr>
                                <th className="px-4 py-2.5">Unanswered Query</th>
                                <th className="px-4 py-2.5">Language</th>
                                <th className="px-4 py-2.5">Occurrences</th>
                                <th className="px-4 py-2.5">Last Seen</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {knowledgeGaps.length === 0 ? (
                                <tr>
                                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                                        No recurring knowledge gaps recorded.
                                    </td>
                                </tr>
                            ) : (
                                knowledgeGaps.map((gap) => (
                                    <tr key={gap.query_hash}>
                                        <td className="px-4 py-3 font-medium">{gap.query_preview}</td>
                                        <td className="px-4 py-3 uppercase text-slate-500">{gap.language}</td>
                                        <td className="px-4 py-3 font-semibold">{gap.occurrences}</td>
                                        <td className="px-4 py-3 text-slate-500">{gap.last_seen_at}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Review Drawer / Modal */}
            {inspecting && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-xs space-y-4">
                        <div className="flex items-start justify-between">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Review Feedback #{inspecting.id}
                                </h3>
                                <p className="mt-1 text-slate-600 dark:text-slate-300">
                                    {inspecting.diagnostic?.query_preview}
                                </p>
                            </div>
                            <button type="button" onClick={() => setInspecting(null)} className="p-1 text-slate-400 hover:text-slate-600">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {loadingInspect ? (
                            <div className="py-8 flex justify-center">
                                <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
                            </div>
                        ) : (
                            <>
                                {inspecting.correction_text && (
                                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-800/40 dark:bg-amber-950/20 p-2.5">
                                        <div className="font-semibold text-amber-800 dark:text-amber-300 mb-0.5">
                                            User Correction Note (Reference Only — Not Used as Policy)
                                        </div>
                                        <div>{inspecting.correction_text}</div>
                                    </div>
                                )}

                                <div className="flex gap-3">
                                    <label className="inline-flex items-center gap-1.5 font-medium">
                                        <input
                                            type="radio"
                                            checked={expectedAction === 'answer'}
                                            onChange={() => setExpectedAction('answer')}
                                        />
                                        Expected: Answer (Pin verified chunks)
                                    </label>
                                    <label className="inline-flex items-center gap-1.5 font-medium">
                                        <input
                                            type="radio"
                                            checked={expectedAction === 'abstain'}
                                            onChange={() => setExpectedAction('abstain')}
                                        />
                                        Expected: Abstain (Non-blocking)
                                    </label>
                                </div>

                                {expectedAction === 'answer' && (
                                    <div className="space-y-3">
                                        {(inspectData?.candidate_documents || []).map((doc) => (
                                            <div key={doc.uuid} className="rounded-xl border border-stone-200 dark:border-slate-700 p-3 space-y-2">
                                                <div className="font-semibold text-slate-800 dark:text-slate-100">
                                                    {doc.title} <span className="text-slate-400">(active rev #{doc.active_revision_id})</span>
                                                </div>
                                                <div className="max-h-48 overflow-y-auto space-y-1.5">
                                                    {doc.chunks.map((ch) => (
                                                        <label
                                                            key={ch.id}
                                                            className="flex items-start gap-2 rounded-lg border border-stone-100 dark:border-slate-800 p-2 hover:bg-stone-50 dark:hover:bg-slate-800/50 cursor-pointer"
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedChunkIds.includes(ch.id)}
                                                                onChange={() => toggleChunk(ch.id, doc.active_revision_id)}
                                                                className="mt-0.5"
                                                            />
                                                            <div className="min-w-0">
                                                                <div className="font-medium text-slate-700 dark:text-slate-200">
                                                                    Chunk #{ch.chunk_index} · Page {ch.page_number ?? '—'}
                                                                    {ch.section_title ? ` · ${ch.section_title}` : ''}
                                                                </div>
                                                                <div className="text-[11px] text-slate-500 line-clamp-2">{ch.content_preview}</div>
                                                            </div>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <textarea
                                    value={reviewNotes}
                                    onChange={(e) => setReviewNotes(e.target.value)}
                                    rows={2}
                                    placeholder="Admin review notes (optional)"
                                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                                />

                                <label className="inline-flex items-center gap-1.5">
                                    <input
                                        type="checkbox"
                                        checked={publishNow}
                                        onChange={(e) => setPublishNow(e.target.checked)}
                                    />
                                    Publish immediately after approval
                                </label>

                                <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleReject}
                                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 text-rose-600 px-3 py-1.5 font-medium hover:bg-rose-50"
                                    >
                                        <XCircle className="h-3.5 w-3.5" />
                                        Reject
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleApprove}
                                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 text-white px-3 py-1.5 font-medium hover:bg-blue-700 disabled:opacity-60"
                                    >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        Approve Example
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </AppLayout>
    );
}
