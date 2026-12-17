import React from 'react';
import { Loader2, MessageSquare, Plus, Sparkles, Trash2, X } from 'lucide-react';

function formatRelativeTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';

    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d ago`;
    return date.toLocaleDateString();
}

export default function ConversationSidebar({
    conversations,
    activeUuid,
    loading,
    loadingMore,
    hasMore,
    onSelect,
    onNewConversation,
    onDelete,
    onLoadMore,
    mobileOpen,
    onCloseMobile,
}) {
    const content = (
        <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-stone-200/80 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b border-stone-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                        <Sparkles className="h-4 w-4" />
                    </div>
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        STT AI Assistant
                    </span>
                </div>
                {mobileOpen && (
                    <button
                        type="button"
                        onClick={onCloseMobile}
                        className="inline-flex md:hidden rounded-lg p-1.5 text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
                        aria-label="Close conversation sidebar"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            <div className="p-3">
                <button
                    type="button"
                    onClick={() => {
                        onNewConversation();
                        onCloseMobile?.();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors"
                >
                    <Plus className="h-4 w-4" />
                    <span>New conversation</span>
                </button>
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1">
                {loading && conversations.length === 0 ? (
                    <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        Loading history...
                    </div>
                ) : conversations.length === 0 ? (
                    <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        <MessageSquare className="h-6 w-6 mx-auto mb-2 opacity-40" />
                        No conversations yet. Start a new chat below.
                    </div>
                ) : (
                    <>
                        {conversations.map((conv) => {
                            const isActive = conv.uuid === activeUuid;
                            return (
                                <div
                                    key={conv.uuid}
                                    className={`group flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm transition-colors cursor-pointer ${
                                        isActive
                                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                            : 'text-slate-700 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                                    }`}
                                    onClick={() => {
                                        onSelect(conv.uuid);
                                        onCloseMobile?.();
                                    }}
                                >
                                    <MessageSquare
                                        className={`h-4 w-4 shrink-0 ${
                                            isActive
                                                ? 'text-blue-600 dark:text-blue-400'
                                                : 'text-slate-400 dark:text-slate-500'
                                        }`}
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate font-medium text-[13px]">
                                            {conv.title || 'New conversation'}
                                        </div>
                                        <div className="truncate text-[11px] text-slate-400 dark:text-slate-500">
                                            {formatRelativeTime(conv.last_message_at || conv.created_at)}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onDelete(conv);
                                        }}
                                        title="Delete conversation"
                                        aria-label="Delete conversation"
                                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-opacity"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            );
                        })}

                        {hasMore && (
                            <button
                                type="button"
                                onClick={onLoadMore}
                                disabled={loadingMore}
                                className="w-full mt-2 rounded-lg border border-stone-200 dark:border-slate-800 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                                {loadingMore ? 'Loading...' : 'Load older conversations'}
                            </button>
                        )}
                    </>
                )}
            </div>
        </div>
    );

    return (
        <>
            {/* Desktop Sidebar */}
            <aside className="hidden md:block w-72 shrink-0 h-full">
                {content}
            </aside>

            {/* Mobile Drawer */}
            {mobileOpen && (
                <div className="fixed inset-0 z-[220] md:hidden flex">
                    <div
                        className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
                        onClick={onCloseMobile}
                    />
                    <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-xl">
                        {content}
                    </div>
                </div>
            )}
        </>
    );
}
