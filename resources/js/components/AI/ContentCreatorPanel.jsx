import React, { useEffect, useState } from 'react';
import { Link } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertTriangle,
    BookmarkPlus,
    Check,
    ChevronDown,
    ChevronUp,
    Clock,
    Copy,
    FileText,
    History,
    Loader2,
    RotateCcw,
    Save,
    Settings2,
    Sparkles,
    WandSparkles,
} from 'lucide-react';
import RightDrawer from '../UI/RightDrawer';

const QUICK_REFINEMENTS = [
    { label: 'Shorter', instruction: 'Make this more concise while preserving the core brand message.' },
    { label: 'Warmer tone', instruction: 'Make the tone warmer, friendlier, and more human.' },
    { label: 'More formal', instruction: 'Make the tone more professional and formal.' },
    { label: 'Stronger hook', instruction: 'Strengthen the opening hook and headline to grab attention.' },
    { label: 'Natural Burmese', instruction: 'Make the Burmese phrasing flow even more naturally for local readers.' },
];

function formatDateTime(value) {
    if (!value) return '';
    try {
        return new Date(value).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
}

function formatPlatformLabel(key, options = []) {
    const found = options.find((p) => p.key === key);
    if (found?.label) return found.label;
    return key ? key.charAt(0).toUpperCase() + key.slice(1) : '';
}

function formatContentTypeLabel(key, contentTypes = []) {
    const found = contentTypes.find((c) => c.key === key);
    if (found?.label) return found.label;
    return key ? key.replaceAll('_', ' ') : '';
}

export default function ContentCreatorPanel({ onUsageRefresh, canManage = false }) {
    const [catalog, setCatalog] = useState({
        content_types: [],
        platforms: [],
        platform_options: [],
        ready: { brand_published: true, prompts_published: true, is_ready: true },
    });
    const [contentType, setContentType] = useState('brand_storytelling');
    const [platform, setPlatform] = useState('facebook');
    const [brief, setBrief] = useState('');
    const [additionalContext, setAdditionalContext] = useState('');
    const [showContext, setShowContext] = useState(false);

    const [generating, setGenerating] = useState(false);
    const [loadingGenerationUuid, setLoadingGenerationUuid] = useState(null);
    const [savingId, setSavingId] = useState(null);
    const [refiningId, setRefiningId] = useState(null);
    const [promotingId, setPromotingId] = useState(null);

    const [generation, setGeneration] = useState(null);
    const [history, setHistory] = useState([]);
    const [historyPage, setHistoryPage] = useState(1);
    const [hasMoreHistory, setHasMoreHistory] = useState(false);
    const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);

    const [refinement, setRefinement] = useState({});
    const [promptOpen, setPromptOpen] = useState(false);

    const loadHistory = async (page = 1, append = false) => {
        if (append) setLoadingMoreHistory(true);
        try {
            const res = await axios.get('/api/v1/ai/content-creator/generations', { params: { page } });
            const rows = res.data?.data ?? [];
            setHistory((prev) => (append ? [...prev, ...rows] : rows));
            setHistoryPage(res.data?.current_page ?? page);
            setHasMoreHistory((res.data?.current_page ?? page) < (res.data?.last_page ?? 1));
        } catch {
            // Generation screen should still work if history cannot load
        } finally {
            setLoadingMoreHistory(false);
        }
    };

    useEffect(() => {
        axios
            .get('/api/v1/ai/content-creator')
            .then((res) => {
                setCatalog(res.data);
                if (res.data?.platforms?.length) {
                    setPlatform(res.data.platforms[0]);
                }
            })
            .catch((err) => toast.error(err.response?.data?.message || 'Unable to load content types.'));
        loadHistory(1, false);
    }, []);

    const isReady = catalog?.ready?.is_ready !== false;

    const generate = async (e) => {
        e.preventDefault();
        if (!brief.trim() || generating || !isReady) return;
        setGenerating(true);
        try {
            const res = await axios.post('/api/v1/ai/content-creator/generations', {
                content_type: contentType,
                platform,
                brief,
                additional_context: additionalContext.trim() || null,
            });
            setGeneration(res.data);
            await loadHistory(1, false);
            onUsageRefresh?.();
            toast.success('Three variations generated.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Content generation failed.');
        } finally {
            setGenerating(false);
        }
    };

    const selectGeneration = async (item) => {
        setGeneration(item);
        setLoadingGenerationUuid(item.uuid);
        try {
            const res = await axios.get(`/api/v1/ai/content-creator/generations/${item.uuid}`);
            setGeneration(res.data);
        } catch {
            // Keep summary view if detail fetch fails
        } finally {
            setLoadingGenerationUuid(null);
        }
    };

    const openPromptDrawer = async () => {
        setPromptOpen(true);
        if (generation && !generation.assembled_prompt && generation.uuid) {
            setLoadingGenerationUuid(generation.uuid);
            try {
                const res = await axios.get(`/api/v1/ai/content-creator/generations/${generation.uuid}`);
                setGeneration(res.data);
            } catch {
                toast.error('Unable to load prompt snapshot.');
            } finally {
                setLoadingGenerationUuid(null);
            }
        }
    };

    const replaceVariationInState = (updated) => {
        setGeneration((old) =>
            old
                ? {
                      ...old,
                      variations: (old.variations || []).map((v) =>
                          v.id === updated.id ? { ...v, ...updated } : v
                      ),
                  }
                : old
        );
    };

    const save = async (item) => {
        setSavingId(item.id);
        try {
            const res = await axios.put(`/api/v1/ai/content-creator/variations/${item.id}`, {
                headline: item.headline,
                body: item.body,
            });
            replaceVariationInState(res.data);
            toast.success('Variation saved to history.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to save variation.');
        } finally {
            setSavingId(null);
        }
    };

    const refine = async (item, overrideInstruction = null) => {
        const instruction = (overrideInstruction ?? refinement[item.id] ?? '').trim();
        if (!instruction || refiningId !== null) return;
        setRefiningId(item.id);
        try {
            const res = await axios.post(`/api/v1/ai/content-creator/variations/${item.id}/refine`, {
                instruction,
            });
            replaceVariationInState(res.data);
            if (!overrideInstruction) {
                setRefinement((old) => ({ ...old, [item.id]: '' }));
            }
            onUsageRefresh?.();
            toast.success(`Variation ${item.ordinal} refined.`);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to refine variation.');
        } finally {
            setRefiningId(null);
        }
    };

    const copy = async (item) => {
        try {
            await navigator.clipboard.writeText([item.headline, item.body].filter(Boolean).join('\n\n'));
            toast.success('Copied to clipboard.');
        } catch {
            toast.error('Unable to copy to clipboard.');
        }
    };

    const promoteAsReference = async (item) => {
        if (!canManage || promotingId !== null) return;
        setPromotingId(item.id);
        try {
            await axios.post(`/api/v1/ai/content-creator/admin/variations/${item.id}/promote`, {
                category: generation?.content_type === 'brand_storytelling' ? 'brand_story' : 'brand_message',
            });
            toast.success('Added to Reference Examples as draft for review.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to suggest as reference.');
        } finally {
            setPromotingId(null);
        }
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto w-full max-w-4xl">
                {/* Header */}
                <div className="mb-5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="rounded-xl bg-violet-100 p-2.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                            <WandSparkles className="h-5 w-5" />
                        </div>
                        <div>
                            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                                Brand Content Creator
                            </h2>
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                                Generate three distinct Burmese variations grounded in published brand guidance.
                            </p>
                        </div>
                    </div>
                </div>

                {/* Readiness Warning */}
                {!isReady && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <div className="flex items-start gap-2.5">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <div>
                                <p className="font-medium">Content Creator setup incomplete</p>
                                <p className="mt-0.5 text-xs opacity-90">
                                    {!catalog.ready?.brand_published && !catalog.ready?.prompts_published
                                        ? 'Both Brand Knowledge and Prompt Configuration must be published before generating content.'
                                        : !catalog.ready?.brand_published
                                            ? 'Brand Knowledge must be published before generating content.'
                                            : 'Prompt Configuration must be published before generating content.'}
                                </p>
                            </div>
                        </div>
                        {canManage && (
                            <Link
                                href="/ai/content-creator/manage"
                                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 transition-colors"
                            >
                                <Settings2 className="h-3.5 w-3.5" />
                                Open Content Admin
                            </Link>
                        )}
                    </div>
                )}

                {/* Brief Form */}
                <form
                    onSubmit={generate}
                    className="grid gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2 sm:p-5"
                >
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Content type
                        <select
                            className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            value={contentType}
                            onChange={(e) => setContentType(e.target.value)}
                        >
                            {catalog.content_types.map((item) => (
                                <option key={item.key} value={item.key}>
                                    {item.label}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Platform
                        <select
                            className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            value={platform}
                            onChange={(e) => setPlatform(e.target.value)}
                        >
                            {(catalog.platform_options?.length
                                ? catalog.platform_options
                                : catalog.platforms.map((p) => ({
                                      key: p,
                                      label: formatPlatformLabel(p),
                                  }))
                            ).map((item) => (
                                <option key={item.key} value={item.key}>
                                    {item.label}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300 sm:col-span-2">
                        <div className="flex items-center justify-between">
                            <span>Brief</span>
                            <div className="flex items-center gap-2 font-normal text-slate-400">
                                <span>{brief.length} / 3000</span>
                                {brief && (
                                    <button
                                        type="button"
                                        onClick={() => setBrief('')}
                                        className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>
                        </div>
                        <textarea
                            required
                            maxLength={3000}
                            rows={3}
                            value={brief}
                            onChange={(e) => setBrief(e.target.value)}
                            placeholder="Enter your content idea in Burmese or English..."
                            className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                    </label>

                    {/* Collapsible Additional Context */}
                    <div className="sm:col-span-2">
                        <button
                            type="button"
                            onClick={() => setShowContext((v) => !v)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-violet-700 dark:text-slate-400 dark:hover:text-violet-300"
                        >
                            {showContext ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            Additional context (optional)
                            {additionalContext.trim() && !showContext && (
                                <span className="ml-1 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                                    Added
                                </span>
                            )}
                        </button>
                        {showContext && (
                            <div className="mt-2">
                                <textarea
                                    maxLength={5000}
                                    rows={3}
                                    value={additionalContext}
                                    onChange={(e) => setAdditionalContext(e.target.value)}
                                    placeholder="Optional campaign details, target segment, event date, or key points to emphasize..."
                                    className="block w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                />
                                <div className="mt-1 text-right text-[11px] text-slate-400">
                                    {additionalContext.length} / 5000
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 sm:col-span-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                            Burmese or English input accepted. Output follows published brand rules.
                        </span>
                        <button
                            disabled={generating || !brief.trim() || !isReady}
                            className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-50 transition-colors"
                        >
                            {generating ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Sparkles className="h-4 w-4" />
                            )}
                            {generating ? 'Generating...' : 'Generate three variations'}
                        </button>
                    </div>
                </form>

                {/* Active Generation Variations */}
                {generating && !generation && (
                    <div className="mt-6 flex items-center justify-center gap-2 rounded-2xl border border-dashed border-violet-200 bg-violet-50/40 p-10 text-sm text-violet-700 dark:border-violet-900/50 dark:bg-violet-950/20 dark:text-violet-300">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Crafting three distinct brand variations...
                    </div>
                )}

                {generation && (
                    <div className={`mt-6 space-y-3 transition-opacity ${generating ? 'opacity-60' : ''}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="rounded-md bg-violet-50 px-2 py-0.5 font-medium text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                                    {formatContentTypeLabel(generation.content_type, catalog.content_types)}
                                </span>
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    {formatPlatformLabel(generation.platform, catalog.platform_options)}
                                </span>
                                {generation.model && (
                                    <span className="text-[11px] text-slate-400">{generation.model}</span>
                                )}
                                {loadingGenerationUuid === generation.uuid && (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600" />
                                )}
                            </div>
                            {generation.assembled_prompt && (
                                <button
                                    type="button"
                                    onClick={openPromptDrawer}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                    <FileText className="h-3.5 w-3.5" />
                                    View assembled prompt
                                </button>
                            )}
                        </div>

                        {generation.status === 'failed' ? (
                            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                                This generation failed ({generation.error_code || 'unknown error'}). Try adjusting your brief and generating again.
                            </div>
                        ) : (
                            (generation.variations || []).map((item) => (
                                <Variation
                                    key={item.id}
                                    item={item}
                                    onSave={save}
                                    onCopy={copy}
                                    onRefine={refine}
                                    value={refinement[item.id] || ''}
                                    onChange={(value) =>
                                        setRefinement((old) => ({ ...old, [item.id]: value }))
                                    }
                                    isSaving={savingId === item.id}
                                    isRefining={refiningId === item.id}
                                    isPromoting={promotingId === item.id}
                                    anyRefining={refiningId !== null || generating}
                                    canManage={canManage}
                                    onPromote={promoteAsReference}
                                />
                            ))
                        )}
                    </div>
                )}

                {/* Generation History */}
                <div className="mt-8 pb-6">
                    <div className="mb-3 flex items-center justify-between">
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                            <History className="h-4 w-4 text-slate-400" />
                            Generation history
                        </h3>
                        <span className="text-xs text-slate-400">{history.length} shown</span>
                    </div>

                    {history.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            Your generated brand content will appear here.
                        </p>
                    ) : (
                        <div className="space-y-2">
                            {history.map((item) => {
                                const isActive = generation?.uuid === item.uuid;
                                const statusColor =
                                    item.status === 'completed'
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                        : item.status === 'failed'
                                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300';

                                return (
                                    <button
                                        key={item.uuid}
                                        type="button"
                                        onClick={() => selectGeneration(item)}
                                        className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm transition-colors ${
                                            isActive
                                                ? 'border-violet-400 bg-violet-50/50 dark:border-violet-700 dark:bg-violet-950/30'
                                                : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                                <span className="font-medium text-slate-700 dark:text-slate-200">
                                                    {formatContentTypeLabel(item.content_type, catalog.content_types)}
                                                </span>
                                                <span>·</span>
                                                <span>{formatPlatformLabel(item.platform, catalog.platform_options)}</span>
                                                {item.created_at && (
                                                    <>
                                                        <span>·</span>
                                                        <span className="inline-flex items-center gap-1">
                                                            <Clock className="h-3 w-3" />
                                                            {formatDateTime(item.created_at)}
                                                        </span>
                                                    </>
                                                )}
                                            </div>
                                            <p className="mt-1 line-clamp-1 text-sm text-slate-800 dark:text-slate-200">
                                                {item.brief}
                                            </p>
                                        </div>
                                        <span
                                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${statusColor}`}
                                        >
                                            {item.status}
                                        </span>
                                    </button>
                                );
                            })}

                            {hasMoreHistory && (
                                <div className="pt-2 text-center">
                                    <button
                                        type="button"
                                        disabled={loadingMoreHistory}
                                        onClick={() => loadHistory(historyPage + 1, true)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                                    >
                                        {loadingMoreHistory && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                        Load more history
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            <RightDrawer
                open={promptOpen}
                onClose={() => setPromptOpen(false)}
                title="Assembled prompt sent to API"
                description="Exact system and user prompt snapshot stored for this generation."
                maxWidth="max-w-3xl"
            >
                {loadingGenerationUuid && !generation?.assembled_prompt ? (
                    <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading prompt snapshot...
                    </div>
                ) : generation?.assembled_prompt ? (
                    <div className="space-y-5">
                        <PromptSection title="System instructions" value={generation.assembled_prompt.system} />
                        <PromptSection
                            title="User message and selected context"
                            value={generation.assembled_prompt.user}
                        />
                        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <div>
                                Brand Knowledge version:{' '}
                                {generation.brand_knowledge_version?.version ??
                                    generation.brand_knowledge_version_id ??
                                    '—'}
                            </div>
                            <div>
                                Prompt configuration version:{' '}
                                {generation.prompt_version?.version ?? generation.prompt_version_id ?? '—'}
                            </div>
                            <div>
                                Provider / model: {generation.provider ?? '—'} / {generation.model ?? '—'}
                            </div>
                        </div>
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">
                        This generation does not contain a saved prompt snapshot.
                    </p>
                )}
            </RightDrawer>
        </div>
    );
}

function PromptSection({ title, value }) {
    return (
        <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
            <pre className="whitespace-pre-wrap break-words rounded-lg border bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                {value || ''}
            </pre>
        </section>
    );
}

function Variation({
    item,
    onSave,
    onCopy,
    onRefine,
    value,
    onChange,
    isSaving,
    isRefining,
    isPromoting,
    anyRefining,
    canManage,
    onPromote,
}) {
    const [headline, setHeadline] = useState(item.headline || '');
    const [body, setBody] = useState(item.body || '');
    const [showRevisions, setShowRevisions] = useState(false);

    useEffect(() => {
        setHeadline(item.headline || '');
        setBody(item.body || '');
    }, [item.headline, item.body]);

    const isDirty = headline !== (item.headline || '') || body !== (item.body || '');
    const edited = { ...item, headline, body };
    const flags = Array.isArray(item.validation_flags) ? item.validation_flags : [];
    const revisions = Array.isArray(item.revisions) ? item.revisions : [];

    return (
        <section className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Variation {item.ordinal}
                    </span>
                    <span className="text-slate-400">{body.length} chars</span>
                    {isDirty ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            Unsaved edits
                        </span>
                    ) : item.saved ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <Check className="h-3 w-3" />
                            Saved
                        </span>
                    ) : null}
                </div>

                <div className="flex items-center gap-3">
                    {revisions.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowRevisions((v) => !v)}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {revisions.length} {revisions.length === 1 ? 'revision' : 'revisions'}
                        </button>
                    )}
                    {canManage && onPromote && (
                        <button
                            type="button"
                            disabled={isPromoting}
                            onClick={() => onPromote(item)}
                            className="inline-flex items-center gap-1 font-medium text-violet-700 hover:text-violet-900 disabled:opacity-50 dark:text-violet-300 dark:hover:text-violet-200"
                            title="Save this variation as a draft Reference Example"
                        >
                            {isPromoting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <BookmarkPlus className="h-3.5 w-3.5" />
                            )}
                            Suggest as reference
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => onCopy(edited)}
                        className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-violet-700 dark:text-slate-300 dark:hover:text-violet-300"
                    >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                    </button>
                </div>
            </div>

            {/* Validation Flags (Restricted Terms, Sensitive Topics, Brand Name Missing) */}
            {flags.length > 0 && (
                <div className="mb-3 space-y-1.5">
                    {flags.filter((f) => f.type === 'restricted_term').length > 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                            <div>
                                <span className="font-semibold">Restricted term: </span>
                                {flags
                                    .filter((f) => f.type === 'restricted_term')
                                    .map((f, idx) => (
                                        <span
                                            key={`rt-${f.term}-${idx}`}
                                            className="mr-1 inline-block rounded bg-rose-200/70 px-1.5 py-0.5 font-mono text-[11px] dark:bg-rose-900/60"
                                        >
                                            {f.term}
                                        </span>
                                    ))}
                            </div>
                        </div>
                    )}
                    {flags.filter((f) => f.type === 'sensitive_topic').length > 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                            <div>
                                <span className="font-semibold">Sensitive topic: </span>
                                {flags
                                    .filter((f) => f.type === 'sensitive_topic')
                                    .map((f, idx) => (
                                        <span
                                            key={`st-${f.term}-${idx}`}
                                            className="mr-1 inline-block rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[11px] dark:bg-amber-900/60"
                                        >
                                            {f.term}
                                        </span>
                                    ))}
                            </div>
                        </div>
                    )}
                    {flags.filter((f) => f.type === 'brand_name_missing').length > 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                            <div>
                                <span className="font-semibold">Brand name missing: </span>
                                <span>
                                    &ldquo;{flags.find((f) => f.type === 'brand_name_missing')?.term}&rdquo; does not
                                    appear in the headline or body.
                                </span>
                            </div>
                        </div>
                    )}
                </div>
            )}

            <input
                maxLength={255}
                className="mb-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Headline"
            />
            <textarea
                className="min-h-32 w-full rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-800 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                value={body}
                onChange={(e) => setBody(e.target.value)}
            />

            {/* Quick Refinement Chips */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400">Quick refine:</span>
                {QUICK_REFINEMENTS.map((chip) => (
                    <button
                        key={chip.label}
                        type="button"
                        disabled={anyRefining}
                        onClick={() => onRefine(item, chip.instruction)}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-violet-700 dark:hover:text-violet-300"
                    >
                        {chip.label}
                    </button>
                ))}
            </div>

            {/* Action Bar */}
            <div className="mt-3 flex flex-wrap gap-2">
                <button
                    type="button"
                    disabled={isSaving || !body.trim()}
                    onClick={() => onSave(edited)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                    {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save edits
                </button>
                <input
                    className="min-w-48 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && value.trim() && !anyRefining) {
                            e.preventDefault();
                            onRefine(item);
                        }
                    }}
                    placeholder="Custom refinement instruction (e.g. emphasize craftsmanship)..."
                />
                <button
                    type="button"
                    disabled={anyRefining || !value.trim()}
                    onClick={() => onRefine(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-100 disabled:opacity-50 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300"
                >
                    {isRefining && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {isRefining ? 'Refining...' : 'Refine'}
                </button>
            </div>

            {/* Revision History Drawer */}
            {showRevisions && revisions.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Previous snapshots
                    </div>
                    {revisions.map((rev) => (
                        <div
                            key={rev.id}
                            className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                        >
                            <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span>
                                    <span className="font-medium capitalize">{rev.source}</span>
                                    {rev.instruction ? ` — "${rev.instruction}"` : ''}
                                    {rev.created_at ? ` · ${formatDateTime(rev.created_at)}` : ''}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setHeadline(rev.headline || '');
                                        setBody(rev.body || '');
                                        toast.success('Loaded snapshot into editor. Click "Save edits" to keep.');
                                    }}
                                    className="font-medium text-violet-700 hover:underline dark:text-violet-300"
                                >
                                    Load
                                </button>
                            </div>
                            {rev.headline && <div className="font-medium text-slate-700 dark:text-slate-200">{rev.headline}</div>}
                            <p className="line-clamp-2 whitespace-pre-wrap text-slate-600 dark:text-slate-400">
                                {rev.body}
                            </p>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
