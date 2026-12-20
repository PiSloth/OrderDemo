import React, { useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Loader2, Lock, ShieldAlert, X } from 'lucide-react';

export default function DriveReauthModal({
    open = false,
    title = 'Protected Document',
    sensitivityLabel = 'strictly_confidential',
    onVerified,
    onCancel,
}) {
    const [password, setPassword] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    if (!open) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!password) return;
        setSubmitting(true);
        setError('');
        try {
            await axios.post('/api/v1/di/governance/reauth', { password });
            setPassword('');
            toast.success('Identity verified for 15 minutes.');
            onVerified?.();
        } catch (err) {
            setError(err?.response?.data?.message || 'Password verification failed.');
        } finally {
            setSubmitting(false);
        }
    };

    const labelText = sensitivityLabel ? sensitivityLabel.replace(/_/g, ' ') : 'Protected';

    return (
        <div className="fixed inset-0 z-[320] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                            <ShieldAlert className="h-5 w-5" />
                        </div>
                        <div>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                Confirm your password
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                                {labelText} · {title}
                            </p>
                        </div>
                    </div>
                    {onCancel && (
                        <button type="button" onClick={onCancel} className="text-slate-400 hover:text-slate-700">
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    This item requires re-authentication before viewing. Enter your account password to unlock protected items for the next 15 minutes.
                </p>

                <form onSubmit={handleSubmit} className="space-y-3">
                    <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            Account Password
                        </label>
                        <input
                            type="password"
                            autoFocus
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        />
                        {error && <p className="text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                        {onCancel && (
                            <button
                                type="button"
                                onClick={onCancel}
                                className="rounded-xl border border-stone-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-50"
                            >
                                Cancel
                            </button>
                        )}
                        <button
                            type="submit"
                            disabled={submitting || !password}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                            <span>Verify &amp; Open</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
