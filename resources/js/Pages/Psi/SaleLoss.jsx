import React from 'react';
import { Link } from '@inertiajs/react';
import { AppLayout } from '../../Layouts/AppLayout';
import { ArrowLeft } from 'lucide-react';

export default function SaleLoss() {
    return (
        <AppLayout
            title="PSI Sale Loss"
            header={
                <div>
                    <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                        PSI Sale Loss
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        Out-of-stock sale loss tracking
                    </p>
                </div>
            }
            actions={
                <Link
                    href="/psi/mainboard"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Mainboard
                </Link>
            }
        >
            <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400 shadow-xs">
                Sale loss analytics view. See Stock-out Monthly Report on the{' '}
                <Link href="/psi/mainboard" className="text-indigo-600 dark:text-indigo-400 underline font-medium">
                    PSI Mainboard
                </Link>{' '}
                for monthly loss breakdown.
            </div>
        </AppLayout>
    );
}
