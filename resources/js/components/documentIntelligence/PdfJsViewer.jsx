import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
    ChevronLeft,
    ChevronRight,
    FileText,
    Loader2,
    Maximize2,
    Minimize2,
    Printer,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import DriveWatermarkOverlay from './DriveWatermarkOverlay';

export default function PdfJsViewer({
    documentUuid,
    title = 'PDF Document',
    fullPage = false,
    canPrint = true,
    canCopy = true,
    watermarkText = '',
}) {
    const canvasRef = useRef(null);
    const pdfDocRef = useRef(null);
    const renderTaskRef = useRef(null);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [numPages, setNumPages] = useState(0);
    const [pageNum, setPageNum] = useState(1);
    const [scale, setScale] = useState(1.25);
    const [fullscreen, setFullscreen] = useState(false);

    useEffect(() => {
        let cancelled = false;

        async function loadPdf() {
            setLoading(true);
            setError('');
            try {
                const [pdfjsLib, res] = await Promise.all([
                    import('pdfjs-dist'),
                    axios.get(`/api/v1/di/documents/${documentUuid}/preview?raw=1`, {
                        responseType: 'arraybuffer',
                    }),
                ]);

                if (cancelled) return;

                pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';

                const loadingTask = pdfjsLib.getDocument({
                    data: new Uint8Array(res.data),
                });
                const pdf = await loadingTask.promise;

                if (cancelled) {
                    pdf.destroy();
                    return;
                }

                pdfDocRef.current = pdf;
                setNumPages(pdf.numPages);
                setPageNum(1);
            } catch (err) {
                if (!cancelled) {
                    setError(err?.response?.data?.message || 'Unable to render PDF preview.');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        loadPdf();

        return () => {
            cancelled = true;
            if (renderTaskRef.current) {
                try {
                    renderTaskRef.current.cancel();
                } catch {}
            }
            if (pdfDocRef.current) {
                try {
                    pdfDocRef.current.destroy();
                } catch {}
                pdfDocRef.current = null;
            }
        };
    }, [documentUuid]);

    useEffect(() => {
        let cancelled = false;

        async function renderPage() {
            const pdf = pdfDocRef.current;
            const canvas = canvasRef.current;
            if (!pdf || !canvas || pageNum < 1 || pageNum > pdf.numPages) return;

            if (renderTaskRef.current) {
                try {
                    renderTaskRef.current.cancel();
                } catch {}
            }

            try {
                const page = await pdf.getPage(pageNum);
                if (cancelled) return;

                const dpr = window.devicePixelRatio || 1;
                const viewport = page.getViewport({ scale });
                const ctx = canvas.getContext('2d');

                canvas.width = Math.floor(viewport.width * dpr);
                canvas.height = Math.floor(viewport.height * dpr);
                canvas.style.width = `${Math.floor(viewport.width)}px`;
                canvas.style.height = `${Math.floor(viewport.height)}px`;

                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

                const task = page.render({ canvasContext: ctx, viewport });
                renderTaskRef.current = task;
                await task.promise;

                // Burn diagonal watermark directly onto the PDF canvas so DOM removal cannot strip it
                if (watermarkText) {
                    ctx.save();
                    ctx.globalAlpha = 0.14;
                    ctx.fillStyle = '#0f172a';
                    ctx.font = 'bold 16px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    const stepX = Math.max(260, viewport.width / 2);
                    const stepY = Math.max(180, viewport.height / 4);
                    for (let y = 80; y < viewport.height + 120; y += stepY) {
                        for (let x = 60; x < viewport.width + 120; x += stepX) {
                            ctx.save();
                            ctx.translate(x, y);
                            ctx.rotate(-0.42);
                            ctx.fillText(watermarkText, 0, 0);
                            ctx.restore();
                        }
                    }
                    ctx.restore();
                }
            } catch (err) {
                if (err?.name !== 'RenderingCancelledException' && !cancelled) {
                    setError('Failed to render PDF page.');
                }
            }
        }

        renderPage();

        return () => {
            cancelled = true;
        };
    }, [pageNum, scale, numPages, watermarkText]);

    return (
        <div
            className={
                fullscreen
                    ? 'fixed inset-0 z-[260] flex flex-col bg-slate-900/95 p-3'
                    : fullPage
                      ? 'flex flex-1 min-w-0 min-h-0 h-full flex-col bg-slate-100 dark:bg-slate-950 overflow-hidden'
                      : 'rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col'
            }
        >
            {/* PDF.js Toolbar */}
            <div className={`shrink-0 px-4 py-2 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${fullPage ? '' : 'rounded-t-xl'}`}>
                <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 text-rose-600 shrink-0" />
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                        {title}
                    </span>
                    <span className="rounded bg-rose-50 dark:bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                        PDF.js
                    </span>
                </div>

                <div className="flex items-center gap-1.5">
                    {numPages > 0 && (
                        <div className="flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 px-1.5 py-0.5">
                            <button
                                type="button"
                                disabled={pageNum <= 1}
                                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                                className="p-0.5 text-slate-600 dark:text-slate-300 disabled:opacity-30 hover:text-blue-600"
                                title="Previous page"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                            <span className="px-1.5 text-[11px] tabular-nums">
                                {pageNum} / {numPages}
                            </span>
                            <button
                                type="button"
                                disabled={pageNum >= numPages}
                                onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                                className="p-0.5 text-slate-600 dark:text-slate-300 disabled:opacity-30 hover:text-blue-600"
                                title="Next page"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </button>
                        </div>
                    )}

                    <div className="flex items-center gap-0.5 rounded-lg border border-stone-200 dark:border-slate-700 px-1 py-0.5">
                        <button
                            type="button"
                            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.2).toFixed(2))))}
                            className="p-1 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                            title="Zoom out"
                        >
                            <ZoomOut className="h-3.5 w-3.5" />
                        </button>
                        <span className="px-1 text-[11px] tabular-nums">{Math.round(scale * 100)}%</span>
                        <button
                            type="button"
                            onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.2).toFixed(2))))}
                            className="p-1 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                            title="Zoom in"
                        >
                            <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                    </div>

                    {canPrint && (
                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                            title="Print PDF"
                        >
                            <Printer className="h-3.5 w-3.5" />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setFullscreen((v) => !v)}
                        className="rounded-lg border border-stone-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                        title={fullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
                    >
                        {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    </button>
                </div>
            </div>

            {/* Canvas Viewport */}
            <div
                onCopy={!canCopy ? (e) => e.preventDefault() : undefined}
                onContextMenu={!canCopy ? (e) => e.preventDefault() : undefined}
                className={`overflow-auto bg-slate-100 dark:bg-slate-950 flex justify-center p-4 ${
                    !canCopy ? 'select-none ' : ''
                }${
                    fullscreen ? 'flex-1 rounded-b-xl' : fullPage ? 'flex-1 min-h-0' : 'h-[620px]'
                }`}
            >
                {loading ? (
                    <div className="flex items-center justify-center text-xs text-slate-400">
                        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Rendering PDF with PDF.js...
                    </div>
                ) : error ? (
                    <div className="flex items-center justify-center text-xs text-rose-500">{error}</div>
                ) : (
                    <canvas
                        ref={canvasRef}
                        className="shadow-md bg-white rounded-sm max-w-none self-start"
                    />
                )}
            </div>
            <DriveWatermarkOverlay enabled={Boolean(watermarkText)} text={watermarkText} />
        </div>
    );
}
