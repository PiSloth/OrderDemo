import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

/**
 * Full-screen photo evidence viewer with Zoom & 90° Rotation (for handwritten calculations).
 * Note: Uses `fixed inset-0` (no `w-screen`/`h-screen`) because the app applies `html { zoom: 0.75 }`.
 */
export default function PhotoEvidenceLightbox({
  photos = [],
  initialIndex = 0,
  open = false,
  onClose,
}) {
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (open) {
      setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1)));
      setZoom(1);
      setRotation(0);
    }
  }, [open, initialIndex, photos.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        setIndex((i) => (i - 1 + photos.length) % photos.length);
        setZoom(1);
        setRotation(0);
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        setIndex((i) => (i + 1) % photos.length);
        setZoom(1);
        setRotation(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, photos.length, onClose]);

  if (!open || !photos.length) return null;

  const current = photos[index] || photos[0];
  const src = current.url || (current.path ? `/storage/${String(current.path).replace(/^\/+/, '')}` : '');
  const name = current.original_name || current.name || `Photo ${index + 1}`;

  const goPrev = () => {
    setIndex((i) => (i - 1 + photos.length) % photos.length);
    setZoom(1);
    setRotation(0);
  };

  const goNext = () => {
    setIndex((i) => (i + 1) % photos.length);
    setZoom(1);
    setRotation(0);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo evidence viewer"
      className="fixed inset-0 z-[1500] flex flex-col bg-slate-950/92 text-white backdrop-blur-sm"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-950/80 px-4 py-2.5 sm:px-6">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-white">{name}</div>
          <div className="text-[11px] text-slate-400">
            {index + 1} / {photos.length}
            {current.size ? ` · ${Math.max(1, Math.round(current.size / 1024))} KB` : ''}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
            title="Zoom out"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setRotation(0);
            }}
            title="Reset zoom and rotation"
            className="inline-flex h-8 items-center rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold tabular-nums text-slate-200 hover:bg-white/15"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
            title="Zoom in"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Rotate 90°"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-slate-200 hover:bg-white/15"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Rotate</span>
          </button>
          {src && !src.startsWith('blob:') && (
            <a
              href={src}
              target="_blank"
              rel="noreferrer"
              title="Open original"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:bg-rose-600/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Image Stage */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-auto p-4 sm:p-8"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose?.();
        }}
      >
        {photos.length > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous photo"
            className="fixed left-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/20 bg-slate-900/80 p-2 text-white shadow-lg hover:bg-slate-800 sm:left-5"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <img
          src={src}
          alt={name}
          style={{
            transform: `scale(${zoom}) rotate(${rotation}deg)`,
            transition: 'transform 160ms ease',
            maxHeight: '78vh',
            maxWidth: '90%',
          }}
          className="rounded-lg object-contain shadow-2xl"
        />

        {photos.length > 1 && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Next photo"
            className="fixed right-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/20 bg-slate-900/80 p-2 text-white shadow-lg hover:bg-slate-800 sm:right-5"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip */}
      {photos.length > 1 && (
        <div className="flex items-center justify-center gap-2 overflow-x-auto border-t border-white/10 bg-slate-950/80 px-4 py-2.5">
          {photos.map((p, idx) => {
            const thumbSrc = p.url || (p.path ? `/storage/${String(p.path).replace(/^\/+/, '')}` : '');
            const active = idx === index;
            return (
              <button
                key={p.path || idx}
                type="button"
                onClick={() => {
                  setIndex(idx);
                  setZoom(1);
                  setRotation(0);
                }}
                className={`h-12 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                  active ? 'border-violet-400 opacity-100' : 'border-transparent opacity-55 hover:opacity-90'
                }`}
              >
                <img
                  src={thumbSrc}
                  alt={p.original_name || `Photo ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
