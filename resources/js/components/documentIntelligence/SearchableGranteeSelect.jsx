import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export default function SearchableGranteeSelect({
    options = [],
    value,
    onChange,
    placeholder = 'Select...',
    searchPlaceholder = 'Search name or email...',
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const rootRef = useRef(null);
    const inputRef = useRef(null);

    const selected = useMemo(
        () => options.find((opt) => Number(opt.id) === Number(value)) || null,
        [options, value]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => {
            const name = String(opt.name || '').toLowerCase();
            const email = String(opt.email || '').toLowerCase();
            return name.includes(q) || email.includes(q);
        });
    }, [options, query]);

    useEffect(() => {
        if (!open) return;
        const onClickOutside = (e) => {
            if (rootRef.current && !rootRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        window.addEventListener('keydown', onKeyDown);
        setTimeout(() => inputRef.current?.focus(), 20);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    return (
        <div ref={rootRef} className="relative flex-1 min-w-0">
            <button
                type="button"
                onClick={() => {
                    setOpen((v) => !v);
                    setQuery('');
                }}
                className="flex w-full items-center justify-between gap-1.5 rounded border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-left text-[11px] text-slate-800 dark:text-slate-100 hover:border-blue-400 focus:border-blue-500 focus:outline-none"
            >
                <span className="truncate">
                    {selected ? (
                        <>
                            <span className="font-medium">{selected.name}</span>
                            {selected.email && (
                                <span className="text-slate-400"> ({selected.email})</span>
                            )}
                        </>
                    ) : (
                        <span className="text-slate-400">{placeholder}</span>
                    )}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>

            {open && (
                <div className="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="flex items-center gap-1.5 border-b border-stone-100 dark:border-slate-800 px-2.5 py-1.5">
                        <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <input
                            ref={inputRef}
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={searchPlaceholder}
                            className="w-full border-0 bg-transparent p-0 text-[11px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-0"
                        />
                    </div>

                    <div className="max-h-48 overflow-y-auto py-1">
                        {filtered.length === 0 ? (
                            <div className="px-3 py-2 text-[11px] text-slate-400 text-center">
                                No matches found
                            </div>
                        ) : (
                            filtered.map((opt) => {
                                const isActive = Number(opt.id) === Number(value);
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            onChange(Number(opt.id));
                                            setOpen(false);
                                            setQuery('');
                                        }}
                                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                                            isActive
                                                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200'
                                                : 'text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="truncate font-medium">{opt.name}</div>
                                            {opt.email && (
                                                <div className="truncate text-[10px] text-slate-400">{opt.email}</div>
                                            )}
                                        </div>
                                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
