import React from 'react';
import { Head } from '@inertiajs/react';
import { Menu } from 'lucide-react';
import AppAsideBar from '../components/navigation/AppAsideBar';
import { cn } from '../lib/cn';

/**
 * Mini_POS-aligned AppLayout for OrderDemo:
 * - Sticky frosted App Bar header (title/subtitle left, filters & actions right)
 * - Optional subHeader (e.g. Active Filter Chips bar)
 * - Main content container (fullWidth or max-w-7xl)
 * - Optional sticky footer (summary totals + pagination)
 */
export function AppLayout({
    title,
    header,
    actions,
    subHeader,
    footer,
    fullWidth = false,
    children,
    className,
}) {
    const containerWidth = fullWidth ? 'w-full' : 'mx-auto w-full max-w-7xl';

    const handleMobileMenuToggle = () => {
        window.dispatchEvent(new CustomEvent('toggle-main-aside'));
    };

    return (
        <div
            style={{ minHeight: '100dvh' }}
            className="flex min-h-screen flex-col bg-[#FAF8F5] dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:pl-[84px]"
        >
            {title ? <Head title={title} /> : null}

            <AppAsideBar showMobileFloatingTrigger={false} />

            {(header || actions || subHeader) && (
                <header className="sticky top-0 z-[180] border-b border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 backdrop-blur">
                    {(header || actions) && (
                        <div
                            className={cn(
                                containerWidth,
                                'flex flex-nowrap items-center justify-between gap-2 sm:gap-3 px-3 py-2.5 sm:px-6 sm:py-3.5 lg:px-8'
                            )}
                        >
                            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                                <button
                                    type="button"
                                    onClick={handleMobileMenuToggle}
                                    aria-label="Open navigation menu"
                                    className="inline-flex lg:hidden shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-slate-800"
                                >
                                    <Menu className="h-4 w-4" />
                                </button>
                                <div className="min-w-0 flex-1">{header}</div>
                            </div>

                            {actions ? (
                                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                                    {actions}
                                </div>
                            ) : null}
                        </div>
                    )}

                    {subHeader ? (
                        <div className="bg-[#FAF8F5]/90 dark:bg-slate-950/90">
                            <div className={cn(containerWidth, 'px-4 py-2 sm:px-6 lg:px-8')}>
                                {subHeader}
                            </div>
                        </div>
                    ) : null}
                </header>
            )}

            <main
                style={{ flex: '1 0 auto' }}
                className={cn(
                    containerWidth,
                    'flex-1 px-4 py-5 sm:px-6 lg:px-8',
                    footer && 'pb-20',
                    className
                )}
            >
                {children}
            </main>

            {footer ? (
                <footer className="fixed bottom-0 left-0 right-0 lg:left-[84px] z-[160] border-t border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 backdrop-blur">
                    <div className={cn(containerWidth, 'px-4 py-3 sm:px-6 lg:px-8')}>
                        {footer}
                    </div>
                </footer>
            ) : null}
        </div>
    );
}

export default AppLayout;
