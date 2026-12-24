import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    AlertCircle,
    AlertTriangle,
    BookmarkPlus,
    Check,
    Code2,
    Copy,
    Loader2,
    Pencil,
    RefreshCw,
    Save,
    Sparkles,
    User as UserIcon,
    WandSparkles,
    X,
} from 'lucide-react';
import AnalysisReportCard from './AnalysisReportCard';
import RagFeedbackBar from './RagFeedbackBar';

const QUICK_REFINEMENTS = [
    { label: 'Shorter', instruction: 'Make this more concise while preserving the core brand message.' },
    { label: 'Warmer tone', instruction: 'Make the tone warmer, friendlier, and more human.' },
    { label: 'More formal', instruction: 'Make the tone more professional and formal.' },
    { label: 'Stronger hook', instruction: 'Strengthen the opening hook and headline to grab attention.' },
    { label: 'Natural Burmese', instruction: 'Make the Burmese phrasing flow even more naturally for local readers.' },
];

function CodeBlock({ inline, className, children, ...props }) {
    const [copied, setCopied] = useState(false);
    const match = /language-(\w+)/.exec(className || '');
    const codeText = String(children).replace(/\n$/, '');

    if (inline) {
        return (
            <code
                className="rounded bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800 dark:text-slate-200"
                {...props}
            >
                {children}
            </code>
        );
    }

    const handleCopyCode = async () => {
        try {
            await navigator.clipboard.writeText(codeText);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard unavailable
        }
    };

    return (
        <div className="my-3 overflow-hidden rounded-xl border border-stone-200 dark:border-slate-700 bg-slate-950 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] text-slate-400">
                <span className="font-mono uppercase tracking-wider">
                    {match ? match[1] : 'code'}
                </span>
                <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                    {copied ? (
                        <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Copied</span>
                        </>
                    ) : (
                        <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                        </>
                    )}
                </button>
            </div>
            <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed font-mono">
                <code className={className} {...props}>
                    {codeText}
                </code>
            </pre>
        </div>
    );
}

export default function MessageBubble({
    message,
    isLastAssistant,
    isStreaming,
    onRegenerate,
    onRetry,
    onSaveVariation,
    onRefineVariation,
    savingVariationId = null,
    refiningVariationId = null,
    canManageContentCreator = false,
    onPromoteVariation,
    promotingVariationId = null,
    onInspectGenerationPrompt,
}) {
    const [copied, setCopied] = useState(false);
    const [copiedVarId, setCopiedVarId] = useState(null);
    const [editingVarId, setEditingVarId] = useState(null);
    const [editHeadline, setEditHeadline] = useState('');
    const [editBody, setEditBody] = useState('');
    const [refineText, setRefineText] = useState('');

    const isUser = message.role === 'user';
    const isFailed = message.status === 'failed';
    const isCancelled = message.status === 'cancelled';
    const isMessageStreaming = message.status === 'streaming';
    const isCreatorMessage = message.metadata?.mode === 'content_creator';
    const creatorVariations = Array.isArray(message.metadata?.variations) ? message.metadata.variations : null;

    const startEditingVariation = (variation) => {
        if (editingVarId === variation.id) {
            setEditingVarId(null);
            return;
        }
        setEditingVarId(variation.id);
        setEditHeadline(variation.headline || '');
        setEditBody(variation.body || '');
        setRefineText('');
    };

    const handleInlineSave = async (variation) => {
        if (!onSaveVariation || !editBody.trim()) return;
        const updated = await onSaveVariation({
            ...variation,
            headline: editHeadline,
            body: editBody,
        });
        if (updated) {
            setEditHeadline(updated.headline || '');
            setEditBody(updated.body || '');
            setEditingVarId(null);
        }
    };

    const handleInlineRefine = async (variation, instruction) => {
        if (!onRefineVariation || !instruction?.trim()) return;
        const updated = await onRefineVariation(variation, instruction.trim());
        if (updated) {
            setEditHeadline(updated.headline || '');
            setEditBody(updated.body || '');
            setRefineText('');
        }
    };

    const handleCopyVariation = async (variation) => {
        try {
            const text = [variation.headline, variation.body].filter(Boolean).join('\n\n');
            await navigator.clipboard.writeText(text);
            setCopiedVarId(variation.id);
            setTimeout(() => setCopiedVarId(null), 1600);
        } catch {
            // Ignore clipboard errors
        }
    };

    const handleCopyResponse = async () => {
        if (!message.content) return;
        try {
            await navigator.clipboard.writeText(message.content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            // Ignore clipboard errors
        }
    };

    if (isUser) {
        return (
            <div className="flex justify-end gap-3">
                <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed text-white whitespace-pre-wrap break-words ${
                        isCreatorMessage
                            ? 'bg-violet-700 dark:bg-violet-600'
                            : 'bg-slate-900 dark:bg-blue-600'
                    }`}
                >
                    {isCreatorMessage && (message.metadata?.content_type || message.metadata?.platform) && (
                        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-violet-200">
                            {message.metadata.content_type && (
                                <span>{String(message.metadata.content_type).replaceAll('_', ' ')}</span>
                            )}
                            {message.metadata.platform && (
                                <>
                                    <span>·</span>
                                    <span>{message.metadata.platform}</span>
                                </>
                            )}
                        </div>
                    )}
                    {message.content}
                </div>
                <div className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <UserIcon className="h-4 w-4" />
                </div>
            </div>
        );
    }

    if (isCreatorMessage && creatorVariations && creatorVariations.length > 0 && !isFailed) {
        const contentTypeLabel = message.metadata?.content_type
            ? String(message.metadata.content_type).replaceAll('_', ' ')
            : 'Brand Content';
        const platformLabel = message.metadata?.platform
            ? String(message.metadata.platform).charAt(0).toUpperCase() + String(message.metadata.platform).slice(1)
            : '';

        return (
            <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-600/10 dark:bg-violet-500/20 text-violet-600 dark:text-violet-400 border border-violet-200/70 dark:border-violet-500/30">
                    <WandSparkles className="h-4 w-4" />
                </div>

                <div className="min-w-0 flex-1 max-w-[92%] sm:max-w-[86%]">
                    <div className="overflow-hidden rounded-2xl rounded-tl-sm border border-violet-200/80 dark:border-violet-900/60 bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-100 shadow-xs">
                        {/* Unified Box Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-100 dark:border-slate-800 bg-violet-50/50 dark:bg-violet-950/20 px-4 py-2 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold capitalize text-violet-800 dark:text-violet-300">
                                    {contentTypeLabel}
                                </span>
                                {platformLabel && (
                                    <>
                                        <span className="text-violet-300 dark:text-slate-600">·</span>
                                        <span className="rounded bg-white/80 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                            {platformLabel}
                                        </span>
                                    </>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-400">
                                    {creatorVariations.length} variations
                                </span>
                                {canManageContentCreator && onInspectGenerationPrompt && message.metadata?.generation_uuid && (
                                    <button
                                        type="button"
                                        onClick={() => onInspectGenerationPrompt(message.metadata.generation_uuid)}
                                        className="inline-flex items-center gap-1 rounded-md border border-violet-200/80 dark:border-violet-800 bg-white/80 dark:bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/50 transition-colors"
                                        title="Inspect API request payload in OpenAI and Gemini styles"
                                    >
                                        <Code2 className="h-3 w-3" />
                                        API Prompt
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* 3 Variations inside One Box */}
                        <div className="divide-y divide-stone-100 dark:divide-slate-800">
                            {creatorVariations.map((variation) => {
                                const isEditingThis = editingVarId === variation.id;
                                const isSavingThis = savingVariationId === variation.id;
                                const isRefiningThis = refiningVariationId === variation.id;
                                const flags = Array.isArray(variation.validation_flags)
                                    ? variation.validation_flags
                                    : [];

                                return (
                                    <div
                                        key={variation.id ?? variation.ordinal}
                                        className={`px-4 py-3.5 transition-colors ${
                                            isEditingThis
                                                ? 'bg-violet-50/50 dark:bg-violet-950/25'
                                                : 'hover:bg-stone-50/50 dark:hover:bg-slate-800/30'
                                        }`}
                                    >
                                        {/* Variation Line Header + Edit / Copy Buttons */}
                                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                                <span className="inline-flex h-5 items-center rounded-md bg-violet-100/80 dark:bg-violet-950/70 px-1.5 text-[11px] font-semibold text-violet-800 dark:text-violet-300">
                                                    Variation {variation.ordinal}
                                                </span>
                                                {variation.saved && (
                                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                                        <Check className="h-2.5 w-2.5" />
                                                        Saved
                                                    </span>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-1.5 text-[11px]">
                                                {(onSaveVariation || onRefineVariation) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => startEditingVariation(variation)}
                                                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition-colors ${
                                                            isEditingThis
                                                                ? 'bg-violet-700 text-white'
                                                                : 'border border-violet-200/80 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50'
                                                        }`}
                                                    >
                                                        {isEditingThis ? (
                                                            <>
                                                                <X className="h-3 w-3" />
                                                                Close
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Pencil className="h-3 w-3" />
                                                                Edit
                                                            </>
                                                        )}
                                                    </button>
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyVariation(variation)}
                                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-500 hover:bg-stone-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
                                                >
                                                    {copiedVarId === variation.id ? (
                                                        <>
                                                            <Check className="h-3 w-3 text-emerald-500" />
                                                            <span className="text-emerald-600 dark:text-emerald-400">
                                                                Copied
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Copy className="h-3 w-3" />
                                                            <span>Copy</span>
                                                        </>
                                                    )}
                                                </button>

                                                {canManageContentCreator && onPromoteVariation && (
                                                    <button
                                                        type="button"
                                                        disabled={promotingVariationId === variation.id}
                                                        onClick={() =>
                                                            onPromoteVariation(variation, message.metadata?.content_type)
                                                        }
                                                        title="Suggest as Reference Example"
                                                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-500 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-violet-300 disabled:opacity-50 transition-colors"
                                                    >
                                                        {promotingVariationId === variation.id ? (
                                                            <Loader2 className="h-3 w-3 animate-spin" />
                                                        ) : (
                                                            <BookmarkPlus className="h-3 w-3" />
                                                        )}
                                                        <span className="hidden sm:inline">Reference</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Validation Flag Chips */}
                                        {flags.length > 0 && (
                                            <div className="mb-2 flex flex-wrap gap-1.5 text-[11px]">
                                                {flags.map((flag, idx) => {
                                                    const style =
                                                        flag.type === 'restricted_term'
                                                            ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60'
                                                            : flag.type === 'sensitive_topic'
                                                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60'
                                                                : 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900/60';
                                                    const label =
                                                        flag.type === 'restricted_term'
                                                            ? `Restricted: ${flag.term}`
                                                            : flag.type === 'sensitive_topic'
                                                                ? `Sensitive: ${flag.term}`
                                                                : `Brand name missing (${flag.term})`;

                                                    return (
                                                        <span
                                                            key={`${flag.type}-${flag.term}-${idx}`}
                                                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${style}`}
                                                        >
                                                            <AlertTriangle className="h-3 w-3 shrink-0" />
                                                            {label}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {/* Inline Editor right on this variation line OR read view */}
                                        {isEditingThis ? (
                                            <div className="mt-2 space-y-2 rounded-xl border border-violet-200 dark:border-violet-800/80 bg-white dark:bg-slate-950 p-3 shadow-xs">
                                                <input
                                                    type="text"
                                                    maxLength={255}
                                                    value={editHeadline}
                                                    onChange={(e) => setEditHeadline(e.target.value)}
                                                    placeholder="Headline"
                                                    className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-medium text-slate-900 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-0"
                                                />
                                                <textarea
                                                    rows={4}
                                                    value={editBody}
                                                    onChange={(e) => setEditBody(e.target.value)}
                                                    placeholder="Variation text..."
                                                    className="w-full resize-y rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-900 p-2.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-0"
                                                />

                                                {/* Quick AI Refine Chips */}
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-[11px] font-medium text-slate-400">
                                                        Quick refine:
                                                    </span>
                                                    {QUICK_REFINEMENTS.map((chip) => (
                                                        <button
                                                            key={chip.label}
                                                            type="button"
                                                            disabled={isRefiningThis || isSavingThis}
                                                            onClick={() => handleInlineRefine(variation, chip.instruction)}
                                                            className="rounded-full border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:hover:border-violet-600 dark:hover:text-violet-300 disabled:opacity-50 transition-colors"
                                                        >
                                                            {chip.label}
                                                        </button>
                                                    ))}
                                                </div>

                                                {/* Inline Save + Custom Refine Controls */}
                                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                                    <button
                                                        type="button"
                                                        disabled={isSavingThis || isRefiningThis || !editBody.trim()}
                                                        onClick={() => handleInlineSave(variation)}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
                                                    >
                                                        {isSavingThis ? (
                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                        ) : (
                                                            <Save className="h-3.5 w-3.5" />
                                                        )}
                                                        Save edits
                                                    </button>

                                                    <input
                                                        type="text"
                                                        value={refineText}
                                                        onChange={(e) => setRefineText(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' && refineText.trim() && !isRefiningThis) {
                                                                e.preventDefault();
                                                                handleInlineRefine(variation, refineText);
                                                            }
                                                        }}
                                                        placeholder="Ask AI to refine this variation..."
                                                        className="min-w-40 flex-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-0"
                                                    />

                                                    <button
                                                        type="button"
                                                        disabled={isRefiningThis || isSavingThis || !refineText.trim()}
                                                        onClick={() => handleInlineRefine(variation, refineText)}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-50"
                                                    >
                                                        {isRefiningThis ? (
                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                        ) : (
                                                            <WandSparkles className="h-3.5 w-3.5" />
                                                        )}
                                                        {isRefiningThis ? 'Refining...' : 'Refine'}
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                {variation.headline && (
                                                    <div className="mb-1 text-sm font-semibold text-slate-900 dark:text-white">
                                                        {variation.headline}
                                                    </div>
                                                )}
                                                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                                                    {variation.body}
                                                </p>
                                            </>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-200/70 dark:border-blue-500/30">
                <Sparkles className="h-4 w-4" />
            </div>

            <div className="min-w-0 flex-1 max-w-[90%] sm:max-w-[82%]">
                <div className="rounded-2xl rounded-tl-sm border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-800 dark:text-slate-100">
                    {isFailed ? (
                        <div className="flex items-start gap-2.5 text-rose-600 dark:text-rose-400">
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <div className="flex-1 text-sm">
                                <p>{message.errorMessage || 'Failed to generate a response.'}</p>
                                {onRetry && !isStreaming && (
                                    <button
                                        type="button"
                                        onClick={onRetry}
                                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
                                    >
                                        <RefreshCw className="h-3 w-3" />
                                        Retry
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : message.content ? (
                        <div>
                            {message.metadata?.analysis_report && (
                                <AnalysisReportCard report={message.metadata.analysis_report} />
                            )}
                            <div className="prose prose-sm prose-slate dark:prose-invert max-w-none break-words prose-pre:p-0 prose-pre:bg-transparent prose-pre:my-0 prose-code:before:content-none prose-code:after:content-none">
                                <ReactMarkdown
                                    remarkPlugins={[remarkGfm]}
                                    components={{
                                        code: CodeBlock,
                                        a: ({ ...props }) => (
                                            <a
                                                {...props}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-blue-600 dark:text-blue-400 underline underline-offset-2"
                                            />
                                        ),
                                    }}
                                >
                                    {message.content}
                                </ReactMarkdown>
                                {isMessageStreaming && (
                                    <span className="inline-block h-4 w-1.5 ml-1 align-middle bg-blue-500 animate-pulse rounded-sm" />
                                )}
                            </div>
                            {Array.isArray(message.citations) && message.citations.length > 0 && (
                                <div className="mt-3 pt-2.5 border-t border-stone-200/80 dark:border-slate-800 space-y-1.5">
                                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                        Verified Sources
                                    </div>
                                    {message.citations.map((cit, cIdx) => {
                                        const href = cit.word_document_uuid
                                            ? `/document-intelligence/docs/${cit.word_document_uuid}`
                                            : `/document-intelligence/${cit.document_uuid}`;
                                        return (
                                            <a
                                                key={`${cit.chunk_id ?? cIdx}-${cit.source_index ?? cIdx}`}
                                                href={href}
                                                className="block rounded-lg border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 px-3 py-2 hover:border-blue-400 transition-colors"
                                            >
                                                <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                                                    <span className="truncate">
                                                        [SOURCE {cit.source_index}] {cit.document_title}
                                                        {cit.version ? ` (v${cit.version})` : ''}
                                                    </span>
                                                    <span className="shrink-0 text-[10px] text-slate-400">
                                                        {cit.page_number ? `Page ${cit.page_number}` : ''}
                                                        {cit.section_title ? ` · ${cit.section_title}` : ''}
                                                    </span>
                                                </div>
                                                {cit.excerpt && (
                                                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                                        {cit.excerpt}
                                                    </p>
                                                )}
                                            </a>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    ) : isMessageStreaming ? (
                        <div className="flex items-center gap-1.5 py-1 text-slate-400">
                            <span className="h-2 w-2 rounded-full bg-blue-500 animate-bounce [animation-delay:-0.2s]" />
                            <span className="h-2 w-2 rounded-full bg-blue-500 animate-bounce [animation-delay:-0.1s]" />
                            <span className="h-2 w-2 rounded-full bg-blue-500 animate-bounce" />
                        </div>
                    ) : null}

                    {isCancelled && (
                        <div className="mt-2 text-[11px] italic text-slate-400">
                            Generation stopped.
                        </div>
                    )}
                </div>

                {!isFailed && !isMessageStreaming && message.content && (
                    <div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[11px] text-slate-400">
                        <button
                            type="button"
                            onClick={handleCopyResponse}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-stone-200/60 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                        >
                            {copied ? (
                                <>
                                    <Check className="h-3 w-3 text-emerald-500" />
                                    <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                                </>
                            ) : (
                                <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                </>
                            )}
                        </button>

                        {isLastAssistant && !isStreaming && onRegenerate && (
                            <button
                                type="button"
                                onClick={onRegenerate}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-stone-200/60 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                            >
                                <RefreshCw className="h-3 w-3" />
                                <span>Regenerate</span>
                            </button>
                        )}

                        {(message.input_tokens !== null && message.input_tokens !== undefined) && (
                            <span className="ml-auto text-[10px] text-slate-400">
                                {message.input_tokens.toLocaleString()} in · {(message.output_tokens ?? 0).toLocaleString()} out
                            </span>
                        )}
                    </div>
                    {message.metadata?.rag?.diagnostic_id && (
                        <div className="px-1">
                            <RagFeedbackBar
                                diagnosticId={message.metadata.rag.diagnostic_id}
                                messageId={typeof message.id === 'number' ? message.id : null}
                            />
                        </div>
                    )}
                    </div>
                )}
            </div>
        </div>
    );
}
