import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { ChevronDown, Package, Search, X } from 'lucide-react';
import { cn } from '../../lib/cn';

function useAnchoredDropdown(open, triggerRef, popupRef, onClose, minWidth = 280, maxHeight = 320) {
    const [coords, setCoords] = useState(null);

    const updatePosition = useCallback(() => {
        if (!triggerRef.current) return;
        const zoom = parseFloat(window.getComputedStyle(document.documentElement).zoom) || 1;
        const rect = triggerRef.current.getBoundingClientRect();

        const rectLeft = rect.left / zoom;
        const rectTop = rect.top / zoom;
        const rectBottom = rect.bottom / zoom;
        const rectWidth = rect.width / zoom;
        const vw = window.innerWidth / zoom;
        const vh = window.innerHeight / zoom;

        const spaceBelow = vh - rectBottom;
        const openUp = spaceBelow < Math.min(maxHeight, 240) && rectTop > spaceBelow;
        const width = Math.max(rectWidth, minWidth);
        const left = Math.min(rectLeft, Math.max(8, vw - width - 8));

        setCoords({
            position: 'fixed',
            left,
            width,
            top: openUp ? undefined : rectBottom + 4,
            bottom: openUp ? vh - rectTop + 4 : undefined,
            zIndex: 1500,
        });
    }, [triggerRef, minWidth, maxHeight]);

    useEffect(() => {
        if (!open) return;
        updatePosition();

        const handleOutside = (e) => {
            if (triggerRef.current?.contains(e.target) || popupRef.current?.contains(e.target)) {
                return;
            }
            onClose();
        };
        const handleKey = (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
            }
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKey, true);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKey, true);
        };
    }, [open, updatePosition, triggerRef, popupRef, onClose]);

    return coords;
}

/**
 * Reusable searchable Product Selector (matches AddOrder's ProductPicker).
 * Supports client-side filtering + live `/order/products/search` remote search + optional clearable state.
 */
export function ProductSelect({
    initialProducts = [],
    value = '',
    selectedProduct = null,
    onChange,
    placeholder = 'Pick Product (Odoo Ref)...',
    clearable = true,
    className = '',
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [remoteResults, setRemoteResults] = useState(null);
    const [searching, setSearching] = useState(false);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);

    const close = useCallback(() => setOpen(false), []);
    const coords = useAnchoredDropdown(open, triggerRef, popupRef, close, 300, 320);

    useEffect(() => {
        if (!open) return;
        const trimmed = query.trim();
        if (!trimmed && initialProducts.length > 0) {
            setRemoteResults(null);
            return;
        }
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const res = await axios.get('/order/products/search', { params: { q: trimmed } });
                setRemoteResults(res.data?.products || []);
            } catch {
                // fallback to client filter
            } finally {
                setSearching(false);
            }
        }, trimmed ? 200 : 0);
        return () => clearTimeout(timer);
    }, [query, open, initialProducts.length]);

    const options = useMemo(() => {
        if (remoteResults !== null) return remoteResults;
        const q = query.trim().toLowerCase();
        if (!q) return initialProducts.slice(0, 60);
        return initialProducts
            .filter(
                (p) =>
                    String(p.length || '').toLowerCase().includes(q) ||
                    String(p.odoo_reference || '').toLowerCase().includes(q) ||
                    String(p.product_name || '').toLowerCase().includes(q)
            )
            .slice(0, 60);
    }, [initialProducts, remoteResults, query]);

    const selected =
        selectedProduct ||
        initialProducts.find((p) => String(p.id) === String(value)) ||
        (remoteResults || []).find((p) => String(p.id) === String(value)) ||
        null;

    return (
        <div className={cn('w-full', className)}>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="w-full h-9 flex items-center justify-between gap-2 px-2.5 text-xs rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-left hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 transition"
            >
                <span className="flex items-center gap-2 min-w-0 flex-1 truncate">
                    {selected?.image_path ? (
                        <img
                            src={`/storage/${selected.image_path}`}
                            alt=""
                            className="w-6 h-6 rounded object-cover shrink-0 border border-stone-200"
                        />
                    ) : (
                        <Package className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    {selected ? (
                        <span className="truncate font-medium text-slate-900 dark:text-white">
                            {selected.length && (
                                <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                    {selected.length}
                                </span>
                            )}
                            {selected.odoo_reference && (
                                <span className="text-indigo-600 dark:text-indigo-400 font-bold mr-1">
                                    [{selected.odoo_reference}]
                                </span>
                            )}
                            {selected.product_name}
                        </span>
                    ) : (
                        <span className="text-slate-400 truncate">{placeholder}</span>
                    )}
                </span>

                <span className="flex items-center gap-1 shrink-0">
                    {clearable && selected && (
                        <span
                            role="button"
                            tabIndex={-1}
                            onClick={(e) => {
                                e.stopPropagation();
                                onChange?.(null);
                            }}
                            title="Clear linked product"
                            className="p-0.5 rounded hover:bg-stone-100 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600"
                        >
                            <X className="w-3.5 h-3.5" />
                        </span>
                    )}
                    <ChevronDown
                        className={cn(
                            'w-3.5 h-3.5 text-slate-400 transition-transform duration-150',
                            open && 'rotate-180'
                        )}
                    />
                </span>
            </button>

            {open && coords && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          ref={popupRef}
                          style={coords}
                          className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-2"
                      >
                          <div className="relative mb-2">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                  type="text"
                                  autoFocus
                                  value={query}
                                  onChange={(e) => setQuery(e.target.value)}
                                  placeholder="Search length, Odoo ref or product name..."
                                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                              />
                          </div>

                          <div className="max-h-60 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
                              {clearable && (
                                  <button
                                      type="button"
                                      onClick={() => {
                                          onChange?.(null);
                                          setOpen(false);
                                          setQuery('');
                                      }}
                                      className="w-full flex items-center gap-2 p-2 text-left text-xs text-slate-500 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-lg"
                                  >
                                      <X className="w-3.5 h-3.5 text-slate-400" />
                                      <span>Any / Unlinked</span>
                                  </button>
                              )}

                              {searching && (
                                  <div className="py-3 text-center text-xs text-slate-400">Searching...</div>
                              )}

                              {!searching && options.length === 0 && (
                                  <div className="py-4 text-center text-xs text-slate-400">No matching products</div>
                              )}

                              {!searching &&
                                  options.map((p) => (
                                      <button
                                          key={p.id}
                                          type="button"
                                          onClick={() => {
                                              onChange?.(p);
                                              setOpen(false);
                                              setQuery('');
                                          }}
                                          className="w-full flex items-center gap-2.5 p-2 text-left text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg transition"
                                      >
                                          {p.image_path ? (
                                              <img
                                                  src={`/storage/${p.image_path}`}
                                                  alt=""
                                                  className="w-8 h-8 rounded-lg object-cover border border-stone-200 shrink-0"
                                              />
                                          ) : (
                                              <div className="w-8 h-8 rounded-lg bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                                  <Package className="w-4 h-4" />
                                              </div>
                                          )}
                                          <div className="min-w-0 flex-1">
                                              <div className="font-semibold text-slate-900 dark:text-white truncate">
                                                  {p.length && (
                                                      <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                                          {p.length}
                                                      </span>
                                                  )}
                                                  {p.odoo_reference && (
                                                      <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                          [{p.odoo_reference}]
                                                      </span>
                                                  )}
                                                  {p.product_name}
                                              </div>
                                              {(p.category || p.gold_type) && (
                                                  <div className="text-[10px] text-slate-500 truncate">
                                                      {[p.category, p.gold_type].filter(Boolean).join(' · ')}
                                                  </div>
                                              )}
                                          </div>
                                      </button>
                                  ))}
                          </div>
                      </div>,
                      document.body
                  )
                : null}
        </div>
    );
}

export function ProductDetailCombobox({
    options = [],
    value = '',
    onChange,
    placeholder = 'Select or add detail...',
    className = '',
}) {
    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);

    const trimmed = String(value || '').trim();
    const exists = options.some((o) => String(o).toLowerCase() === trimmed.toLowerCase());
    const filtered = options.filter(
        (o) => !trimmed || String(o).toLowerCase().includes(trimmed.toLowerCase())
    );
    const shouldShow = open && (filtered.length > 0 || (trimmed !== '' && !exists));

    const close = useCallback(() => setOpen(false), []);
    const coords = useAnchoredDropdown(shouldShow, triggerRef, popupRef, close, 220, 220);

    return (
        <div className={cn('min-w-[160px]', className)}>
            <input
                ref={triggerRef}
                type="text"
                value={value}
                onFocus={() => setOpen(true)}
                onChange={(e) => {
                    onChange(e.target.value);
                    setOpen(true);
                }}
                placeholder={placeholder}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />

            {shouldShow && coords && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          ref={popupRef}
                          style={coords}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl max-h-48 overflow-y-auto p-1"
                      >
                          {filtered.map((opt, i) => (
                              <button
                                  key={i}
                                  type="button"
                                  onMouseDown={(e) => {
                                      e.preventDefault();
                                      onChange(opt);
                                      setOpen(false);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 text-xs rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-800 dark:text-slate-200"
                              >
                                  {opt}
                              </button>
                          ))}
                          {trimmed !== '' && !exists && (
                              <button
                                  type="button"
                                  onMouseDown={(e) => {
                                      e.preventDefault();
                                      onChange(trimmed);
                                      setOpen(false);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                              >
                                  + Add &ldquo;{trimmed}&rdquo;
                              </button>
                          )}
                      </div>,
                      document.body
                  )
                : null}
        </div>
    );
}

export default ProductSelect;
