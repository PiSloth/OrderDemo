import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, BookOpen, Check, ChevronDown, Sparkles, Square } from 'lucide-react';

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
}) {
    const textareaRef = useRef(null);
    const menuRef = useRef(null);
    const [modeMenuOpen, setModeMenuOpen] = useState(false);

    const activeMode = AI_MODES.find((m) => m.id === mode) || AI_MODES[0];
    const ActiveIcon = activeMode.Icon;

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }, [value]);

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

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!isStreaming && !disabled && value.trim()) {
                onSubmit();
            }
        }
    };

    const nearLimit = value.length > maxLength * 0.85;
    const overLimit = value.length > maxLength;

    return (
        <div className="border-t border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 px-3 sm:px-6 py-3">
            <div className="mx-auto max-w-3xl">
                <div className="rounded-2xl border border-stone-300/90 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 pt-2.5 pb-2 focus-within:border-blue-500 dark:focus-within:border-blue-500 transition-colors shadow-xs">
                    <textarea
                        ref={textareaRef}
                        rows={1}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={activeMode.placeholder}
                        disabled={disabled}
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
                        ) : (
                            <button
                                type="button"
                                onClick={onSubmit}
                                disabled={disabled || !value.trim() || overLimit}
                                title="Send message"
                                aria-label="Send message"
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                                <ArrowUp className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
                    <span>
                        {mode === 'documents'
                            ? 'Only searches approved, authorized AI-indexed files.'
                            : 'Press Enter to send, Shift+Enter for a new line.'}
                    </span>
                    {nearLimit && (
                        <span className={overLimit ? 'text-rose-500 font-medium' : ''}>
                            {value.length.toLocaleString()} / {maxLength.toLocaleString()}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}
