import React, { useEffect, useRef, useState } from 'react';
import { Filter, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { AppButton } from './AppButton';

/**
 * Filter dropdown panel anchored directly below and right-aligned to the Filters button,
 * matching Mini_POS's AppListPage filter dropdown positioning.
 */
export function AppFilterPopover({
    activeCount = 0,
    onClearAll,
    children,
    className,
}) {
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef(null);

    useEffect(() => {
        if (!open) return;

        const handleOutside = (e) => {
            const target = e.target;
            if (target?.closest?.('[role="listbox"], [role="dialog"], [data-base-ui-focusable]')) {
                return;
            }
            if (wrapperRef.current && !wrapperRef.current.contains(target)) {
                setOpen(false);
            }
        };

        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                setOpen(false);
            }
        };

        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [open]);

    return (
        <div ref={wrapperRef} className="relative">
            <AppButton
                variant={activeCount > 0 ? 'primary' : 'outline'}
                size="sm"
                title="Filters"
                aria-label="Filters"
                iconOnlyOnMobile
                leftIcon={
                    <span className="relative inline-flex items-center">
                        <Filter className="h-3.5 w-3.5" />
                        {activeCount > 0 ? (
                            <span className="sm:hidden -top-1.5 -right-1.5 absolute h-3.5 min-w-[14px] rounded-full bg-white text-indigo-700 text-[9px] font-bold flex items-center justify-center px-0.5 leading-none">
                                {activeCount}
                            </span>
                        ) : null}
                    </span>
                }
                onClick={() => setOpen((prev) => !prev)}
            >
                Filters
                {activeCount > 0 ? (
                    <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none">
                        {activeCount}
                    </span>
                ) : null}
            </AppButton>

            {open ? (
                <div
                    className={cn(
                        'absolute right-0 top-full z-[250] mt-1.5 w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] sm:w-[460px] md:w-[620px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-xl space-y-4',
                        className
                    )}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            Filters
                        </span>
                        <div className="flex items-center gap-2.5">
                            {activeCount > 0 && onClearAll ? (
                                <button
                                    type="button"
                                    onClick={onClearAll}
                                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                    Clear all
                                </button>
                            ) : null}
                            <button
                                type="button"
                                aria-label="Close filters"
                                onClick={() => setOpen(false)}
                                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    </div>

                    <div className="grid max-h-[calc(100vh-11rem)] grid-cols-1 gap-4 overflow-y-auto pr-0.5 md:grid-cols-2">
                        {children}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

export default AppFilterPopover;
