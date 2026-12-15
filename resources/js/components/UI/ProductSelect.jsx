import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Check, ChevronDown, Loader2, Package, Search, X } from 'lucide-react';
import { cn } from '../../lib/cn';

function useAnchoredDropdown(
    open,
    triggerRef,
    popupRef,
    onClose,
    minWidth = 280,
    maxHeight = 320,
    onEscape = onClose
) {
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
        const openUp = spaceBelow < Math.min(maxHeight, 260) && rectTop > spaceBelow;
        const width = Math.min(Math.max(rectWidth, minWidth), Math.max(240, vw - 16));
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
                onEscape();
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
    }, [open, updatePosition, triggerRef, popupRef, onClose, onEscape]);

    return coords;
}

export function SearchableFilterSelect({
    label,
    value,
    options = [],
    isOpen,
    onToggle,
    onSelect,
    align = 'left',
    portal = false,
}) {
    const [search, setSearch] = useState('');
    const containerRef = useRef(null);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);

    const closePortal = useCallback(() => onToggle(false), [onToggle]);
    const portalCoords = useAnchoredDropdown(
        portal && isOpen,
        triggerRef,
        popupRef,
        closePortal,
        180,
        240
    );

    useEffect(() => {
        if (!isOpen) {
            setSearch('');
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || portal) return;
        const handleOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                onToggle(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [isOpen, portal, onToggle]);

    const filteredOptions = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => String(opt).toLowerCase().includes(q));
    }, [options, search]);

    const showAllOption = !search.trim() || 'all'.includes(search.trim().toLowerCase());

    const dropdownPanel = (
        <div
            ref={portal ? popupRef : undefined}
            role="listbox"
            style={portal ? portalCoords : undefined}
            className={cn(
                'rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5',
                !portal &&
                    cn(
                        'absolute top-full mt-1 z-30 min-w-[150px] w-full',
                        align === 'right' ? 'right-0' : 'left-0'
                    )
            )}
        >
            <div className="relative mb-1.5">
                <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                    type="text"
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            if (filteredOptions.length > 0) {
                                onSelect(filteredOptions[0]);
                                onToggle(false);
                            }
                        }
                    }}
                    placeholder={`Search ${label.toLowerCase()}...`}
                    className="w-full h-7 pl-6 pr-2 text-[11px] rounded-md border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
            </div>
            <div className="max-h-40 overflow-y-auto space-y-0.5">
                {showAllOption && (
                    <button
                        type="button"
                        onClick={() => {
                            onSelect('');
                            onToggle(false);
                        }}
                        className={cn(
                            'w-full flex items-center justify-between gap-1.5 px-2 py-1 text-left text-[11px] rounded-md transition',
                            !value
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                        )}
                    >
                        <span className="truncate">All</span>
                        {!value && <Check className="w-3 h-3 shrink-0" />}
                    </button>
                )}
                {filteredOptions.map((opt) => {
                    const active = value === opt;
                    return (
                        <button
                            key={opt}
                            type="button"
                            onClick={() => {
                                onSelect(opt);
                                onToggle(false);
                            }}
                            className={cn(
                                'w-full flex items-center justify-between gap-1.5 px-2 py-1 text-left text-[11px] rounded-md transition',
                                active
                                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                            )}
                        >
                            <span className="truncate">{opt}</span>
                            {active && <Check className="w-3 h-3 shrink-0" />}
                        </button>
                    );
                })}
                {!showAllOption && filteredOptions.length === 0 && (
                    <div className="py-2 text-center text-[11px] text-slate-400">
                        No matches
                    </div>
                )}
            </div>
        </div>
    );

    return (
        <div ref={containerRef} className="relative">
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-0.5 px-0.5">
                {label}
            </label>
            <button
                ref={triggerRef}
                type="button"
                aria-label={`Filter by ${label}`}
                aria-expanded={isOpen}
                onClick={() => onToggle(!isOpen)}
                className={cn(
                    'w-full h-7 px-1.5 text-[11px] rounded-lg border flex items-center justify-between gap-1 text-left transition focus:outline-none focus:ring-2 focus:ring-indigo-500/30',
                    value
                        ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : 'border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                )}
            >
                <span className="truncate">{value || 'All'}</span>
                <span className="flex items-center gap-0.5 shrink-0">
                    {value && (
                        <span
                            role="button"
                            tabIndex={-1}
                            title={`Clear ${label}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                onSelect('');
                                onToggle(false);
                            }}
                            className="p-0.5 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-500"
                        >
                            <X className="w-2.5 h-2.5" />
                        </span>
                    )}
                    <ChevronDown
                        className={cn(
                            'w-3 h-3 text-slate-400 transition-transform duration-150',
                            isOpen && 'rotate-180'
                        )}
                    />
                </span>
            </button>

            {isOpen &&
                (portal
                    ? portalCoords && typeof document !== 'undefined'
                        ? createPortal(dropdownPanel, document.body)
                        : null
                    : dropdownPanel)}
        </div>
    );
}

function deriveFilterOptions(products = []) {
    const goldSet = new Set();
    const itemSet = new Set();
    const lengthSet = new Set();

    products.forEach((p) => {
        if (p?.gold_type) goldSet.add(String(p.gold_type));
        if (p?.item_name) itemSet.add(String(p.item_name));
        if (p?.length) lengthSet.add(String(p.length));
    });

    const sortAlpha = (set) => Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    return {
        gold_types: sortAlpha(goldSet),
        item_names: sortAlpha(itemSet),
        lengths: sortAlpha(lengthSet),
    };
}

/**
 * Reusable searchable Product Selector.
 * Supports client-side filtering + live `/order/products/search` remote search,
 * Gold Type / Item Name / Length filters, and optional clearable state.
 */
export function ProductSelect({
    initialProducts = [],
    initialFilterOptions = null,
    value = '',
    selectedProduct = null,
    onChange,
    placeholder = 'Pick Product (Odoo Ref)...',
    clearable = true,
    showFilters = true,
    className = '',
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [goldType, setGoldType] = useState('');
    const [itemName, setItemName] = useState('');
    const [length, setLength] = useState('');
    const [openFilter, setOpenFilter] = useState(null);
    const [remoteResults, setRemoteResults] = useState(null);
    const [remoteFilters, setRemoteFilters] = useState(null);
    const [searching, setSearching] = useState(false);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);

    const hasActiveFilter = Boolean(goldType || itemName || length);
    const close = useCallback(() => {
        setOpen(false);
        setOpenFilter(null);
    }, []);
    const handleEscape = useCallback(() => {
        setOpenFilter((current) => {
            if (current !== null) return null;
            setOpen(false);
            return null;
        });
    }, []);
    const coords = useAnchoredDropdown(
        open,
        triggerRef,
        popupRef,
        close,
        showFilters ? 420 : 300,
        showFilters ? 420 : 320,
        handleEscape
    );

    const clearFilters = useCallback(() => {
        setGoldType('');
        setItemName('');
        setLength('');
        setOpenFilter(null);
    }, []);

    useEffect(() => {
        if (!open) {
            setOpenFilter(null);
        }
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const trimmed = query.trim();
        const needsFilterFetch = showFilters && !initialFilterOptions && remoteFilters === null;

        if (!trimmed && !hasActiveFilter && initialProducts.length > 0 && !needsFilterFetch) {
            setRemoteResults(null);
            if (initialFilterOptions) {
                setRemoteFilters(null);
            }
            return;
        }

        let cancelled = false;
        const delay = trimmed ? 200 : 0;
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const params = {};
                if (trimmed) params.q = trimmed;
                if (goldType) params.gold_type = goldType;
                if (itemName) params.item_name = itemName;
                if (length) params.length = length;
                if (showFilters) params.include_filters = 1;

                const res = await axios.get('/order/products/search', { params });
                if (cancelled) return;
                setRemoteResults(res.data?.products || []);
                if (res.data?.filters) {
                    setRemoteFilters(res.data.filters);
                }
            } catch {
                // fallback to client filter
            } finally {
                if (!cancelled) {
                    setSearching(false);
                }
            }
        }, delay);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [query, goldType, itemName, length, hasActiveFilter, open, showFilters, initialProducts.length, initialFilterOptions, remoteFilters === null]);

    const resolvedFilterOptions = useMemo(() => {
        if (remoteFilters) return remoteFilters;
        if (initialFilterOptions) return initialFilterOptions;
        return deriveFilterOptions(initialProducts);
    }, [remoteFilters, initialFilterOptions, initialProducts]);

    const options = useMemo(() => {
        if (remoteResults !== null) return remoteResults;
        const q = query.trim().toLowerCase();
        return initialProducts
            .filter((p) => {
                if (goldType && String(p.gold_type || '') !== goldType) return false;
                if (itemName && String(p.item_name || '') !== itemName) return false;
                if (length && String(p.length || '') !== length) return false;
                if (!q) return true;
                return (
                    String(p.length || '').toLowerCase().includes(q) ||
                    String(p.odoo_reference || '').toLowerCase().includes(q) ||
                    String(p.product_name || '').toLowerCase().includes(q) ||
                    String(p.item_name || '').toLowerCase().includes(q) ||
                    String(p.gold_type || '').toLowerCase().includes(q)
                );
            })
            .slice(0, 60);
    }, [initialProducts, remoteResults, query, goldType, itemName, length]);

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
                                  placeholder="Search length, Odoo ref, item name or product..."
                                  className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                              />
                              {searching && (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                              )}
                          </div>

                          {showFilters && (
                              <div className="mb-2 space-y-1.5">
                                  <div className="grid grid-cols-3 gap-1.5">
                                      <SearchableFilterSelect
                                          label="Gold Type"
                                          value={goldType}
                                          options={resolvedFilterOptions.gold_types || []}
                                          isOpen={openFilter === 'gold_type'}
                                          onToggle={(next) => setOpenFilter(next ? 'gold_type' : null)}
                                          onSelect={setGoldType}
                                          align="left"
                                      />
                                      <SearchableFilterSelect
                                          label="Item Name"
                                          value={itemName}
                                          options={resolvedFilterOptions.item_names || []}
                                          isOpen={openFilter === 'item_name'}
                                          onToggle={(next) => setOpenFilter(next ? 'item_name' : null)}
                                          onSelect={setItemName}
                                          align="left"
                                      />
                                      <SearchableFilterSelect
                                          label="Length"
                                          value={length}
                                          options={resolvedFilterOptions.lengths || []}
                                          isOpen={openFilter === 'length'}
                                          onToggle={(next) => setOpenFilter(next ? 'length' : null)}
                                          onSelect={setLength}
                                          align="right"
                                      />
                                  </div>
                                  {hasActiveFilter && (
                                      <div className="flex items-center justify-between gap-2 px-0.5">
                                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium truncate">
                                              {[
                                                  goldType && `Gold: ${goldType}`,
                                                  itemName && `Item: ${itemName}`,
                                                  length && `Length: ${length}`,
                                              ]
                                                  .filter(Boolean)
                                                  .join(' · ')}
                                          </span>
                                          <button
                                              type="button"
                                              onClick={clearFilters}
                                              className="shrink-0 text-[10px] font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition"
                                          >
                                              Clear filters
                                          </button>
                                      </div>
                                  )}
                              </div>
                          )}

                          <div className="max-h-60 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
                              {clearable && (
                                  <button
                                      type="button"
                                      onClick={() => {
                                          onChange?.(null);
                                          setOpen(false);
                                          setQuery('');
                                          clearFilters();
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
                                              clearFilters();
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
                                              {(p.gold_type || p.item_name) && (
                                                  <div className="text-[10px] text-slate-500 truncate">
                                                      {[p.gold_type, p.item_name].filter(Boolean).join(' · ')}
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
