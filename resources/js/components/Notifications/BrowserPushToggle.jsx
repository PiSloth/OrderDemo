import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { BellRing, BellOff, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { AppButton } from '../UI/AppButton';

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

export default function BrowserPushToggle() {
    const [supported, setSupported] = useState(true);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [configured, setConfigured] = useState(false);
    const [vapidPublicKey, setVapidPublicKey] = useState('');
    const [subscribed, setSubscribed] = useState(false);
    const [permission, setPermission] = useState('default');
    const [feedback, setFeedback] = useState(null);

    const loadStatus = useCallback(async () => {
        const isSupported =
            typeof window !== 'undefined' &&
            'serviceWorker' in navigator &&
            'PushManager' in window &&
            'Notification' in window;

        setSupported(isSupported);
        if (!isSupported) {
            setLoading(false);
            return;
        }

        setPermission(Notification.permission);

        try {
            const res = await axios.get('/notifications/push/status');
            setConfigured(Boolean(res.data?.configured));
            setVapidPublicKey(res.data?.vapid_public_key || '');

            const reg = await navigator.serviceWorker.getRegistration('/sw.js');
            const existingSub = reg ? await reg.pushManager.getSubscription() : null;
            setSubscribed(Boolean(existingSub && res.data?.subscribed));
        } catch {
            // keep defaults
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadStatus();
    }, [loadStatus]);

    const handleEnable = async () => {
        if (!configured || !vapidPublicKey) {
            setFeedback({ type: 'error', text: 'Server VAPID keys are not configured.' });
            return;
        }

        setBusy(true);
        setFeedback(null);

        try {
            const perm = await Notification.requestPermission();
            setPermission(perm);

            if (perm !== 'granted') {
                setFeedback({
                    type: 'error',
                    text: 'Browser notification permission was denied. Please allow notifications in browser site settings.',
                });
                return;
            }

            const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
            await navigator.serviceWorker.ready;

            let subscription = await registration.pushManager.getSubscription();
            if (!subscription) {
                subscription = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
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

            setSubscribed(true);
            setFeedback({
                type: 'success',
                text: 'Browser alerts enabled! You will receive stuck order alerts Mon–Sat at 9:15 AM, 11:00 AM, 2:00 PM & 4:00 PM even when logged out.',
            });
        } catch (err) {
            setFeedback({
                type: 'error',
                text: err?.response?.data?.message || err?.message || 'Failed to enable browser alerts.',
            });
        } finally {
            setBusy(false);
        }
    };

    const handleTest = async () => {
        setBusy(true);
        setFeedback(null);

        try {
            const res = await axios.post('/notifications/push/test');
            setFeedback({
                type: 'success',
                text: res.data?.message || 'Test notification sent.',
            });
        } catch (err) {
            setFeedback({
                type: 'error',
                text: err?.response?.data?.message || 'Failed to send test notification.',
            });
        } finally {
            setBusy(false);
        }
    };

    if (loading) {
        return null;
    }

    return (
        <div className="rounded-2xl border border-stone-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                    <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                            subscribed
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                        }`}
                    >
                        {subscribed ? <BellRing className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                Scheduled Browser Alerts
                            </h3>
                            <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    subscribed
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                            >
                                {subscribed ? 'Active' : 'Off'}
                            </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Sends browser alerts for stuck orders (&gt; 24h) at{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                                9:15 AM, 11:00 AM, 2:00 PM &amp; 4:00 PM
                            </strong>{' '}
                            (Mon–Sat, excluding Sunday) — even when logged out or tab is closed.
                        </p>
                    </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {!supported ? (
                        <span className="text-xs text-amber-600 dark:text-amber-400">
                            Browser push requires HTTPS or localhost.
                        </span>
                    ) : permission === 'denied' ? (
                        <span className="text-xs text-rose-600 dark:text-rose-400">
                            Blocked in browser settings
                        </span>
                    ) : subscribed ? (
                        <AppButton variant="secondary" size="sm" onClick={handleTest} disabled={busy}>
                            <Send className="h-3.5 w-3.5" />
                            <span>Send Test</span>
                        </AppButton>
                    ) : (
                        <AppButton variant="primary" size="sm" onClick={handleEnable} disabled={busy || !configured}>
                            <BellRing className="h-3.5 w-3.5" />
                            <span>{busy ? 'Enabling...' : 'Enable Browser Alerts'}</span>
                        </AppButton>
                    )}
                </div>
            </div>

            {feedback && (
                <div
                    className={`mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                        feedback.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                    }`}
                >
                    {feedback.type === 'success' ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                        <AlertCircle className="h-4 w-4 shrink-0" />
                    )}
                    <span>{feedback.text}</span>
                </div>
            )}
        </div>
    );
}
