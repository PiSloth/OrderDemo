import React, { useEffect } from 'react';
import { usePage } from '@inertiajs/react';
import toast, { Toaster } from 'react-hot-toast';
import { Menu } from 'lucide-react';
import AsideLayout from './AsideLayout';

export default function TodoLayout({ children, title }) {
    const { flash = {} } = usePage().props;

    // Auto trigger react-hot-toast on Inertia flash messages
    useEffect(() => {
        if (flash?.message) {
            toast.success(flash.message, { id: 'flash-success' });
        }
        if (flash?.error) {
            toast.error(flash.error, { id: 'flash-error' });
        }
    }, [flash]);

    return (
        <AsideLayout
            title={title || 'Todo Hub'}
            hideTopNav={true}
            hideFloatingTrigger={true}
            noPadding={true}
        >
            <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans antialiased flex flex-col">
                <Toaster position="top-right" toastOptions={{ duration: 4000 }} />

                {/* Mobile Top Header */}
                <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 lg:hidden">
                    <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent('open-main-aside'))}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        title="Open Navigation Menu"
                        aria-label="Open Navigation Menu"
                    >
                        <Menu size={16} />
                        <span>Menu</span>
                    </button>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {title || 'Todo Hub'}
                    </span>
                </header>

                {/* Main Content Area */}
                <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
                    {flash?.message && (
                        <div className="mb-6 flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs font-bold text-emerald-800 shadow-sm dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <div className="flex items-center gap-2">
                                <span>✅</span>
                                <span>{flash.message}</span>
                            </div>
                        </div>
                    )}
                    {flash?.error && (
                        <div className="mb-6 flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-xs font-bold text-rose-800 shadow-sm dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                            <div className="flex items-center gap-2">
                                <span>⚠️</span>
                                <span>{flash.error}</span>
                            </div>
                        </div>
                    )}
                    {children}
                </main>
            </div>
        </AsideLayout>
    );
}
