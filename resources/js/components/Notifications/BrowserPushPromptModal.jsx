import React, { useState, useEffect } from 'react';
import { usePage } from '@inertiajs/react';
import axios from 'axios';
import { BellRing, X, Clock, AlertCircle, CheckCircle2 } from 'lucide-react';

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

/**
 * Prompts authenticated users once per login session to enable browser push notifications
 * if they have not yet enabled them on this browser/device.
 */
export default function BrowserPushPromptModal() {
    const { props } = usePage();
    const user = props?.auth?.user;
    const notifProps = props?.notifications || {};

    const [visible, setVisible] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(false);

    const dismissKey =
        user?.id && notifProps.push_prompt_session_key
            ? `push_prompt_dismissed_${user.id}_${notifProps.push_prompt_session_key}`
            : null;

    useEffect(() => {
        let cancelled = false;

        async function checkShouldPrompt() {
            if (!user?.id || !notifProps.push_configured || !notifProps.push_vapid_public_key) {
                return;
            }

            const isSupported =
                typeof window !== 'undefined' &&
                'serviceWorker' in navigator &&
                'PushManager' in window &&
                'Notification' in window;

            if (!isSupported) {
                return;
            }

            if (dismissKey) {
                try {
                    if (sessionStorage.getItem(dismissKey) === '1') {
                        return;
                    }
                } catch {
                    // ignore storage errors
                }
            }

            try {
                const reg = await navigator.serviceWorker.getRegistration('/sw.js');
                const existingSub = reg ? await reg.pushManager.getSubscription() : null;

                // Already enabled both on this browser and on the server
                if (existingSub && notifProps.push_subscribed && Notification.permission === 'granted') {
                    return;
                }

                if (!cancelled) {
                    setVisible(true);
                }
            } catch {
                // ignore SW inspection errors
            }
        }

        checkShouldPrompt();

        return () => {
            cancelled = true;
        };
    }, [
        user?.id,
        notifProps.push_configured,
        notifProps.push_vapid_public_key,
        notifProps.push_subscribed,
        dismissKey,
    ]);

    const handleDismiss = () => {
        if (dismissKey) {
            try {
                sessionStorage.setItem(dismissKey, '1');
            } catch {
                // ignore
            }
        }
        setVisible(false);
    };

    const handleEnable = async () => {
        setBusy(true);
        setError(null);

        try {
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') {
                setError(
                    'Notifications are blocked in your browser. Please allow notifications for this site in browser settings.'
                );
                setBusy(false);
                return;
            }

            const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
            await navigator.serviceWorker.ready;

            let subscription = await registration.pushManager.getSubscription();
            if (!subscription) {
                subscription = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(notifProps.push_vapid_public_key),
                });
            }

            const json = subscription.toJSON();
            const contentEncoding = (PushManager.supportedContentEncodings || ['aesgcm'])[0] || 'aesgcm';

            await axios.post('/notifications/push/subscribe', {
                endpoint: json.endpoint,
                keys: {
                    p256dh: json.keys?.p256dh,
                    auth: json.keys?.auth,
                },
                content_encoding: contentEncoding,
            });

            setSuccess(true);
            if (dismissKey) {
                try {
                    sessionStorage.setItem(dismissKey, '1');
                } catch {
                    // ignore
                }
            }
            setTimeout(() => {
                setVisible(false);
            }, 1400);
        } catch (err) {
            setError(
                err?.response?.data?.message ||
                    err?.message ||
                    'Could not enable browser notifications.'
            );
        } finally {
            setBusy(false);
        }
    };

    if (!visible) {
        return null;
    }

    const isDenied = typeof Notification !== 'undefined' && Notification.permission === 'denied';

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="push-prompt-title"
            className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
            <div className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
                {/* Header */}
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
                            <BellRing className="h-5 w-5" />
                        </div>
                        <div>
                            <h2
                                id="push-prompt-title"
                                className="text-base font-bold text-slate-900 dark:text-white"
                            >
                                Enable Browser Notifications
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Stay updated on stuck orders needing your action
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="Close notification prompt"
                        onClick={handleDismiss}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="space-y-3 px-5 py-4 text-sm text-slate-600 dark:text-slate-300">
                    <p>
                        Turn on browser alerts to receive automatic reminders for orders stuck over{' '}
                        <strong className="text-slate-900 dark:text-white">24 hours</strong> in your
                        assigned workflow steps — even when you are logged out or the tab is closed.
                    </p>

                    <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
                        <Clock className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>
                            <strong>Schedule:</strong> 9:15 AM, 11:00 AM, 2:00 PM &amp; 4:00 PM (Mon–Sat)
                        </span>
                    </div>

                    {isDenied && !error && (
                        <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>
                                Notifications are currently blocked in your browser. Click the lock/site icon
                                in your address bar to allow Notifications, then click Enable below.
                            </span>
                        </div>
                    )}

                    {error && (
                        <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    {success && (
                        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>Browser notifications enabled!</span>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/80">
                    <button
                        type="button"
                        onClick={handleDismiss}
                        disabled={busy}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                        Remind Me Next Login
                    </button>
                    <button
                        type="button"
                        onClick={handleEnable}
                        disabled={busy || success}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60"
                    >
                        <BellRing className="h-3.5 w-3.5" />
                        <span>{busy ? 'Enabling...' : success ? 'Enabled' : 'Enable Notifications'}</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
