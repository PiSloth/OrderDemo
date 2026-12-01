import React from 'react';
import { Toaster } from 'react-hot-toast';
import { Menu } from 'lucide-react';
import AsideLayout from './AsideLayout';

export default function KpiLayout({ children, title }) {
    return (
        <AsideLayout
            title={title || 'KPI Manager'}
            hideTopNav={true}
            hideFloatingTrigger={true}
            noPadding={true}
        >
            <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex flex-col">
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
                        {title || 'KPI Manager'}
                    </span>
                </header>

                {/* Main Content Area */}
                <main className="flex-1 p-6">{children}</main>
            </div>
            <Toaster position="top-right" toastOptions={{ duration: 4000 }} />
        </AsideLayout>
    );
}
