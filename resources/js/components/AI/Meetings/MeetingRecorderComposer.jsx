import React from 'react';
import {
    AlertTriangle,
    Loader2,
    Mic,
    MicOff,
    MonitorSpeaker,
    Pause,
    Play,
    RefreshCw,
    Square,
    WifiOff,
} from 'lucide-react';

function formatDuration(seconds) {
    const total = Math.max(0, Number(seconds || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n <= 0) return '0 B';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function MiniLevelBars({ level = 0, active = false, paused = false }) {
    const bars = 12;
    const activeCount = paused || !active ? 0 : Math.min(bars, Math.round(Math.max(0, Math.min(1, level)) * bars));
    return (
        <div className="flex h-3.5 items-end gap-[2px]" aria-label="Audio input level">
            {Array.from({ length: bars }).map((_, idx) => (
                <span
                    key={idx}
                    className={`w-[3px] rounded-full transition-all duration-75 ${
                        idx < activeCount
                            ? idx >= bars - 2
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            : 'bg-stone-200 dark:bg-slate-700'
                    }`}
                    style={{ height: `${35 + ((idx % 4) * 18)}%` }}
                />
            ))}
        </div>
    );
}

export default function MeetingRecorderComposer({
    recorder,
    activeRecording = null,
    draftTitle = '',
    onDraftTitleChange,
    transcriptionModel = 'gemini-3.5-flash-lite',
    onStart,
}) {
    const isActive = ['recording', 'paused'].includes(recorder.recordingStatus);
    const isBusy = ['creating', 'stopping', 'finalizing'].includes(recorder.recordingStatus);
    const isInterrupted = recorder.recordingStatus === 'interrupted';
    const isContinuing = Boolean(activeRecording?.uuid);

    const micConnected = ['ready', 'active'].includes(recorder.micStatus);
    const micError = ['denied', 'disconnected', 'error'].includes(recorder.micStatus);
    const systemConnected = ['ready', 'active'].includes(recorder.systemStatus);

    const handleMicChange = async (e) => {
        const nextDeviceId = e.target.value;
        recorder.setSelectedMicId(nextDeviceId);
        if (micConnected || isActive) {
            await recorder.connectMicrophone(nextDeviceId);
        }
    };

    const handleRecordClick = () => {
        if (onStart) {
            onStart();
        } else {
            recorder.startRecording({
                meetingTitle: draftTitle,
                existingRecordingUuid: activeRecording?.uuid || null,
            });
        }
    };

    return (
        <div className="shrink-0 border-t border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 px-3 sm:px-6 py-2.5">
            <div className="mx-auto max-w-3xl space-y-1.5">
                {recorder.errorMessage && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{recorder.errorMessage}</span>
                    </div>
                )}

                <div
                    className={`rounded-2xl border bg-white dark:bg-slate-900 px-3.5 py-2.5 shadow-sm transition-colors ${
                        recorder.recordingStatus === 'recording'
                            ? 'border-red-400/80 dark:border-red-500/60 ring-1 ring-red-500/15'
                            : recorder.recordingStatus === 'paused'
                                ? 'border-amber-400/80 dark:border-amber-500/60'
                                : 'border-stone-200/90 dark:border-slate-800'
                    }`}
                >
                    {/* Top Compact Strip: Title OR Live Recording Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100 dark:border-slate-800">
                        {isContinuing ? (
                            <div className="flex min-w-0 items-center gap-2 text-xs">
                                <span
                                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                        recorder.recordingStatus === 'recording'
                                            ? 'bg-red-500 animate-pulse'
                                            : recorder.recordingStatus === 'paused'
                                                ? 'bg-amber-500'
                                                : 'bg-emerald-500'
                                    }`}
                                />
                                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                                    {recorder.recordingStatus === 'recording'
                                        ? 'Recording into:'
                                        : recorder.recordingStatus === 'paused'
                                            ? 'Paused:'
                                            : isBusy
                                                ? 'Saving to:'
                                                : 'Continue recording in:'}{' '}
                                    <span className="text-slate-900 dark:text-white">{activeRecording.title}</span>
                                </span>
                            </div>
                        ) : (
                            <input
                                type="text"
                                value={draftTitle}
                                disabled={isActive || isBusy}
                                onChange={(e) => onDraftTitleChange?.(e.target.value)}
                                placeholder="Meeting title (optional — auto-named if empty)..."
                                className="min-w-44 flex-1 border-0 bg-transparent p-0 text-sm text-slate-900 placeholder:text-slate-400 focus:ring-0 disabled:text-slate-500 dark:text-white"
                            />
                        )}

                        <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {!recorder.isOnline && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                    <WifiOff className="h-3 w-3" />
                                    Offline
                                </span>
                            )}
                            {(isActive || isBusy || isInterrupted) && (
                                <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                                    {formatDuration(recorder.durationSeconds)}
                                </span>
                            )}
                            {(isActive || isBusy || isInterrupted || recorder.pendingChunks > 0) && (
                                <span className="hidden sm:inline tabular-nums">
                                    {formatBytes(recorder.totalRecordedBytes)} · {recorder.uploadedChunks}/{recorder.totalChunks} chunks
                                    {recorder.pendingChunks > 0 ? ` (${recorder.pendingChunks} pending)` : ''}
                                </span>
                            )}
                            <MiniLevelBars
                                level={recorder.mixedLevel}
                                active={micConnected || systemConnected}
                                paused={recorder.recordingStatus === 'paused'}
                            />
                        </div>
                    </div>

                    {/* Bottom Compact Controls Row */}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {/* Mic Select Dropdown */}
                            <div
                                className={`inline-flex max-w-[210px] items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                                    micError
                                        ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
                                        : micConnected
                                            ? 'border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                                            : 'border-stone-200 bg-stone-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => recorder.connectMicrophone()}
                                    disabled={isBusy}
                                    title={micConnected ? 'Reconnect microphone' : 'Connect microphone'}
                                    className="shrink-0"
                                >
                                    {micError ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                                </button>
                                <select
                                    value={recorder.selectedMicId || ''}
                                    onChange={handleMicChange}
                                    disabled={isBusy}
                                    aria-label="Select microphone"
                                    className="w-full truncate border-0 bg-transparent py-0 pl-0 pr-5 text-[11px] font-medium focus:ring-0"
                                >
                                    {recorder.audioInputDevices.length === 0 ? (
                                        <option value="">Default Microphone</option>
                                    ) : (
                                        recorder.audioInputDevices.map((mic) => (
                                            <option key={mic.deviceId || mic.label} value={mic.deviceId}>
                                                {mic.label}
                                            </option>
                                        ))
                                    )}
                                </select>
                            </div>

                            {/* Tab / System Audio Toggle Pill */}
                            <button
                                type="button"
                                onClick={recorder.connectSystemAudio}
                                disabled={isBusy || !recorder.capabilities.hasDisplayMedia}
                                title='Select Google Meet tab and check "Also share tab audio". Video is never recorded.'
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                                    systemConnected
                                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300'
                                        : 'border-stone-200 bg-stone-50 text-slate-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                }`}
                            >
                                <MonitorSpeaker className="h-3.5 w-3.5 shrink-0" />
                                <span className="hidden sm:inline">
                                    {systemConnected ? 'Tab Audio On' : 'Tab Audio'}
                                </span>
                            </button>

                            <span className="hidden lg:inline text-[10px] text-slate-400 pl-1">
                                {transcriptionModel} · No translation
                            </span>
                        </div>

                        {/* Right Action Controls */}
                        <div className="flex items-center gap-1.5">
                            {isInterrupted ? (
                                <button
                                    type="button"
                                    onClick={recorder.retryPendingUploadsAndFinalize}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                                >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    Resume Upload
                                </button>
                            ) : isBusy ? (
                                <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    {recorder.recordingStatus === 'stopping'
                                        ? 'Stopping...'
                                        : recorder.recordingStatus === 'finalizing'
                                            ? 'Finalizing...'
                                            : 'Starting...'}
                                </span>
                            ) : !isActive ? (
                                <button
                                    type="button"
                                    onClick={handleRecordClick}
                                    disabled={!recorder.capabilities.supported}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50 transition-colors"
                                >
                                    <Mic className="h-3.5 w-3.5" />
                                    {isContinuing ? 'Continue' : 'Record'}
                                </button>
                            ) : (
                                <>
                                    {recorder.recordingStatus === 'recording' ? (
                                        <button
                                            type="button"
                                            onClick={recorder.pauseRecording}
                                            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"
                                        >
                                            <Pause className="h-3.5 w-3.5" />
                                            Pause
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={recorder.resumeRecording}
                                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
                                        >
                                            <Play className="h-3.5 w-3.5" />
                                            Resume
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={recorder.stopRecording}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200"
                                    >
                                        <Square className="h-3 w-3" />
                                        Stop
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
