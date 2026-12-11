import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * Shared right-side panel for forms and detail workflows.
 */
export default function RightDrawer({
    open = false,
    onClose,
    title,
    description,
    children,
    footer,
    maxWidth = 'max-w-xl',
    closeOnEscape = true,
}) {
    const titleId = useId();
    const panelRef = useRef(null);
    const onCloseRef = useRef(onClose);
    const closeOnEscapeRef = useRef(closeOnEscape);
    onCloseRef.current = onClose;
    closeOnEscapeRef.current = closeOnEscape;

    useEffect(() => {
        if (!open || typeof document === 'undefined') return undefined;

        const previousOverflow = document.body.style.overflow;
        const previousFocus = document.activeElement;
        document.body.style.overflow = 'hidden';

        const focusFrame = window.requestAnimationFrame(() => panelRef.current?.focus());
        const handleKeyDown = (event) => {
            if (event.key === 'Escape' && closeOnEscapeRef.current) {
                event.stopPropagation();
                onCloseRef.current?.();
            }
        };

        window.addEventListener('keydown', handleKeyDown);

        return () => {
            window.cancelAnimationFrame(focusFrame);
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousOverflow;

            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
                previousFocus.focus();
            }
        };
    }, [open]);

    if (!open || typeof document === 'undefined') return null;

    return createPortal(
        <div className="fixed inset-0 z-[1200]">
            <button
                type="button"
                aria-label="Close drawer"
                tabIndex={-1}
                onClick={onClose}
                className="absolute inset-0 h-full w-full bg-slate-950/45 backdrop-blur-[2px] transition-opacity dark:bg-black/60"
            />

            <aside
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className={`absolute inset-y-0 right-0 flex w-full ${maxWidth} flex-col border-l border-slate-200 bg-white shadow-2xl outline-none dark:border-slate-800 dark:bg-slate-900`}
            >
                <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-6">
                    <div className="min-w-0">
                        <h2 id={titleId} className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                            {title}
                        </h2>
                        {description && (
                            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                                {description}
                            </p>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close drawer"
                        className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
                    {children}
                </div>

                {footer && (
                    <footer className="shrink-0 border-t border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
                        {footer}
                    </footer>
                )}
            </aside>
        </div>,
        document.body,
    );
}
