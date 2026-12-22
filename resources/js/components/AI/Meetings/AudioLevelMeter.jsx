import React from 'react';

export default function AudioLevelMeter({ label, level = 0, active = false, muted = false, color = 'blue' }) {
    const percentage = Math.max(0, Math.min(100, Math.round(level * 100)));
    const barCount = 24;
    const activeBars = muted || !active ? 0 : Math.round((percentage / 100) * barCount);

    const activeColorClass =
        color === 'emerald'
            ? 'bg-emerald-500 dark:bg-emerald-400'
            : color === 'indigo'
                ? 'bg-indigo-500 dark:bg-indigo-400'
                : 'bg-blue-500 dark:bg-blue-400';

    return (
        <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                    {muted ? 'Paused' : active ? `${percentage}%` : 'Inactive'}
                </span>
            </div>
            <div
                className="flex h-3 items-center gap-[3px]"
                role="meter"
                aria-label={`${label} audio level`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percentage}
            >
                {Array.from({ length: barCount }).map((_, idx) => {
                    const lit = idx < activeBars;
                    const isPeak = lit && idx >= barCount - 3;
                    return (
                        <span
                            key={idx}
                            className={`h-full flex-1 rounded-sm transition-colors duration-75 ${
                                lit
                                    ? isPeak
                                        ? 'bg-amber-500 dark:bg-amber-400'
                                        : activeColorClass
                                    : 'bg-stone-200 dark:bg-slate-800'
                            }`}
                        />
                    );
                })}
            </div>
        </div>
    );
}
