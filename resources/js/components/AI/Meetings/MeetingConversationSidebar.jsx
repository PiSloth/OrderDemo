import React from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Loader2,
    Mic,
    Plus,
    Search,
    Trash2,
    X,
} from 'lucide-react';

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

function formatDurationCompact(seconds) {
    const total = Math.max(0, Number(seconds || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function StatusDot({ recording }) {
    if (recording.status !== 'finalized') {
        return <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" title={`Session ${recording.status}`} />;
    }
    if (recording.transcription_status === 'processing' || recording.transcription_status === 'queued') {
        return <Loader2 className="h-3 w-3 shrink-0 animate-spin text-blue-500" title="Transcribing" />;
    }
    if (recording.transcription_status === 'completed') {
        return <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" title="Transcribed" />;
    }
    if (recording.transcription_status === 'failed') {
        return <AlertTriangle className="h-3 w-3 shrink-0 text-rose-500" title="Transcription failed" />;
    }
    return null;
}

export default function MeetingConversationSidebar({
    recordings = [],
    activeUuid = null,
    searchQuery = '',
    onSearchChange,
    loading = false,
    loadingMore = false,
    hasMore = false,
    recoverableSessions = [],
    onRecoverSession,
    onDiscardLocal,
    onSelect,
    onNewMeeting,
    onDelete,
    onLoadMore,
    mobileOpen = false,
    onCloseMobile,
    disableSwitch = false,
}) {
    const content = (
        <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-stone-200/80 dark:border-slate-800">
            {/* Sidebar Header */}
            <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b border-stone-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white">
                        <Mic className="h-4 w-4" />
                    </div>
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        Meeting Recorder
                    </span>
                </div>
                {mobileOpen && (
                    <button
                        type="button"
                        onClick={onCloseMobile}
                        className="inline-flex md:hidden rounded-lg p-1.5 text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
                        aria-label="Close recordings sidebar"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            {/* New Meeting + Search */}
            <div className="p-3 space-y-2">
                <button
                    type="button"
                    disabled={disableSwitch}
                    onClick={() => {
                        onNewMeeting?.();
                        onCloseMobile?.();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors"
                >
                    <Plus className="h-4 w-4" />
                    <span>New meeting</span>
                </button>

                <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange?.(e.target.value)}
                        placeholder="Search meetings..."
                        className="w-full rounded-lg border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950 py-1.5 pl-8 pr-7 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:ring-0"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => onSearchChange?.('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                            <X className="h-3 w-3" />
                        </button>
                    )}
                </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1">
                {recoverableSessions.length > 0 && (
                    <div className="mx-1 mb-2 rounded-xl border border-amber-200 bg-amber-50/90 p-2 text-[11px] dark:border-amber-500/30 dark:bg-amber-500/10 space-y-1.5">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>Interrupted ({recoverableSessions.length})</span>
                        </div>
                        {recoverableSessions.map((session) => (
                            <div key={session.recordingUuid} className="rounded-lg bg-white/90 dark:bg-slate-900 p-1.5 space-y-1">
                                <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                                    {session.title || 'Untitled Meeting'}
                                </p>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onRecoverSession?.(session.recordingUuid);
                                            onCloseMobile?.();
                                        }}
                                        className="rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-amber-700"
                                    >
                                        Resume upload
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onDiscardLocal?.(session.recordingUuid)}
                                        className="text-[10px] text-slate-500 hover:text-rose-600"
                                    >
                                        Discard
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {loading && recordings.length === 0 ? (
                    <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        Loading recordings...
                    </div>
                ) : recordings.length === 0 ? (
                    <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        <Mic className="h-6 w-6 mx-auto mb-2 opacity-40" />
                        No recorded meetings yet. Press Record below to start.
                    </div>
                ) : (
                    <>
                        {recordings.map((rec) => {
                            const isActive = rec.uuid === activeUuid;
                            return (
                                <div
                                    key={rec.uuid}
                                    onClick={() => {
                                        if (disableSwitch && !isActive) return;
                                        onSelect?.(rec.uuid);
                                        onCloseMobile?.();
                                    }}
                                    className={`group flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm transition-colors ${
                                        disableSwitch && !isActive ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                                    } ${
                                        isActive
                                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                            : 'text-slate-700 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                                    }`}
                                >
                                    <Mic
                                        className={`h-4 w-4 shrink-0 ${
                                            isActive
                                                ? 'text-blue-600 dark:text-blue-400'
                                                : 'text-slate-400 dark:text-slate-500'
                                        }`}
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="truncate font-medium text-[13px] flex-1">
                                                {rec.title || 'Untitled Meeting'}
                                            </span>
                                            <StatusDot recording={rec} />
                                        </div>
                                        <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                                            <span>{formatDurationCompact(rec.duration_seconds)}</span>
                                            <span>·</span>
                                            <span>{formatRelativeTime(rec.updated_at || rec.created_at)}</span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={disableSwitch && isActive}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onDelete?.(rec);
                                        }}
                                        title="Delete recording"
                                        aria-label="Delete recording"
                                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-opacity disabled:opacity-30"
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
                                {loadingMore ? 'Loading...' : 'Load older meetings'}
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
