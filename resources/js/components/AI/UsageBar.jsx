import React, { useState } from 'react';
import { BarChart3, Coins, Cpu, X } from 'lucide-react';

function formatTokens(count) {
    const num = Number(count || 0);
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
    return num.toLocaleString();
}

function formatCost(amount, currency = 'USD', pricingAvailable = false) {
    if (!pricingAvailable || amount === null || amount === undefined) {
        return null;
    }
    const num = Number(amount);
    if (Number.isNaN(num)) return null;
    const prefix = currency === 'USD' ? '$' : `${currency} `;
    if (num > 0 && num < 0.0001) {
        return `< ${prefix}0.0001`;
    }
    return `${prefix}${num.toFixed(4)}`;
}

export default function UsageBar({ conversationUsage, userUsage, onRefreshUserUsage }) {
    const [showAccountModal, setShowAccountModal] = useState(false);

    const convIn = conversationUsage?.input_tokens ?? 0;
    const convOut = conversationUsage?.output_tokens ?? 0;
    const convCached = conversationUsage?.cached_tokens ?? 0;
    const convCostText = formatCost(
        conversationUsage?.estimated_cost,
        conversationUsage?.currency,
        conversationUsage?.pricing_available
    );

    const handleOpenSummary = () => {
        setShowAccountModal((prev) => {
            const next = !prev;
            if (next && onRefreshUserUsage) {
                onRefreshUserUsage();
            }
            return next;
        });
    };

    return (
        <div className="relative flex items-center gap-2">
            <div
                className="hidden sm:flex items-center gap-2.5 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300"
                title="Current conversation token usage"
            >
                <span className="inline-flex items-center gap-1">
                    <Cpu className="h-3.5 w-3.5 text-slate-400" />
                    <span className="text-slate-400">In:</span>
                    <strong className="font-medium text-slate-700 dark:text-slate-200">
                        {formatTokens(convIn)}
                    </strong>
                </span>
                <span className="text-stone-300 dark:text-slate-700">|</span>
                <span className="inline-flex items-center gap-1">
                    <span className="text-slate-400">Out:</span>
                    <strong className="font-medium text-slate-700 dark:text-slate-200">
                        {formatTokens(convOut)}
                    </strong>
                </span>
                {convCached > 0 && (
                    <>
                        <span className="text-stone-300 dark:text-slate-700">|</span>
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <span>Cached:</span>
                            <strong className="font-medium">{formatTokens(convCached)}</strong>
                        </span>
                    </>
                )}
                {convCostText !== null && (
                    <>
                        <span className="text-stone-300 dark:text-slate-700">|</span>
                        <span className="inline-flex items-center gap-1">
                            <Coins className="h-3.5 w-3.5 text-amber-500" />
                            <strong className="font-medium text-slate-700 dark:text-slate-200">
                                {convCostText}
                            </strong>
                        </span>
                    </>
                )}
            </div>

            <button
                type="button"
                onClick={handleOpenSummary}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                title="View your 30-day AI usage"
            >
                <BarChart3 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span className="hidden md:inline">Usage</span>
            </button>

            {showAccountModal && (
                <>
                    <div
                        className="fixed inset-0 z-30"
                        onClick={() => setShowAccountModal(false)}
                    />
                    <div className="absolute right-0 top-full mt-2 z-40 w-80 rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-4 text-xs">
                        <div className="flex items-center justify-between mb-3">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    AI Usage Summary
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Last {userUsage?.period_days ?? 30} days
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowAccountModal(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 mb-3">
                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/60 p-2.5">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">Input Tokens</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {formatTokens(userUsage?.input_tokens)}
                                </div>
                            </div>
                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/60 p-2.5">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">Output Tokens</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {formatTokens(userUsage?.output_tokens)}
                                </div>
                            </div>
                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/60 p-2.5">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">Requests</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {userUsage?.succeeded_requests ?? 0}
                                    {userUsage?.failed_requests > 0 && (
                                        <span className="ml-1 text-[11px] font-normal text-rose-500">
                                            ({userUsage.failed_requests} failed)
                                        </span>
                                    )}
                                </div>
                            </div>
                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/60 p-2.5">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">Est. Cost</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {formatCost(
                                        userUsage?.estimated_cost,
                                        userUsage?.currency,
                                        userUsage?.pricing_available
                                    ) ?? 'Unavailable'}
                                </div>
                            </div>
                        </div>

                        {Array.isArray(userUsage?.by_model) && userUsage.by_model.length > 0 && (
                            <div className="border-t border-stone-200 dark:border-slate-800 pt-2.5">
                                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                                    By Model
                                </div>
                                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                                    {userUsage.by_model.map((item) => {
                                        const cost = formatCost(
                                            item.estimated_cost,
                                            item.currency,
                                            item.pricing_available
                                        );
                                        return (
                                            <div
                                                key={item.model}
                                                className="flex items-center justify-between text-[11px]"
                                            >
                                                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                                                    {item.model}
                                                </span>
                                                <span className="shrink-0 text-slate-500 dark:text-slate-400 ml-2">
                                                    {formatTokens(item.total_tokens)} tok
                                                    {cost ? ` · ${cost}` : ''}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
