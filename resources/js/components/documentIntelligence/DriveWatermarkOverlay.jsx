import React, { useMemo } from 'react';

export default function DriveWatermarkOverlay({ text = '', enabled = false }) {
    const tiles = useMemo(() => Array.from({ length: 18 }, (_, i) => i), []);

    if (!enabled || !text) return null;

    return (
        <div
            aria-hidden="true"
            className="pointer-events-none select-none fixed inset-0 z-[120] overflow-hidden opacity-[0.11] dark:opacity-[0.14] print:opacity-20"
        >
            <div className="grid h-[140%] w-[140%] -translate-x-[15%] -translate-y-[15%] grid-cols-3 gap-12 items-center justify-items-center -rotate-[24deg]">
                {tiles.map((idx) => (
                    <div
                        key={idx}
                        className="whitespace-nowrap text-xs sm:text-sm font-semibold tracking-wider text-slate-900 dark:text-slate-100 uppercase"
                    >
                        {text}
                    </div>
                ))}
            </div>
        </div>
    );
}
