import React, { useEffect, useRef } from 'react';
import { ArrowUp, Square } from 'lucide-react';

export default function ChatComposer({
    value,
    onChange,
    onSubmit,
    onStop,
    isStreaming,
    disabled,
    maxLength = 12000,
}) {
    const textareaRef = useRef(null);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }, [value]);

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
                <div className="flex items-end gap-2 rounded-2xl border border-stone-300/90 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 focus-within:border-blue-500 dark:focus-within:border-blue-500 transition-colors">
                    <textarea
                        ref={textareaRef}
                        rows={1}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Message STT AI Assistant..."
                        disabled={disabled}
                        className="max-h-44 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:ring-0 focus:outline-none"
                    />

                    {isStreaming ? (
                        <button
                            type="button"
                            onClick={onStop}
                            title="Stop generating"
                            aria-label="Stop generating"
                            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-medium text-white hover:bg-rose-500 transition-colors"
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
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                            <ArrowUp className="h-4 w-4" />
                        </button>
                    )}
                </div>

                <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
                    <span>Press Enter to send, Shift+Enter for a new line.</span>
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
