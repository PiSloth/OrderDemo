import { useCallback, useEffect, useRef, useState } from 'react';

export default function useSegmentAudioPlayer({
    audioPlaybackSegments = [],
    segments = [],
} = {}) {
    const audioRef = useRef(null);
    const loadedUrlRef = useRef('');
    const activeBoundsRef = useRef({ audioStartMs: 0, localStartSec: 0, localEndSec: 0 });
    const monitorTimerRef = useRef(null);
    const segmentsRef = useRef(segments);
    const audioPlaybackSegmentsRef = useRef(audioPlaybackSegments);
    const activeSegmentIdRef = useRef(null);
    const activeAudioIndexRef = useRef(null);
    const continuousPlayRef = useRef(true);
    const playbackRateRef = useRef(1);
    const advanceToNextSegmentRef = useRef(() => {});
    const handleAudioEndedRef = useRef(() => {});

    const [activeSegmentId, setActiveSegmentId] = useState(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [loadingAudio, setLoadingAudio] = useState(false);
    const [currentTimeMs, setCurrentTimeMs] = useState(0);
    const [rawAudioDurationMs, setRawAudioDurationMs] = useState(0);
    const [playbackRate, setPlaybackRateState] = useState(1);
    const [continuousPlay, setContinuousPlayState] = useState(true);
    const [audioError, setAudioError] = useState('');

    useEffect(() => {
        segmentsRef.current = segments;
    }, [segments]);

    useEffect(() => {
        audioPlaybackSegmentsRef.current = audioPlaybackSegments;
    }, [audioPlaybackSegments]);

    useEffect(() => {
        activeSegmentIdRef.current = activeSegmentId;
    }, [activeSegmentId]);

    useEffect(() => {
        continuousPlayRef.current = continuousPlay;
    }, [continuousPlay]);

    useEffect(() => {
        playbackRateRef.current = playbackRate;
    }, [playbackRate]);

    const stopMonitor = useCallback(() => {
        if (monitorTimerRef.current) {
            window.clearInterval(monitorTimerRef.current);
            monitorTimerRef.current = null;
        }
    }, []);

    const ensureAudioElement = useCallback(() => {
        if (typeof window === 'undefined') return null;
        if (!audioRef.current) {
            const el = new Audio();
            el.preload = 'metadata';
            el.addEventListener('ended', () => {
                handleAudioEndedRef.current();
            });
            audioRef.current = el;
        }
        return audioRef.current;
    }, []);

    const startMonitor = useCallback(() => {
        stopMonitor();
        monitorTimerRef.current = window.setInterval(() => {
            const el = audioRef.current;
            if (!el) return;
            const { audioStartMs, localEndSec } = activeBoundsRef.current;
            const currentSec = el.currentTime || 0;
            setCurrentTimeMs(Math.round(audioStartMs + currentSec * 1000));

            if (localEndSec > 0 && currentSec >= localEndSec) {
                if (continuousPlayRef.current) {
                    advanceToNextSegmentRef.current();
                } else {
                    el.pause();
                    el.currentTime = localEndSec;
                    setIsPlaying(false);
                    stopMonitor();
                }
            }
        }, 50);
    }, [stopMonitor]);

    const findAudioSegment = useCallback((segment) => {
        const list = audioPlaybackSegmentsRef.current;
        if (!Array.isArray(list) || list.length === 0) {
            return null;
        }
        const segIdx = Number(segment?.segment_index ?? 0);
        const exact = list.find((a) => Number(a.index) === segIdx);
        if (exact) return exact;
        return list[0];
    }, []);

    const pause = useCallback(() => {
        const el = audioRef.current;
        if (el) {
            el.pause();
        }
        setIsPlaying(false);
        stopMonitor();
    }, [stopMonitor]);

    const reset = useCallback(() => {
        stopMonitor();
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.src = '';
        }
        loadedUrlRef.current = '';
        activeBoundsRef.current = { audioStartMs: 0, localStartSec: 0, localEndSec: 0 };
        activeSegmentIdRef.current = null;
        activeAudioIndexRef.current = null;
        setActiveSegmentId(null);
        setIsPlaying(false);
        setLoadingAudio(false);
        setCurrentTimeMs(0);
        setRawAudioDurationMs(0);
        setAudioError('');
    }, [stopMonitor]);

    const playRawAudio = useCallback(
        async (audioIndex = 0) => {
            const list = audioPlaybackSegmentsRef.current;
            if (!Array.isArray(list) || list.length === 0) {
                setAudioError('No finalized audio file is available for playback.');
                return;
            }
            const targetIdx = Math.max(0, Math.min(list.length - 1, Number(audioIndex) || 0));
            const audioSeg = list[targetIdx];
            if (!audioSeg || !audioSeg.url) {
                setAudioError('No finalized audio file is available for playback.');
                return;
            }

            const el = ensureAudioElement();
            if (!el) return;

            setAudioError('');
            activeSegmentIdRef.current = null;
            setActiveSegmentId(null);
            activeAudioIndexRef.current = targetIdx;
            const audioStartMs = Number(audioSeg.start_ms || 0);

            const startRaw = async () => {
                try {
                    el.playbackRate = playbackRateRef.current;
                    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
                    const durationMs = maxDur > 0 ? Math.round(maxDur * 1000) : Number(audioSeg.duration_ms || 0);
                    setRawAudioDurationMs(durationMs);
                    activeBoundsRef.current = { audioStartMs, localStartSec: 0, localEndSec: 0 };
                    if (el.ended) {
                        el.currentTime = 0;
                    }
                    await el.play();
                    setIsPlaying(true);
                    startMonitor();
                } catch (err) {
                    setIsPlaying(false);
                    setAudioError(err?.message || 'Unable to play audio in this browser.');
                } finally {
                    setLoadingAudio(false);
                }
            };

            if (loadedUrlRef.current === audioSeg.url && el.readyState >= 1) {
                await startRaw();
                return;
            }

            setLoadingAudio(true);
            el.pause();
            stopMonitor();
            loadedUrlRef.current = audioSeg.url;
            setCurrentTimeMs(audioStartMs);

            await new Promise((resolve) => {
                const cleanup = () => {
                    el.removeEventListener('loadedmetadata', onReady);
                    el.removeEventListener('canplay', onReady);
                    el.removeEventListener('error', onError);
                };
                const onReady = async () => {
                    cleanup();
                    el.currentTime = 0;
                    await startRaw();
                    resolve();
                };
                const onError = () => {
                    cleanup();
                    loadedUrlRef.current = '';
                    setLoadingAudio(false);
                    setIsPlaying(false);
                    setAudioError('Failed to load audio stream from private storage.');
                    resolve();
                };
                el.addEventListener('loadedmetadata', onReady, { once: true });
                el.addEventListener('canplay', onReady, { once: true });
                el.addEventListener('error', onError, { once: true });
                el.src = audioSeg.url;
                el.load();
            });
        },
        [ensureAudioElement, startMonitor, stopMonitor]
    );

    const playSegment = useCallback(
        async (segment, { restart = false } = {}) => {
            if (!segment) return;
            const audioSeg = findAudioSegment(segment);
            if (!audioSeg || !audioSeg.url) {
                setAudioError('No finalized audio file is available for playback.');
                return;
            }

            const el = ensureAudioElement();
            if (!el) return;

            setAudioError('');
            const audioStartMs = Number(audioSeg.start_ms || 0);
            const segStartMs = Math.max(audioStartMs, Number(segment.start_time_ms || 0));
            const segEndMs = Math.max(segStartMs + 250, Number(segment.end_time_ms || segStartMs + 2000));
            const localStartSec = Math.max(0, (segStartMs - audioStartMs) / 1000);
            const localEndSec = Math.max(localStartSec + 0.25, (segEndMs - audioStartMs) / 1000);

            const canResumeCurrent =
                !restart &&
                activeSegmentIdRef.current === segment.id &&
                loadedUrlRef.current === audioSeg.url &&
                el.readyState >= 1 &&
                !el.ended &&
                el.currentTime >= localStartSec &&
                el.currentTime < localEndSec - 0.15;

            if (canResumeCurrent) {
                try {
                    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
                    activeBoundsRef.current = {
                        audioStartMs,
                        localStartSec,
                        localEndSec: maxDur !== null ? Math.min(localEndSec, maxDur) : localEndSec,
                    };
                    el.playbackRate = playbackRateRef.current;
                    await el.play();
                    setIsPlaying(true);
                    startMonitor();
                } catch (err) {
                    setIsPlaying(false);
                    setAudioError(err?.message || 'Unable to resume audio in this browser.');
                }
                return;
            }

            activeBoundsRef.current = { audioStartMs, localStartSec, localEndSec };
            activeSegmentIdRef.current = segment.id;
            activeAudioIndexRef.current = Number(audioSeg.index ?? 0);
            setActiveSegmentId(segment.id);
            setCurrentTimeMs(segStartMs);

            const startPlaybackAtBound = async () => {
                try {
                    el.playbackRate = playbackRateRef.current;
                    // Clamp to duration if browser reports shorter metadata (e.g. WebM duration quirk)
                    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
                    const seekTarget = maxDur !== null ? Math.min(localStartSec, Math.max(0, maxDur - 0.1)) : localStartSec;
                    el.currentTime = seekTarget;
                    if (maxDur !== null) {
                        activeBoundsRef.current.localEndSec = Math.min(localEndSec, maxDur);
                    }
                    await el.play();
                    setIsPlaying(true);
                    startMonitor();
                } catch (err) {
                    setIsPlaying(false);
                    setAudioError(err?.message || 'Unable to play audio in this browser.');
                } finally {
                    setLoadingAudio(false);
                }
            };

            if (loadedUrlRef.current === audioSeg.url && el.readyState >= 1) {
                await startPlaybackAtBound();
                return;
            }

            setLoadingAudio(true);
            el.pause();
            stopMonitor();
            loadedUrlRef.current = audioSeg.url;

            await new Promise((resolve) => {
                const cleanup = () => {
                    el.removeEventListener('loadedmetadata', onReady);
                    el.removeEventListener('canplay', onReady);
                    el.removeEventListener('error', onError);
                };
                const onReady = async () => {
                    cleanup();
                    await startPlaybackAtBound();
                    resolve();
                };
                const onError = () => {
                    cleanup();
                    loadedUrlRef.current = '';
                    setLoadingAudio(false);
                    setIsPlaying(false);
                    setAudioError('Failed to load audio stream from private storage.');
                    resolve();
                };
                el.addEventListener('loadedmetadata', onReady, { once: true });
                el.addEventListener('canplay', onReady, { once: true });
                el.addEventListener('error', onError, { once: true });
                el.src = audioSeg.url;
                el.load();
            });
        },
        [ensureAudioElement, findAudioSegment, startMonitor, stopMonitor]
    );

    const advanceToNextSegment = useCallback(() => {
        const el = audioRef.current;
        if (!continuousPlayRef.current) {
            if (el) {
                el.pause();
                const { localEndSec } = activeBoundsRef.current;
                if (localEndSec > 0) {
                    el.currentTime = localEndSec;
                }
            }
            setIsPlaying(false);
            stopMonitor();
            return;
        }

        const list = segmentsRef.current;
        if (list.length > 0) {
            const idx = list.findIndex((s) => s.id === activeSegmentIdRef.current);
            if (idx >= 0 && idx < list.length - 1) {
                const nextSeg = list[idx + 1];
                const nextAudioSeg = findAudioSegment(nextSeg);
                if (nextAudioSeg && nextAudioSeg.url === loadedUrlRef.current && el && !el.ended) {
                    const audioStartMs = Number(nextAudioSeg.start_ms || 0);
                    const segStartMs = Math.max(audioStartMs, Number(nextSeg.start_time_ms || 0));
                    const segEndMs = Math.max(segStartMs + 250, Number(nextSeg.end_time_ms || segStartMs + 2000));
                    const localStartSec = Math.max(0, (segStartMs - audioStartMs) / 1000);
                    let localEndSec = Math.max(localStartSec + 0.25, (segEndMs - audioStartMs) / 1000);
                    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
                    if (maxDur !== null) {
                        localEndSec = Math.min(localEndSec, maxDur);
                    }

                    activeBoundsRef.current = { audioStartMs, localStartSec, localEndSec };
                    activeSegmentIdRef.current = nextSeg.id;
                    activeAudioIndexRef.current = Number(nextAudioSeg.index ?? 0);
                    setActiveSegmentId(nextSeg.id);

                    const currentSec = el.currentTime || 0;
                    if (localStartSec - currentSec > 1.5 || currentSec > localEndSec) {
                        el.currentTime = maxDur !== null ? Math.min(localStartSec, Math.max(0, maxDur - 0.1)) : localStartSec;
                        setCurrentTimeMs(segStartMs);
                    }
                    return;
                }

                playSegment(nextSeg, { restart: true });
                return;
            }

            if (el) {
                el.pause();
            }
            setIsPlaying(false);
            stopMonitor();
            return;
        }

        // Raw audio fallback across audioPlaybackSegments when no transcript segments exist
        const audioList = audioPlaybackSegmentsRef.current || [];
        const currentAudioIdx = activeAudioIndexRef.current ?? -1;
        if (currentAudioIdx >= 0 && currentAudioIdx < audioList.length - 1) {
            playRawAudio(currentAudioIdx + 1);
            return;
        }

        setIsPlaying(false);
        stopMonitor();
    }, [findAudioSegment, playRawAudio, playSegment, stopMonitor]);

    useEffect(() => {
        advanceToNextSegmentRef.current = advanceToNextSegment;
    }, [advanceToNextSegment]);

    useEffect(() => {
        handleAudioEndedRef.current = () => {
            if (continuousPlayRef.current) {
                advanceToNextSegmentRef.current();
            } else {
                setIsPlaying(false);
                stopMonitor();
            }
        };
    }, [stopMonitor]);

    const toggleSegment = useCallback(
        (segment) => {
            if (!segment) return;
            if (activeSegmentIdRef.current === segment.id && isPlaying) {
                pause();
                return;
            }
            playSegment(segment);
        },
        [isPlaying, pause, playSegment]
    );

    const replayActiveSegment = useCallback(() => {
        const current = segmentsRef.current.find((s) => s.id === activeSegmentIdRef.current);
        if (current) {
            playSegment(current, { restart: true });
        } else if (segmentsRef.current.length > 0) {
            playSegment(segmentsRef.current[0], { restart: true });
        } else if ((audioPlaybackSegmentsRef.current || []).length > 0) {
            const el = audioRef.current;
            if (el) el.currentTime = 0;
            playRawAudio(activeAudioIndexRef.current ?? 0);
        }
    }, [playRawAudio, playSegment]);

    const playPrevSegment = useCallback(() => {
        const list = segmentsRef.current;
        if (list.length === 0) return;
        const idx = list.findIndex((s) => s.id === activeSegmentIdRef.current);
        const target = idx > 0 ? list[idx - 1] : list[0];
        playSegment(target, { restart: true });
    }, [playSegment]);

    const playNextSegment = useCallback(() => {
        const list = segmentsRef.current;
        if (list.length === 0) return;
        const idx = list.findIndex((s) => s.id === activeSegmentIdRef.current);
        const target = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : list[list.length - 1];
        playSegment(target, { restart: true });
    }, [playSegment]);

    const seekWithinActiveSegment = useCallback((targetGlobalMs) => {
        const el = audioRef.current;
        if (!el) return;
        const { audioStartMs, localStartSec, localEndSec } = activeBoundsRef.current;
        if (localEndSec > 0) {
            const localTarget = Math.max(localStartSec, Math.min(localEndSec, (Number(targetGlobalMs) - audioStartMs) / 1000));
            el.currentTime = localTarget;
            setCurrentTimeMs(Math.round(audioStartMs + localTarget * 1000));
        } else {
            const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
            const localTarget = Math.max(0, maxDur > 0 ? Math.min(maxDur, (Number(targetGlobalMs) - audioStartMs) / 1000) : 0);
            el.currentTime = localTarget;
            setCurrentTimeMs(Math.round(audioStartMs + localTarget * 1000));
        }
    }, []);

    const setPlaybackRate = useCallback((rate) => {
        const valid = Number(rate) || 1;
        setPlaybackRateState(valid);
        playbackRateRef.current = valid;
        if (audioRef.current) {
            audioRef.current.playbackRate = valid;
        }
    }, []);

    const setContinuousPlay = useCallback((value) => {
        const next = Boolean(value);
        continuousPlayRef.current = next;
        setContinuousPlayState(next);
    }, []);

    const toggleContinuousPlay = useCallback(() => {
        setContinuousPlay(!continuousPlayRef.current);
    }, [setContinuousPlay]);

    useEffect(() => {
        return () => {
            stopMonitor();
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current.src = '';
                audioRef.current = null;
            }
        };
    }, [stopMonitor]);

    const activeSegment = segments.find((s) => s.id === activeSegmentId) || null;

    return {
        hasAudio: Array.isArray(audioPlaybackSegments) && audioPlaybackSegments.length > 0,
        activeSegmentId,
        activeSegment,
        isPlaying,
        loadingAudio,
        currentTimeMs,
        rawAudioDurationMs,
        playbackRate,
        continuousPlay,
        audioError,
        playSegment,
        playRawAudio,
        toggleSegment,
        pause,
        reset,
        replayActiveSegment,
        playPrevSegment,
        playNextSegment,
        seekWithinActiveSegment,
        setPlaybackRate,
        setContinuousPlay,
        toggleContinuousPlay,
    };
}
