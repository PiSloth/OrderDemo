import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Check, ChevronDown, Search, User as UserIcon, X } from 'lucide-react';
import { cn } from '../../lib/cn';

/**
 * Reusable searchable User Selector component.
 * Supports single-select (default) and multi-select, with optional `defaultUserIds` highlighting.
 *
 * Expected user shape:
 *   { id: number|string, name: string, email?: string, department_name?: string, position_name?: string }
 */
export function UserSelect({
    users = [],
    value = '',
    onChange,
    defaultUserIds = [],
    label = '',
    placeholder = 'Select user...',
    searchPlaceholder = 'Search by name, department, or position...',
    helperText = '',
    multiple = false,
    clearable = false,
    disabled = false,
    className = '',
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const containerRef = useRef(null);
    const searchInputRef = useRef(null);

    const defaultIdSet = useMemo(
        () => new Set((defaultUserIds || []).map((id) => String(id))),
        [defaultUserIds]
    );

    const selectedIdSet = useMemo(() => {
        if (multiple) {
            return new Set((Array.isArray(value) ? value : []).map((id) => String(id)));
        }
        return value !== '' && value !== null && value !== undefined ? new Set([String(value)]) : new Set();
    }, [value, multiple]);

    const selectedUsers = useMemo(
        () => users.filter((u) => selectedIdSet.has(String(u.id))),
        [users, selectedIdSet]
    );

    const filteredUsers = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = q
            ? users.filter((u) => {
                  const hay = [u.name, u.email, u.department_name, u.position_name]
                      .filter(Boolean)
                      .join(' ')
                      .toLowerCase();
                  return hay.includes(q);
              })
            : users;

        // Float rule-default users to the top while preserving order
        return [...list].sort((a, b) => {
            const aDef = defaultIdSet.has(String(a.id)) ? 0 : 1;
            const bDef = defaultIdSet.has(String(b.id)) ? 0 : 1;
            if (aDef !== bDef) return aDef - bDef;
            return String(a.name || '').localeCompare(String(b.name || ''));
        });
    }, [users, query, defaultIdSet]);

    useEffect(() => {
        if (!open) return;
        const onClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        window.addEventListener('keydown', onKeyDown);
        const t = setTimeout(() => searchInputRef.current?.focus(), 30);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            window.removeEventListener('keydown', onKeyDown);
            clearTimeout(t);
        };
    }, [open]);

    const handleSelect = (user) => {
        if (disabled) return;
        if (multiple) {
            const next = new Set(selectedIdSet);
            const key = String(user.id);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            onChange?.(Array.from(next).map((id) => (Number.isNaN(Number(id)) ? id : Number(id))));
        } else {
            onChange?.(user.id);
            setOpen(false);
            setQuery('');
        }
    };

    const handleClear = (e) => {
        e.stopPropagation();
        if (disabled) return;
        onChange?.(multiple ? [] : '');
    };

    const getInitials = (name) => {
        if (!name) return '?';
        return name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('');
    };

    return (
        <div ref={containerRef} className={cn('relative w-full', className)}>
            {label && (
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {label}
                </label>
            )}

            <button
                type="button"
                disabled={disabled}
                onClick={() => setOpen((prev) => !prev)}
                className={cn(
                    'w-full flex items-center justify-between gap-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-left text-xs transition',
                    'hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30',
                    disabled && 'opacity-60 cursor-not-allowed'
                )}
            >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                    {selectedUsers.length === 0 ? (
                        <>
                            <UserIcon className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="text-slate-400 truncate">{placeholder}</span>
                        </>
                    ) : multiple ? (
                        <div className="flex flex-wrap gap-1">
                            {selectedUsers.map((u) => (
                                <span
                                    key={u.id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 font-semibold text-[11px]"
                                >
                                    {u.name}
                                </span>
                            ))}
                        </div>
                    ) : (
                        <>
                            <span className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                                {getInitials(selectedUsers[0].name)}
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                                        {selectedUsers[0].name}
                                    </span>
                                    {defaultIdSet.has(String(selectedUsers[0].id)) && (
                                        <span className="px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                                            Default
                                        </span>
                                    )}
                                </div>
                                {(selectedUsers[0].position_name || selectedUsers[0].department_name) && (
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                        {[selectedUsers[0].position_name, selectedUsers[0].department_name]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    {clearable && selectedUsers.length > 0 && !disabled && (
                        <span
                            role="button"
                            tabIndex={-1}
                            onClick={handleClear}
                            className="p-0.5 rounded hover:bg-stone-100 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600"
                            title="Clear selection"
                        >
                            <X className="w-3.5 h-3.5" />
                        </span>
                    )}
                    <ChevronDown
                        className={cn(
                            'w-4 h-4 text-slate-400 transition-transform duration-200',
                            open && 'rotate-180'
                        )}
                    />
                </div>
            </button>

            {helperText && (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{helperText}</p>
            )}

            {open && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-stone-100 dark:border-slate-800">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={searchPlaceholder}
                                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            />
                        </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
                        {filteredUsers.length === 0 ? (
                            <div className="py-6 text-center text-xs text-slate-400">
                                No matching users found.
                            </div>
                        ) : (
                            filteredUsers.map((user) => {
                                const isSelected = selectedIdSet.has(String(user.id));
                                const isDefault = defaultIdSet.has(String(user.id));
                                return (
                                    <button
                                        key={user.id}
                                        type="button"
                                        onClick={() => handleSelect(user)}
                                        className={cn(
                                            'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition',
                                            isSelected
                                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-100'
                                                : 'hover:bg-stone-100/80 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                                        )}
                                    >
                                        <span className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                                            {getInitials(user.name)}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                <span className="font-semibold truncate">{user.name}</span>
                                                {isDefault && (
                                                    <span className="px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                                                        Rule Default
                                                    </span>
                                                )}
                                            </div>
                                            {(user.position_name || user.department_name || user.email) && (
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                    {[user.position_name, user.department_name]
                                                        .filter(Boolean)
                                                        .join(' · ') || user.email}
                                                </div>
                                            )}
                                        </div>
                                        {isSelected && (
                                            <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                        )}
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

export default UserSelect;
