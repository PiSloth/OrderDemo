import React from 'react';
import { Building2, Globe, Shield } from 'lucide-react';

const USER_COLORS = [
    'bg-blue-600 text-white',
    'bg-emerald-600 text-white',
    'bg-indigo-600 text-white',
    'bg-amber-600 text-white',
    'bg-rose-600 text-white',
    'bg-teal-600 text-white',
    'bg-violet-600 text-white',
];

function colorForKey(key) {
    let hash = 0;
    const str = String(key || '');
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) | 0;
    }
    return USER_COLORS[Math.abs(hash) % USER_COLORS.length];
}

export default function SharedAvatarStack({ avatars = [], maxVisible = 3 }) {
    if (!Array.isArray(avatars) || avatars.length === 0) {
        return null;
    }

    const visible = avatars.slice(0, maxVisible);
    const overflow = avatars.length - visible.length;

    return (
        <div className="inline-flex items-center -space-x-1.5 shrink-0" title={avatars.map((a) => a.name).join(', ')}>
            {visible.map((av) => {
                if (av.type === 'company') {
                    return (
                        <span
                            key={av.key}
                            title={av.name}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300 ring-2 ring-white dark:ring-slate-900"
                        >
                            <Globe className="h-3 w-3" />
                        </span>
                    );
                }

                if (av.type === 'department') {
                    return (
                        <span
                            key={av.key}
                            title={av.name}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300 ring-2 ring-white dark:ring-slate-900"
                        >
                            <Building2 className="h-3 w-3" />
                        </span>
                    );
                }

                if (av.type === 'role') {
                    return (
                        <span
                            key={av.key}
                            title={av.name}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/25 dark:text-amber-300 ring-2 ring-white dark:ring-slate-900"
                        >
                            <Shield className="h-3 w-3" />
                        </span>
                    );
                }

                if (av.photo_url) {
                    return (
                        <img
                            key={av.key}
                            src={av.photo_url}
                            alt={av.name}
                            title={av.name}
                            className="h-5 w-5 rounded-full object-cover ring-2 ring-white dark:ring-slate-900"
                        />
                    );
                }

                return (
                    <span
                        key={av.key}
                        title={av.name}
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold ring-2 ring-white dark:ring-slate-900 ${colorForKey(av.key)}`}
                    >
                        {av.initials || '?'}
                    </span>
                );
            })}

            {overflow > 0 && (
                <span
                    title={`${overflow} more`}
                    className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-stone-200 dark:bg-slate-700 px-1 text-[9px] font-semibold text-slate-700 dark:text-slate-200 ring-2 ring-white dark:ring-slate-900"
                >
                    +{overflow}
                </span>
            )}
        </div>
    );
}
