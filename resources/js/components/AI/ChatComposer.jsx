import React, { useEffect, useRef, useState } from 'react';
import { Link } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowUp,
    BookOpen,
    Check,
    ChevronDown,
    Loader2,
    Pencil,
    Plus,
    Save,
    Settings2,
    Sparkles,
    Square,
    WandSparkles,
    X,
} from 'lucide-react';

export const AI_MODES = [
    {
        id: 'assistant',
        label: 'AI Assistant',
        shortLabel: 'Assistant',
        description: 'General assistant, writing, and business analytics',
        placeholder: 'Message STT AI Assistant...',
        Icon: Sparkles,
        accent: 'text-blue-600 dark:text-blue-400',
    },
    {
        id: 'documents',
        label: 'Ask Documents (Q&A)',
        shortLabel: 'Ask Documents',
        description: 'Grounded answers from approved, authorized company files',
        placeholder: 'Ask a question about company policies, SOPs, or guidelines...',
        Icon: BookOpen,
        accent: 'text-emerald-600 dark:text-emerald-400',
    },
    {
        id: 'content_creator',
        label: 'Content Creator',
        shortLabel: 'Content Creator',
        description: 'Create Burmese brand content using approved brand knowledge',
        placeholder: 'Describe the brand content you want to create (Burmese or English)...',
        Icon: WandSparkles,
        accent: 'text-violet-600 dark:text-violet-400',
    },
];

const QUICK_REFINEMENTS = [
    { label: 'Shorter', instruction: 'Make this more concise while preserving the core brand message.' },
    { label: 'Warmer tone', instruction: 'Make the tone warmer, friendlier, and more human.' },
    { label: 'More formal', instruction: 'Make the tone more professional and formal.' },
    { label: 'Stronger hook', instruction: 'Strengthen the opening hook and headline to grab attention.' },
    { label: 'Natural Burmese', instruction: 'Make the Burmese phrasing flow even more naturally for local readers.' },
];

export default function ChatComposer({
    value,
    onChange,
    onSubmit,
    onStop,
    isStreaming,
    disabled,
    maxLength = 12000,
    mode = 'assistant',
    onModeChange,
    // Content Creator mode props
    creatorCatalog = null,
    creatorContentType = 'brand_storytelling',
    onCreatorContentTypeChange,
    creatorPlatform = 'facebook',
    onCreatorPlatformChange,
    creatorAdditionalContext = '',
    onCreatorAdditionalContextChange,
    canManageContentCreator = false,
    // Variation editing mode props (when user clicks Edit on one of the 3 variations)
    editingVariation = null,
    onCancelEditVariation,
    onSaveVariation,
    onRefineVariation,
    isSavingVariation = false,
    isRefiningVariation = false,
}) {
    const textareaRef = useRef(null);
    const menuRef = useRef(null);
    const [modeMenuOpen, setModeMenuOpen] = useState(false);
    const [showExtraContext, setShowExtraContext] = useState(false);

    // Local draft state for the variation currently being edited in the composer
    const [editHeadline, setEditHeadline] = useState('');
    const [editBody, setEditBody] = useState('');
    const [refineInstruction, setRefineInstruction] = useState('');

    useEffect(() => {
        if (editingVariation) {
            setEditHeadline(editingVariation.headline || '');
            setEditBody(editingVariation.body || '');
            setRefineInstruction('');
        }
    }, [editingVariation?.id, editingVariation?.headline, editingVariation?.body]);

    const activeMode = AI_MODES.find((m) => m.id === mode) || AI_MODES[0];
    const ActiveIcon = activeMode.Icon;

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }, [value, mode, editingVariation]);

    useEffect(() => {
        if (!modeMenuOpen) return undefined;
        const handleOutside = (event) => {
            if (menuRef.current && !menuRef.current.contains(event.target)) {
                setModeMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [modeMenuOpen]);

    const isCreatorMode = mode === 'content_creator';
    const creatorReady = creatorCatalog?.ready?.is_ready !== false;
    const effectiveMaxLength = isCreatorMode ? 3000 : maxLength;
    const effectiveDisabled = disabled || (isCreatorMode && !creatorReady);

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!isStreaming && !effectiveDisabled && value.trim()) {
                onSubmit();
            }
        }
    };

    const nearLimit = value.length > effectiveMaxLength * 0.85;
    const overLimit = value.length > effectiveMaxLength;

    // EDITABLE VARIATION COMPOSER MODE
    if (editingVariation) {
        const isDirty =
            editHeadline !== (editingVariation.headline || '') ||
            editBody !== (editingVariation.body || '');

        return (
            <div className="border-t border-violet-200/80 dark:border-violet-900/60 bg-[#FAF8F5]/95 dark:bg-slate-950/95 px-3 sm:px-6 py-3">
                <div className="mx-auto max-w-3xl">
                    <div className="rounded-2xl border-2 border-violet-400/80 dark:border-violet-600/80 bg-white dark:bg-slate-900 px-3.5 pt-2.5 pb-3 shadow-sm">
                        {/* Edit Header */}
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-slate-800 pb-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Editing Variation {editingVariation.ordinal}</span>
                                {isDirty && (
                                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                        Unsaved
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={onCancelEditVariation}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-stone-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                                <X className="h-3.5 w-3.5" />
                                Done editing
                            </button>
                        </div>

                        {/* Editable Headline & Body */}
                        <input
                            type="text"
                            maxLength={255}
                            value={editHeadline}
                            onChange={(e) => setEditHeadline(e.target.value)}
                            placeholder="Headline"
                            className="mb-2 w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950 px-3 py-1.5 text-sm font-medium text-slate-900 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-0"
                        />
                        <textarea
                            rows={4}
                            value={editBody}
                            onChange={(e) => setEditBody(e.target.value)}
                            placeholder="Variation body text..."
                            className="max-h-52 w-full resize-y rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950 p-2.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-0"
                        />

                        {/* Quick AI Refinement Chips */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-400">Quick refine:</span>
                            {QUICK_REFINEMENTS.map((chip) => (
                                <button
                                    key={chip.label}
                                    type="button"
                                    disabled={isRefiningVariation || isSavingVariation}
                                    onClick={() => onRefineVariation?.(editingVariation, chip.instruction)}
                                    className="rounded-full border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/80 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:hover:border-violet-600 dark:hover:text-violet-300 disabled:opacity-50 transition-colors"
                                >
                                    {chip.label}
                                </button>
                            ))}
                        </div>

                        {/* Save Edits + Custom AI Refine Bar */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 pt-1">
                            <button
                                type="button"
                                disabled={isSavingVariation || isRefiningVariation || !editBody.trim()}
                                onClick={() =>
                                    onSaveVariation?.({
                                        ...editingVariation,
                                        headline: editHeadline,
                                        body: editBody,
                                    })
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors"
                            >
                                {isSavingVariation ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <Save className="h-3.5 w-3.5" />
                                )}
                                Save edits
                            </button>

                            <input
                                type="text"
                                value={refineInstruction}
                                onChange={(e) => setRefineInstruction(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && refineInstruction.trim() && !isRefiningVariation) {
                                        e.preventDefault();
                                        onRefineVariation?.(editingVariation, refineInstruction.trim());
                                        setRefineInstruction('');
                                    }
                                }}
                                placeholder="Ask AI to refine this variation..."
                                className="min-w-44 flex-1 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-0"
                            />

                            <button
                                type="button"
                                disabled={isRefiningVariation || isSavingVariation || !refineInstruction.trim()}
                                onClick={() => {
                                    if (!refineInstruction.trim()) return;
                                    onRefineVariation?.(editingVariation, refineInstruction.trim());
                                    setRefineInstruction('');
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-50 transition-colors"
                            >
                                {isRefiningVariation ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <WandSparkles className="h-3.5 w-3.5" />
                                )}
                                {isRefiningVariation ? 'Refining...' : 'Refine'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const contentTypes = creatorCatalog?.content_types ?? [
        { key: 'brand_storytelling', label: 'Brand storytelling' },
        { key: 'brand_awareness', label: 'Brand awareness' },
        { key: 'brand_introduction', label: 'Brand introduction' },
        { key: 'brand_values', label: 'Brand values communication' },
        { key: 'brand_trust', label: 'Brand trust and credibility' },
        { key: 'corporate_positioning', label: 'Corporate image and positioning' },
        { key: 'brand_campaign', label: 'Brand campaign communication' },
    ];
    const platforms = creatorCatalog?.platform_options ?? [
        { key: 'facebook', label: 'Facebook' },
        { key: 'instagram', label: 'Instagram' },
        { key: 'linkedin', label: 'LinkedIn' },
        { key: 'website', label: 'Website' },
        { key: 'other', label: 'Other' },
    ];

    return (
        <div className="border-t border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 px-3 sm:px-6 py-3">
            <div className="mx-auto max-w-3xl">
                {isCreatorMode && !creatorReady && (
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <span className="inline-flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                            Publish Brand Knowledge & Prompt Configuration before generating content.
                        </span>
                        {canManageContentCreator && (
                            <Link
                                href="/ai/content-creator/manage"
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
                            >
                                <Settings2 className="h-3 w-3" />
                                Content Admin
                            </Link>
                        )}
                    </div>
                )}

                <div
                    className={`rounded-2xl border bg-white dark:bg-slate-900 px-3 pt-2.5 pb-2 transition-colors shadow-xs ${
                        isCreatorMode
                            ? 'border-violet-300/90 dark:border-violet-700/80 focus-within:border-violet-500 dark:focus-within:border-violet-500'
                            : 'border-stone-300/90 dark:border-slate-700 focus-within:border-blue-500 dark:focus-within:border-blue-500'
                    }`}
                >
                    {/* Creator Mode Controls Bar inside the Composer Box */}
                    {isCreatorMode && (
                        <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-violet-100/90 dark:border-slate-800 pb-2">
                            <select
                                aria-label="Content type"
                                value={creatorContentType}
                                onChange={(e) => onCreatorContentTypeChange?.(e.target.value)}
                                disabled={isStreaming}
                                className="rounded-lg border border-violet-200/80 dark:border-slate-700 bg-violet-50/50 dark:bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-violet-900 dark:text-violet-200 focus:border-violet-500 focus:outline-none focus:ring-0"
                            >
                                {contentTypes.map((ct) => (
                                    <option key={ct.key} value={ct.key} className="dark:bg-slate-900">
                                        {ct.label}
                                    </option>
                                ))}
                            </select>

                            <select
                                aria-label="Platform"
                                value={creatorPlatform}
                                onChange={(e) => onCreatorPlatformChange?.(e.target.value)}
                                disabled={isStreaming}
                                className="rounded-lg border border-stone-200/90 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-violet-500 focus:outline-none focus:ring-0"
                            >
                                {platforms.map((p) => (
                                    <option key={p.key} value={p.key} className="dark:bg-slate-900">
                                        {p.label}
                                    </option>
                                ))}
                            </select>

                            <button
                                type="button"
                                onClick={() => setShowExtraContext((v) => !v)}
                                className={`ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                                    showExtraContext || creatorAdditionalContext.trim()
                                        ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300'
                                        : 'text-slate-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800'
                                }`}
                            >
                                <Plus className="h-3 w-3" />
                                {creatorAdditionalContext.trim() ? 'Context added' : 'Context'}
                            </button>
                        </div>
                    )}

                    {/* Optional Additional Context inside Creator Box */}
                    {isCreatorMode && showExtraContext && (
                        <div className="mb-2">
                            <textarea
                                rows={2}
                                maxLength={5000}
                                value={creatorAdditionalContext}
                                onChange={(e) => onCreatorAdditionalContextChange?.(e.target.value)}
                                placeholder="Optional additional context (campaign details, event date, audience notes)..."
                                className="w-full resize-none rounded-lg border border-stone-200/80 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:border-violet-400 focus:outline-none focus:ring-0"
                            />
                        </div>
                    )}

                    <textarea
                        ref={textareaRef}
                        rows={1}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={activeMode.placeholder}
                        disabled={effectiveDisabled}
                        className="max-h-44 w-full resize-none border-0 bg-transparent px-1 py-1 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:ring-0 focus:outline-none"
                    />

                    {/* Bottom Toolbar inside Composer (Antigravity-style Mode Selector + Send) */}
                    <div className="mt-1.5 flex items-center justify-between gap-2 pt-1">
                        <div ref={menuRef} className="relative">
                            {onModeChange && (
                                <>
                                    <button
                                        type="button"
                                        disabled={isStreaming}
                                        onClick={() => setModeMenuOpen((open) => !open)}
                                        aria-haspopup="listbox"
                                        aria-expanded={modeMenuOpen}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-stone-200/90 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                                    >
                                        <ActiveIcon className={`h-3.5 w-3.5 ${activeMode.accent}`} />
                                        <span>{activeMode.shortLabel}</span>
                                        <ChevronDown
                                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                                                modeMenuOpen ? 'rotate-180' : ''
                                            }`}
                                        />
                                    </button>

                                    {modeMenuOpen && (
                                        <div
                                            role="listbox"
                                            className="absolute bottom-full left-0 z-40 mb-2 w-72 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 shadow-xl"
                                        >
                                            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                                Switch Mode
                                            </div>
                                            {AI_MODES.map((item) => {
                                                const ItemIcon = item.Icon;
                                                const selected = item.id === activeMode.id;
                                                return (
                                                    <button
                                                        key={item.id}
                                                        type="button"
                                                        role="option"
                                                        aria-selected={selected}
                                                        onClick={() => {
                                                            onModeChange(item.id);
                                                            setModeMenuOpen(false);
                                                        }}
                                                        className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                                                            selected
                                                                ? 'bg-blue-50/90 dark:bg-blue-500/15 text-slate-900 dark:text-white'
                                                                : 'text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                                                        }`}
                                                    >
                                                        <div className={`mt-0.5 shrink-0 ${item.accent}`}>
                                                            <ItemIcon className="h-4 w-4" />
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                                                                <span>{item.label}</span>
                                                                {selected && (
                                                                    <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                                                )}
                                                            </div>
                                                            <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                                                                {item.description}
                                                            </p>
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {isStreaming ? (
                            isCreatorMode ? (
                                <span className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-violet-700 px-3 text-xs font-medium text-white opacity-90">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    <span className="hidden sm:inline">Creating...</span>
                                </span>
                            ) : (
                                <button
                                    type="button"
                                    onClick={onStop}
                                    title="Stop generating"
                                    aria-label="Stop generating"
                                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-medium text-white hover:bg-rose-500 transition-colors"
                                >
                                    <Square className="h-3.5 w-3.5 fill-current" />
                                    <span className="hidden sm:inline">Stop</span>
                                </button>
                            )
                        ) : (
                            <button
                                type="button"
                                onClick={onSubmit}
                                disabled={effectiveDisabled || !value.trim() || overLimit}
                                title={isCreatorMode ? 'Generate 3 variations' : 'Send message'}
                                aria-label={isCreatorMode ? 'Generate 3 variations' : 'Send message'}
                                className={`inline-flex h-8 shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                                    isCreatorMode
                                        ? 'gap-1.5 bg-violet-700 px-3 text-xs font-medium hover:bg-violet-800'
                                        : 'w-8 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500'
                                }`}
                            >
                                {isCreatorMode ? (
                                    <>
                                        <WandSparkles className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">Create 3</span>
                                    </>
                                ) : (
                                    <ArrowUp className="h-4 w-4" />
                                )}
                            </button>
                        )}
                    </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
                    <span>
                        {mode === 'documents'
                            ? 'Only searches approved, authorized AI-indexed files.'
                            : isCreatorMode
                                ? 'Generates 3 distinct Burmese brand variations. Click Edit on any variation to refine.'
                                : 'Press Enter to send, Shift+Enter for a new line.'}
                    </span>
                    {nearLimit && (
                        <span className={overLimit ? 'text-rose-500 font-medium' : ''}>
                            {value.length.toLocaleString()} / {effectiveMaxLength.toLocaleString()}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}
