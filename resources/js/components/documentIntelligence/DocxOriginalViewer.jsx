import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import DriveWatermarkOverlay from './DriveWatermarkOverlay';

/**
 * Renders an uploaded .docx file in the browser with original Microsoft Word formatting
 * (pages, margins, tables, borders, shading, fonts, colors, headers/footers, embedded images)
 * using docx-preview directly from the authenticated /preview?raw=1 endpoint.
 */
export default function DocxOriginalViewer({ documentUuid, version = 1, canCopy = true, watermarkText = '' }) {
    const containerRef = useRef(null);
    const styleHostRef = useRef(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [zoom, setZoom] = useState(1);

    useEffect(() => {
        let cancelled = false;

        async function renderDocx() {
            if (!documentUuid || !containerRef.current) return;
            setLoading(true);
            setError('');

            try {
                const [{ renderAsync }, res] = await Promise.all([
                    import('docx-preview'),
                    axios.get(`/api/v1/di/documents/${documentUuid}/preview?raw=1&v=${version}`, {
                        responseType: 'arraybuffer',
                    }),
                ]);

                if (cancelled || !containerRef.current) return;

                containerRef.current.innerHTML = '';
                if (styleHostRef.current) {
                    styleHostRef.current.innerHTML = '';
                }

                await renderAsync(res.data, containerRef.current, styleHostRef.current || containerRef.current, {
                    className: 'stt-docx-preview',
                    inWrapper: true,
                    ignoreWidth: false,
                    ignoreHeight: false,
                    ignoreFonts: false,
                    breakPages: true,
                    ignoreLastRenderedPageBreak: true,
                    experimental: true,
                    trimXmlDeclaration: true,
                    useBase64URL: true,
                    renderHeaders: true,
                    renderFooters: true,
                    renderFootnotes: true,
                    renderEndnotes: true,
                });
            } catch (err) {
                if (!cancelled) {
                    setError(err?.response?.data?.message || 'Unable to render original Word document preview.');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        renderDocx();

        return () => {
            cancelled = true;
        };
    }, [documentUuid, version]);

    return (
        <div className="flex flex-1 min-w-0 min-h-0 flex-col bg-[#EDF2FA] dark:bg-slate-950 relative overflow-hidden">
            {/* Compact Zoom Toolbar */}
            <div className="shrink-0 flex items-center justify-between px-4 py-1.5 border-b border-stone-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 text-xs">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Original Word Layout Preview (.docx)
                </span>
                <div className="flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 px-1 py-0.5 bg-white dark:bg-slate-950">
                    <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
                        className="p-0.5 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                        title="Zoom out"
                    >
                        <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setZoom(1)}
                        className="px-1.5 text-[11px] tabular-nums text-slate-700 dark:text-slate-200 hover:text-blue-600"
                        title="Reset zoom to 100%"
                    >
                        {Math.round(zoom * 100)}%
                    </button>
                    <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))}
                        className="p-0.5 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                        title="Zoom in"
                    >
                        <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                </div>
            </div>

            {loading && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#EDF2FA]/85 dark:bg-slate-950/85 text-xs text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin mr-2 text-blue-600" />
                    Rendering original Word formatting...
                </div>
            )}

            {error && !loading && (
                <div className="flex flex-1 items-center justify-center p-6 text-xs text-rose-600">
                    {error}
                </div>
            )}

            {/* Scoped style host for docx-preview */}
            <div ref={styleHostRef} className="hidden" />

            {/* Full-Height Scrollable Word Pages Canvas */}
            <div
                onCopy={!canCopy ? (e) => e.preventDefault() : undefined}
                onContextMenu={!canCopy ? (e) => e.preventDefault() : undefined}
                className={`flex-1 min-h-0 overflow-auto p-4 sm:p-6 ${!canCopy ? 'select-none' : ''}`}
            >
                <div
                    style={{
                        transform: zoom !== 1 ? `scale(${zoom})` : undefined,
                        transformOrigin: 'top center',
                    }}
                    className="mx-auto w-fit transition-transform"
                >
                    <div
                        ref={containerRef}
                        className="[&_.stt-docx-preview-wrapper]:!bg-transparent [&_.stt-docx-preview-wrapper]:!p-0 [&_section.stt-docx-preview]:shadow-md [&_section.stt-docx-preview]:mb-6 [&_section.stt-docx-preview]:bg-white [&_section.stt-docx-preview]:text-slate-900"
                    />
                </div>
            </div>
            <DriveWatermarkOverlay enabled={Boolean(watermarkText)} text={watermarkText} />
        </div>
    );
}
