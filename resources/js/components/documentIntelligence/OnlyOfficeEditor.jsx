import React, { useEffect, useId, useRef, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

const scriptLoadPromises = new Map();

function loadOnlyOfficeScript(documentServerUrl) {
    const base = String(documentServerUrl || '').replace(/\/+$/, '');
    const src = `${base}/web-apps/apps/api/documents/api.js`;

    if (typeof window !== 'undefined' && window.DocsAPI?.DocEditor) {
        return Promise.resolve();
    }

    if (scriptLoadPromises.has(src)) {
        return scriptLoadPromises.get(src);
    }

    const promise = new Promise((resolve, reject) => {
        const existing = document.querySelector(`script[src="${src}"]`);
        if (existing) {
            if (window.DocsAPI?.DocEditor) {
                resolve();
                return;
            }
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error(`Failed to load OnlyOffice API script from ${src}`)), { once: true });
            return;
        }

        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => {
            if (window.DocsAPI?.DocEditor) {
                resolve();
            } else {
                reject(new Error('OnlyOffice API script loaded, but DocsAPI.DocEditor is unavailable.'));
            }
        };
        script.onerror = () => {
            scriptLoadPromises.delete(src);
            reject(new Error(`Unable to reach OnlyOffice server at ${base}. Please verify docs.shwetatar.com is running and accessible.`));
        };
        document.head.appendChild(script);
    });

    scriptLoadPromises.set(src, promise);
    return promise;
}

export default function OnlyOfficeEditor({
    type, // 'word' | 'sheet'
    uuid,
    onStateChange,
    onFallback,
    reloadKey = 0,
}) {
    const reactId = useId();
    const containerId = `onlyoffice-editor-${type}-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const hostRef = useRef(null);
    const editorRef = useRef(null);
    const versionRef = useRef({ revision: null, updatedAt: null });
    const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
    const [errorMessage, setErrorMessage] = useState('');

    // Disable global 0.75 html zoom while OnlyOffice is mounted so UI menus and
    // Excel Data Validation dropdown popups render at crisp 100% scale.
    useEffect(() => {
        if (typeof document === 'undefined') return undefined;
        document.documentElement.classList.add('onlyoffice-no-zoom');
        return () => {
            document.documentElement.classList.remove('onlyoffice-no-zoom');
        };
    }, []);
    const [retryCounter, setRetryCounter] = useState(0);
    const [isViewOnly, setIsViewOnly] = useState(false);
    const [justRefreshed, setJustRefreshed] = useState(false);

    useEffect(() => {
        let cancelled = false;

        const destroyCurrent = () => {
            if (editorRef.current) {
                try {
                    editorRef.current.destroyEditor();
                } catch {
                    // ignore cleanup errors
                }
                editorRef.current = null;
            }
            if (hostRef.current) {
                hostRef.current.innerHTML = '';
            }
        };

        const init = async () => {
            destroyCurrent();
            setStatus('loading');
            setErrorMessage('');
            onStateChange?.('loading');

            try {
                const res = await axios.get(`/api/v1/di/onlyoffice/${type}/${uuid}/config`);
                if (cancelled) return;

                if (!res.data?.enabled || !res.data?.config || !res.data?.documentServerUrl) {
                    onFallback?.(res.data?.reason || 'disabled');
                    return;
                }

                versionRef.current = {
                    revision: res.data?.revision ?? null,
                    updatedAt: res.data?.updated_at ?? null,
                };
                setIsViewOnly(res.data?.config?.editorConfig?.mode === 'view');

                await loadOnlyOfficeScript(res.data.documentServerUrl);
                if (cancelled) return;

                const isDark = document.documentElement.classList.contains('dark');
                const config = {
                    ...res.data.config,
                    events: {
                        onAppReady: () => {
                            if (!cancelled) {
                                setStatus('ready');
                                onStateChange?.('saved');
                            }
                        },
                        onDocumentReady: () => {
                            if (!cancelled) {
                                setStatus('ready');
                                onStateChange?.('saved');
                            }
                        },
                        onDocumentStateChange: (event) => {
                            if (!cancelled) {
                                onStateChange?.(event?.data ? 'dirty' : 'saved');
                            }
                        },
                        onError: (event) => {
                            if (!cancelled) {
                                const detail = event?.data?.errorDescription || event?.data?.message || `OnlyOffice error code ${event?.data?.errorCode ?? 'unknown'}`;
                                setErrorMessage(String(detail));
                                setStatus('error');
                                onStateChange?.('error');
                            }
                        },
                    },
                };

                // Apply UI theme only if JWT is not active (mutating a JWT-signed config would invalidate the token)
                if (!config.token && config.editorConfig?.customization) {
                    config.editorConfig.customization.uiTheme = isDark ? 'theme-dark' : 'theme-light';
                }

                const host = hostRef.current;
                if (!host) {
                    throw new Error('OnlyOffice editor container failed to mount.');
                }

                // Create an imperative inner mount node so OnlyOffice replacing it with an <iframe>
                // never conflicts with React's DOM reconciliation (prevents NotFoundError: insertBefore).
                host.innerHTML = '';
                const mountEl = document.createElement('div');
                mountEl.id = containerId;
                mountEl.style.width = '100%';
                mountEl.style.height = '100%';
                host.appendChild(mountEl);

                editorRef.current = new window.DocsAPI.DocEditor(containerId, config);
            } catch (err) {
                if (cancelled) return;
                const msg = err?.response?.data?.message || err?.message || 'Failed to initialize OnlyOffice editor.';
                setErrorMessage(msg);
                setStatus('error');
                onStateChange?.('error');
            }
        };

        init();

        return () => {
            cancelled = true;
            destroyCurrent();
        };
    }, [type, uuid, containerId, reloadKey, retryCounter]);

    // Auto-refresh View-Only sessions when an editor saves a newer version (Community Edition Live Viewer workaround)
    useEffect(() => {
        if (!isViewOnly || status !== 'ready') return undefined;

        let active = true;
        const interval = setInterval(async () => {
            if (!active || document.hidden) return;
            try {
                const res = await axios.get(`/api/v1/di/onlyoffice/${type}/${uuid}/status`);
                if (!active) return;

                const nextRev = res.data?.revision ?? null;
                const nextUpdatedAt = res.data?.updated_at ?? null;
                const prev = versionRef.current;

                if (
                    (nextRev !== null && prev.revision !== null && nextRev !== prev.revision) ||
                    (nextUpdatedAt && prev.updatedAt && nextUpdatedAt !== prev.updatedAt)
                ) {
                    setJustRefreshed(true);
                    setRetryCounter((n) => n + 1);
                    setTimeout(() => setJustRefreshed(false), 3500);
                }
            } catch {
                // ignore transient network errors
            }
        }, 6000);

        return () => {
            active = false;
            clearInterval(interval);
        };
    }, [isViewOnly, status, type, uuid]);

    return (
        <div className="relative flex-1 w-full h-full min-h-0 bg-stone-100 dark:bg-slate-950">
            {justRefreshed && (
                <div className="pointer-events-none absolute top-3 right-3 z-30 rounded-lg bg-emerald-600/95 px-3 py-1.5 text-xs font-medium text-white shadow-md">
                    Updated to latest saved version
                </div>
            )}
            {status === 'loading' && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-50/90 dark:bg-slate-950/90 backdrop-blur-xs">
                    <Loader2 className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" />
                    <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        Connecting to OnlyOffice Document Server…
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                        Opening live {type === 'sheet' ? 'spreadsheet' : 'document'} in real-time collaborative mode
                    </div>
                </div>
            )}

            {status === 'error' && (
                <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-stone-50/95 dark:bg-slate-950/95">
                    <div className="max-w-lg w-full rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-6 shadow-sm">
                        <div className="flex items-start gap-3">
                            <div className="rounded-xl bg-amber-100 dark:bg-amber-900/40 p-2.5 text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    OnlyOffice could not load this {type === 'sheet' ? 'sheet' : 'document'}
                                </h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 break-words">
                                    {errorMessage}
                                </p>
                                <div className="mt-4 flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setRetryCounter((n) => n + 1)}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
                                    >
                                        <RefreshCw className="h-3.5 w-3.5" />
                                        Retry OnlyOffice
                                    </button>
                                    {onFallback && (
                                        <button
                                            type="button"
                                            onClick={() => onFallback('manual')}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 transition-colors"
                                        >
                                            Use Built-in Fallback Editor
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <div ref={hostRef} className="w-full h-full" />
        </div>
    );
}
