import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

const EMPTY_MXFILE =
    '<mxfile host="STT Drive"><diagram id="page-1" name="Diagram"><mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';

export default function DrawioEditor({
    documentUuid,
    version = 1,
    editable = false,
    onStateChange,
    onVersionSaved,
}) {
    const iframeRef = useRef(null);
    const xmlRef = useRef(EMPTY_MXFILE);
    const savingRef = useRef(false);
    const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
    const [errorMessage, setErrorMessage] = useState('');
    const [reloadCounter, setReloadCounter] = useState(0);

    const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

    const iframeSrc = (() => {
        const params = new URLSearchParams({
            embed: '1',
            proto: 'json',
            spin: '1',
            libraries: '1',
            saveAndExit: '0',
            noExitBtn: '1',
            ui: isDark ? 'dark' : 'atlas',
        });
        if (!editable) {
            params.set('chrome', '0');
            params.set('noSaveBtn', '1');
        }
        return `https://embed.diagrams.net/?${params.toString()}`;
    })();

    useEffect(() => {
        let cancelled = false;
        setStatus('loading');
        setErrorMessage('');
        onStateChange?.('loading');

        axios
            .get(`/api/v1/di/documents/${documentUuid}/preview`, {
                params: { raw: 1, version, t: Date.now() },
                responseType: 'text',
            })
            .then((res) => {
                if (cancelled) return;
                const rawXml = typeof res.data === 'string' && res.data.trim().startsWith('<')
                    ? res.data
                    : EMPTY_MXFILE;
                xmlRef.current = rawXml;
                // If iframe already sent init before fetch finished, push load immediately
                if (iframeRef.current?.contentWindow) {
                    iframeRef.current.contentWindow.postMessage(
                        JSON.stringify({
                            action: 'load',
                            xml: rawXml,
                            autosave: 0,
                        }),
                        '*'
                    );
                }
            })
            .catch((err) => {
                if (cancelled) return;
                setErrorMessage(err?.response?.data?.message || 'Unable to load diagram file.');
                setStatus('error');
                onStateChange?.('error');
            });

        return () => {
            cancelled = true;
        };
    }, [documentUuid, version, editable, reloadCounter]);

    useEffect(() => {
        const handleMessage = async (event) => {
            if (!event.origin || !event.origin.includes('diagrams.net')) return;
            if (!event.data || typeof event.data !== 'string') return;

            let msg;
            try {
                msg = JSON.parse(event.data);
            } catch {
                return;
            }

            const win = iframeRef.current?.contentWindow;
            if (!win) return;

            if (msg.event === 'init') {
                win.postMessage(
                    JSON.stringify({
                        action: 'load',
                        xml: xmlRef.current || EMPTY_MXFILE,
                        autosave: 0,
                    }),
                    '*'
                );
                setStatus('ready');
                onStateChange?.('saved');
                return;
            }

            if (msg.event === 'load') {
                setStatus('ready');
                onStateChange?.('saved');
                return;
            }

            if (msg.event === 'autosave' || msg.event === 'change') {
                if (editable) {
                    onStateChange?.('dirty');
                }
                return;
            }

            if (msg.event === 'save') {
                if (!editable) {
                    toast.error('Diagram is in View Only mode.');
                    return;
                }
                if (savingRef.current) return;
                savingRef.current = true;
                onStateChange?.('saving');
                win.postMessage(JSON.stringify({ action: 'spinner', show: true, message: 'Saving diagram...' }), '*');

                try {
                    const res = await axios.post(`/api/v1/di/documents/${documentUuid}/save-edited-version`, {
                        mode: 'diagram',
                        diagram_xml: msg.xml,
                        change_notes: 'Edited in Diagram Editor',
                    });
                    xmlRef.current = msg.xml;
                    const updated = res.data?.data;
                    const nextVer = res.data?.version;
                    win.postMessage(JSON.stringify({ action: 'spinner', show: false }), '*');
                    win.postMessage(
                        JSON.stringify({
                            action: 'status',
                            message: nextVer ? `Saved as v${nextVer}` : 'Saved',
                            modified: false,
                        }),
                        '*'
                    );
                    onStateChange?.('saved');
                    toast.success(nextVer ? `Diagram saved as v${nextVer}.` : 'Diagram saved.');
                    if (updated) {
                        onVersionSaved?.(updated);
                    }
                } catch (err) {
                    const errMsg = err?.response?.data?.message || 'Failed to save diagram.';
                    win.postMessage(JSON.stringify({ action: 'spinner', show: false }), '*');
                    win.postMessage(JSON.stringify({ action: 'status', message: errMsg, modified: true }), '*');
                    onStateChange?.('error');
                    toast.error(errMsg);
                } finally {
                    savingRef.current = false;
                }
            }
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [documentUuid, editable, onStateChange, onVersionSaved]);

    return (
        <div className="relative flex-1 w-full h-full min-h-0 bg-stone-100 dark:bg-slate-950">
            {status === 'loading' && (
                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-50/90 dark:bg-slate-950/90">
                    <Loader2 className="h-8 w-8 animate-spin text-violet-600 dark:text-violet-400" />
                    <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        Loading Diagram Editor…
                    </div>
                </div>
            )}

            {status === 'error' && (
                <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-stone-50/95 dark:bg-slate-950/95">
                    <div className="max-w-md w-full rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-6 shadow-sm">
                        <div className="flex items-start gap-3">
                            <div className="rounded-xl bg-amber-100 dark:bg-amber-900/40 p-2.5 text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Diagram could not be loaded
                                </h3>
                                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 break-words">
                                    {errorMessage}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setReloadCounter((n) => n + 1)}
                                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
                                >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    Retry
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <iframe
                key={`${editable ? 'edit' : 'view'}-${reloadCounter}`}
                ref={iframeRef}
                src={iframeSrc}
                title="Diagram Editor"
                className="w-full h-full border-0"
                allow="clipboard-read; clipboard-write"
            />
        </div>
    );
}
