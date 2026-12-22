import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import axios from 'axios';
import {
    deleteChunk,
    deleteSession,
    getPendingChunks,
    getSession,
    meetingRecorderDbSupported,
    putChunk,
    saveSession,
} from '../utils/meetingRecorderDb';

const PREFERRED_MIME_TYPES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
];

const RETRY_DELAYS_MS = [2000, 4000, 8000, 16000, 30000];

export function selectSupportedAudioMimeType() {
    if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
        return '';
    }
    for (const mime of PREFERRED_MIME_TYPES) {
        if (window.MediaRecorder.isTypeSupported?.(mime)) {
            return mime;
        }
    }
    return '';
}

function baseMimeType(mime) {
    return (mime || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
}

async function computeSha256Hex(blob) {
    try {
        if (typeof crypto === 'undefined' || !crypto.subtle) {
            return '';
        }
        const buffer = await blob.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    } catch {
        return '';
    }
}

function computeAnalyserLevel(analyser, dataArray) {
    if (!analyser || !dataArray) return 0;
    analyser.getByteTimeDomainData(dataArray);
    let sumSq = 0;
    for (let i = 0; i < dataArray.length; i += 1) {
        const normalized = (dataArray[i] - 128) / 128;
        sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / dataArray.length);
    return Math.min(1, rms * 2.8);
}

export default function useMeetingRecorder({ recorderConfig = {}, onFinalized } = {}) {
    const chunkTimesliceMs = Number(recorderConfig.chunkTimesliceMs || 15000);
    const segmentDurationSeconds = Number(recorderConfig.segmentDurationSeconds || 600);
    const maxRecordingSeconds = Number(recorderConfig.maxRecordingSeconds || 14400);
    const onFinalizedRef = useRef(onFinalized);
    useEffect(() => {
        onFinalizedRef.current = onFinalized;
    }, [onFinalized]);

    const capabilities = useMemo(() => {
        if (typeof window === 'undefined') {
            return {
                supported: false,
                hasMediaDevices: false,
                hasDisplayMedia: false,
                hasMediaRecorder: false,
                hasAudioContext: false,
                hasIndexedDb: false,
                preferredMimeType: '',
            };
        }
        const hasMediaDevices = Boolean(navigator.mediaDevices?.getUserMedia);
        const hasDisplayMedia = Boolean(navigator.mediaDevices?.getDisplayMedia);
        const hasMediaRecorder = typeof window.MediaRecorder !== 'undefined';
        const hasAudioContext = Boolean(window.AudioContext || window.webkitAudioContext);
        const hasIndexedDb = meetingRecorderDbSupported();
        const preferredMimeType = selectSupportedAudioMimeType();

        return {
            supported: hasMediaDevices && hasMediaRecorder && hasAudioContext,
            hasMediaDevices,
            hasDisplayMedia,
            hasMediaRecorder,
            hasAudioContext,
            hasIndexedDb,
            preferredMimeType,
        };
    }, []);

    const [recordingStatus, setRecordingStatus] = useState('idle'); // idle | creating | recording | paused | stopping | finalizing | completed | interrupted | error
    const [sessionUuid, setSessionUuid] = useState(null);
    const [title, setTitle] = useState('');
    const [mimeType, setMimeType] = useState(capabilities.preferredMimeType || 'audio/webm');

    const [micStatus, setMicStatus] = useState('idle'); // idle | ready | active | denied | disconnected | error
    const [systemStatus, setSystemStatus] = useState('idle'); // idle | ready | active | no_audio_track | denied | stopped | unsupported
    const [audioInputDevices, setAudioInputDevices] = useState([]);
    const [selectedMicId, setSelectedMicId] = useState('');
    const [statusMessage, setStatusMessage] = useState('');
    const [errorMessage, setErrorMessage] = useState('');

    const [durationSeconds, setDurationSeconds] = useState(0);
    const [micLevel, setMicLevel] = useState(0);
    const [systemLevel, setSystemLevel] = useState(0);
    const [mixedLevel, setMixedLevel] = useState(0);

    const [totalRecordedBytes, setTotalRecordedBytes] = useState(0);
    const [uploadedBytes, setUploadedBytes] = useState(0);
    const [totalChunks, setTotalChunks] = useState(0);
    const [uploadedChunks, setUploadedChunks] = useState(0);
    const [pendingChunks, setPendingChunks] = useState(0);
    const [failedChunks, setFailedChunks] = useState(0);
    const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
    const [currentSegmentIndex, setCurrentSegmentIndex] = useState(0);
    const [finalizedUuid, setFinalizedUuid] = useState(null);

    // Refs for mutable browser media & upload state
    const statusRef = useRef('idle');
    const sessionUuidRef = useRef(null);
    const titleRef = useRef('');
    const mimeTypeRef = useRef(capabilities.preferredMimeType || 'audio/webm');

    const audioCtxRef = useRef(null);
    const destinationRef = useRef(null);
    const micStreamRef = useRef(null);
    const micSourceRef = useRef(null);
    const micAnalyserRef = useRef(null);
    const systemStreamRef = useRef(null); // Kept alive (including video track) WITHOUT recording video so Chromium preserves tab audio
    const systemSourceRef = useRef(null);
    const systemAnalyserRef = useRef(null);
    const mixedAnalyserRef = useRef(null);
    const rafRef = useRef(null);

    const mediaRecorderRef = useRef(null);
    const isRotatingRef = useRef(false);
    const isStoppingRef = useRef(false);

    const activeDurationMsRef = useRef(0);
    const activeTickStartedAtRef = useRef(null);
    const timerIntervalRef = useRef(null);

    const sequenceCounterRef = useRef(0);
    const takeStartSequenceRef = useRef(1);
    const segmentIndexRef = useRef(0);
    const segmentSequenceRef = useRef(0);
    const segmentStartMsRef = useRef(0);
    const lastChunkDurationMsRef = useRef(0);
    const lastSegmentRotateAtMsRef = useRef(0);

    const uploadQueueRef = useRef([]);
    const isUploadingRef = useRef(false);
    const retryTimeoutRef = useRef(null);
    const confirmedSequencesRef = useRef(new Set());
    const pendingChunkWritesRef = useRef(0);
    const recordedBytesRef = useRef(0);
    const uploadedBytesRef = useRef(0);
    const uploadedCountRef = useRef(0);
    const failedCountRef = useRef(0);
    const stopPromiseResolveRef = useRef(null);

    useEffect(() => {
        statusRef.current = recordingStatus;
    }, [recordingStatus]);

    useEffect(() => {
        titleRef.current = title;
    }, [title]);

    const persistSessionSnapshot = useCallback(async (overrideStatus = null) => {
        const uuid = sessionUuidRef.current;
        if (!uuid) return;
        await saveSession({
            recordingUuid: uuid,
            title: titleRef.current || 'Meeting Recording',
            mimeType: mimeTypeRef.current,
            activeDurationMs: activeDurationMsRef.current,
            lastSequence: sequenceCounterRef.current,
            takeStartSequence: takeStartSequenceRef.current,
            currentSegmentIndex: segmentIndexRef.current,
            segmentStartMs: segmentStartMsRef.current,
            status: overrideStatus || statusRef.current,
        });
    }, []);

    const ensureAudioGraph = useCallback(() => {
        if (!audioCtxRef.current) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            const ctx = new Ctx();
            const destination = ctx.createMediaStreamDestination();
            const mixedAnalyser = ctx.createAnalyser();
            mixedAnalyser.fftSize = 256;

            audioCtxRef.current = ctx;
            destinationRef.current = destination;
            mixedAnalyserRef.current = mixedAnalyser;
        }
        if (audioCtxRef.current.state === 'suspended') {
            audioCtxRef.current.resume().catch(() => {});
        }
        return {
            ctx: audioCtxRef.current,
            destination: destinationRef.current,
            mixedAnalyser: mixedAnalyserRef.current,
        };
    }, []);

    const startLevelLoop = useCallback(() => {
        if (rafRef.current) return;
        const micBuf = new Uint8Array(128);
        const sysBuf = new Uint8Array(128);
        const mixBuf = new Uint8Array(128);

        const tick = () => {
            const isPaused = statusRef.current === 'paused';
            if (micAnalyserRef.current && !isPaused) {
                setMicLevel(computeAnalyserLevel(micAnalyserRef.current, micBuf));
            } else {
                setMicLevel(0);
            }

            if (systemAnalyserRef.current && !isPaused) {
                setSystemLevel(computeAnalyserLevel(systemAnalyserRef.current, sysBuf));
            } else {
                setSystemLevel(0);
            }

            if (mixedAnalyserRef.current && !isPaused) {
                setMixedLevel(computeAnalyserLevel(mixedAnalyserRef.current, mixBuf));
            } else {
                setMixedLevel(0);
            }

            rafRef.current = window.requestAnimationFrame(tick);
        };

        rafRef.current = window.requestAnimationFrame(tick);
    }, []);

    const stopLevelLoop = useCallback(() => {
        if (rafRef.current) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        setMicLevel(0);
        setSystemLevel(0);
        setMixedLevel(0);
    }, []);

    const detachMic = useCallback(() => {
        try {
            micSourceRef.current?.disconnect();
        } catch {
            // ignore
        }
        micSourceRef.current = null;
        micAnalyserRef.current = null;
        if (micStreamRef.current) {
            micStreamRef.current.getTracks().forEach((t) => t.stop());
            micStreamRef.current = null;
        }
    }, []);

    const detachSystemAudio = useCallback(() => {
        try {
            systemSourceRef.current?.disconnect();
        } catch {
            // ignore
        }
        systemSourceRef.current = null;
        systemAnalyserRef.current = null;
        if (systemStreamRef.current) {
            systemStreamRef.current.getTracks().forEach((t) => t.stop());
            systemStreamRef.current = null;
        }
    }, []);

    const refreshAudioDevices = useCallback(async () => {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
            return [];
        }
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const mics = devices
                .filter((d) => d.kind === 'audioinput')
                .map((d, idx) => ({
                    deviceId: d.deviceId,
                    label: d.label || `Microphone ${idx + 1}`,
                }));
            setAudioInputDevices(mics);
            setSelectedMicId((prev) => {
                if (prev && mics.some((m) => m.deviceId === prev)) return prev;
                return mics[0]?.deviceId || '';
            });
            return mics;
        } catch {
            return [];
        }
    }, []);

    useEffect(() => {
        refreshAudioDevices();
        const mediaDevices = navigator?.mediaDevices;
        if (!mediaDevices?.addEventListener) return undefined;
        mediaDevices.addEventListener('devicechange', refreshAudioDevices);
        return () => mediaDevices.removeEventListener('devicechange', refreshAudioDevices);
    }, [refreshAudioDevices]);

    const connectMicrophone = useCallback(async (deviceIdOverride = null) => {
        setErrorMessage('');
        if (!capabilities.hasMediaDevices) {
            setMicStatus('error');
            setErrorMessage('Microphone capture is not supported in this browser.');
            return false;
        }

        const targetDeviceId = typeof deviceIdOverride === 'string' ? deviceIdOverride : selectedMicId;

        try {
            detachMic();
            const audioConstraints = {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            };
            if (targetDeviceId) {
                audioConstraints.deviceId = { exact: targetDeviceId };
            }

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: audioConstraints,
                video: false,
            });

            if (targetDeviceId) {
                setSelectedMicId(targetDeviceId);
            }

            const { ctx, destination, mixedAnalyser } = ensureAudioGraph();
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;

            source.connect(analyser);
            source.connect(destination);
            source.connect(mixedAnalyser);

            micStreamRef.current = stream;
            micSourceRef.current = source;
            micAnalyserRef.current = analyser;

            const audioTrack = stream.getAudioTracks()[0];
            if (audioTrack) {
                const trackSettings = audioTrack.getSettings?.();
                if (trackSettings?.deviceId) {
                    setSelectedMicId(trackSettings.deviceId);
                }
                audioTrack.onended = () => {
                    setMicStatus('disconnected');
                    setStatusMessage('Microphone disconnected. Please reconnect to keep capturing your voice.');
                };
            }

            refreshAudioDevices();
            setMicStatus(statusRef.current === 'recording' ? 'active' : 'ready');
            setStatusMessage('Microphone connected.');
            startLevelLoop();
            return true;
        } catch (err) {
            const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
            setMicStatus(denied ? 'denied' : 'error');
            setErrorMessage(
                denied
                    ? 'Microphone permission was denied. Please allow microphone access in your browser settings.'
                    : 'Unable to access microphone. Check that a microphone is connected and not busy.'
            );
            return false;
        }
    }, [capabilities.hasMediaDevices, detachMic, ensureAudioGraph, refreshAudioDevices, selectedMicId, startLevelLoop]);

    const connectSystemAudio = useCallback(async () => {
        setErrorMessage('');
        if (!capabilities.hasDisplayMedia) {
            setSystemStatus('unsupported');
            setErrorMessage('System/tab audio sharing is not supported in this browser. Use desktop Chrome or Edge.');
            return false;
        }

        try {
            detachSystemAudio();
            // Chromium requires video:true to open the picker and terminates audio if the video track is stopped early.
            // We NEVER record the video track; only the extracted audio track enters the Web Audio API mixer.
            const displayStream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                },
            });

            const audioTracks = displayStream.getAudioTracks();
            if (!audioTracks || audioTracks.length === 0) {
                displayStream.getTracks().forEach((t) => t.stop());
                setSystemStatus('no_audio_track');
                setErrorMessage(
                    'No audio track was shared. Re-click "Share System / Tab Audio", pick your Google Meet tab, and enable "Also share tab audio".'
                );
                return false;
            }

            const audioOnlyStream = new MediaStream([audioTracks[0]]);
            const { ctx, destination, mixedAnalyser } = ensureAudioGraph();
            const source = ctx.createMediaStreamSource(audioOnlyStream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;

            source.connect(analyser);
            source.connect(destination);
            source.connect(mixedAnalyser);

            systemStreamRef.current = displayStream;
            systemSourceRef.current = source;
            systemAnalyserRef.current = analyser;

            const handleEnded = () => {
                if (statusRef.current === 'stopping' || statusRef.current === 'finalizing' || statusRef.current === 'completed') {
                    return;
                }
                setSystemStatus('stopped');
                setStatusMessage('Screen/tab audio sharing stopped. You can re-share to continue capturing meeting participants.');
            };

            audioTracks[0].onended = handleEnded;
            displayStream.getVideoTracks().forEach((vt) => {
                vt.onended = handleEnded;
            });

            setSystemStatus(statusRef.current === 'recording' ? 'active' : 'ready');
            setStatusMessage('System / tab audio connected (audio only — video is NOT recorded).');
            startLevelLoop();
            return true;
        } catch (err) {
            const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
            setSystemStatus(denied ? 'denied' : 'stopped');
            if (denied) {
                setStatusMessage('System/tab audio sharing was cancelled or denied.');
            }
            return false;
        }
    }, [capabilities.hasDisplayMedia, detachSystemAudio, ensureAudioGraph, startLevelLoop]);

    const syncUploadCounters = useCallback(() => {
        const takeTotal = sequenceCounterRef.current >= takeStartSequenceRef.current
            ? sequenceCounterRef.current - takeStartSequenceRef.current + 1
            : 0;
        const takeUploaded = Math.min(takeTotal, confirmedSequencesRef.current.size);
        setTotalRecordedBytes(recordedBytesRef.current);
        setUploadedBytes(uploadedBytesRef.current);
        setUploadedChunks(takeUploaded);
        setPendingChunks(uploadQueueRef.current.length);
        setFailedChunks(failedCountRef.current);
        setTotalChunks(takeTotal);
    }, []);

    const processUploadQueue = useCallback(async () => {
        if (isUploadingRef.current) return;
        const uuid = sessionUuidRef.current;
        if (!uuid) return;
        if (uploadQueueRef.current.length === 0) {
            syncUploadCounters();
            return;
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setStatusMessage('Offline — chunks are safely buffered in browser storage and will upload when back online.');
            return;
        }

        isUploadingRef.current = true;
        let hadFailure = false;

        try {
            while (uploadQueueRef.current.length > 0) {
                const item = uploadQueueRef.current[0];

                if (confirmedSequencesRef.current.has(item.sequence)) {
                    uploadQueueRef.current.shift();
                    await deleteChunk(item.id);
                    syncUploadCounters();
                    continue;
                }

                const formData = new FormData();
                formData.append('chunk', item.blob, `chunk_${item.sequence}.bin`);
                formData.append('sequence', String(item.sequence));
                formData.append('segment_index', String(item.segmentIndex));
                formData.append('segment_sequence', String(item.segmentSequence));
                formData.append('segment_start_ms', String(item.segmentStartMs));
                if (item.durationMs !== null && item.durationMs !== undefined) {
                    formData.append('duration_ms', String(item.durationMs));
                }
                if (item.checksum) {
                    formData.append('checksum', item.checksum);
                }
                formData.append('mime_type', baseMimeType(item.mimeType || mimeTypeRef.current));

                try {
                    const res = await axios.post(`/api/v1/ai/meetings/${uuid}/chunks`, formData, {
                        headers: { 'Content-Type': 'multipart/form-data' },
                        timeout: 60000,
                    });

                    confirmedSequencesRef.current.add(item.sequence);
                    uploadedCountRef.current = confirmedSequencesRef.current.size;
                    uploadedBytesRef.current += Number(item.size || item.blob?.size || 0);
                    uploadQueueRef.current.shift();
                    await deleteChunk(item.id);
                    failedCountRef.current = Math.max(0, uploadQueueRef.current.filter((c) => c.retryCount > 0).length);
                    syncUploadCounters();
                } catch (err) {
                    const status = err?.response?.status;
                    const errorCode = err?.response?.data?.error_code;
                    const checksumMatches = err?.response?.data?.checksum_matches;

                    if (status === 409 && errorCode === 'duplicate_chunk' && checksumMatches) {
                        confirmedSequencesRef.current.add(item.sequence);
                        uploadQueueRef.current.shift();
                        await deleteChunk(item.id);
                        uploadedCountRef.current = Math.max(uploadedCountRef.current, confirmedSequencesRef.current.size);
                        syncUploadCounters();
                        continue;
                    }

                    item.retryCount = (item.retryCount || 0) + 1;
                    failedCountRef.current = Math.max(1, uploadQueueRef.current.filter((c) => c.retryCount > 0).length);
                    syncUploadCounters();
                    hadFailure = true;

                    const delay = RETRY_DELAYS_MS[Math.min(item.retryCount - 1, RETRY_DELAYS_MS.length - 1)];
                    if (retryTimeoutRef.current) {
                        window.clearTimeout(retryTimeoutRef.current);
                    }
                    retryTimeoutRef.current = window.setTimeout(() => {
                        retryTimeoutRef.current = null;
                        processUploadQueue();
                    }, delay);

                    setStatusMessage(`Upload interrupted for chunk #${item.sequence}. Saved locally — retrying automatically.`);
                    break;
                }
            }
        } finally {
            isUploadingRef.current = false;
            if (!hadFailure && uploadQueueRef.current.length === 0) {
                failedCountRef.current = 0;
                syncUploadCounters();
            }
        }
    }, [syncUploadCounters]);

    const enqueueBlobChunk = useCallback(
        async (blob, chunkMeta) => {
            if (!blob || blob.size <= 0) return;
            const uuid = sessionUuidRef.current;
            if (!uuid) return;

            pendingChunkWritesRef.current += 1;
            try {
                const sequence = sequenceCounterRef.current + 1;
                sequenceCounterRef.current = sequence;

                const segmentSequence = segmentSequenceRef.current + 1;
                segmentSequenceRef.current = segmentSequence;

                const checksum = await computeSha256Hex(blob);
                const record = {
                    id: `${uuid}:${sequence}`,
                    recordingUuid: uuid,
                    sequence,
                    segmentIndex: chunkMeta.segmentIndex,
                    segmentSequence,
                    segmentStartMs: chunkMeta.segmentStartMs,
                    durationMs: chunkMeta.durationMs,
                    checksum,
                    size: blob.size,
                    mimeType: chunkMeta.mimeType || mimeTypeRef.current,
                    blob,
                    status: 'pending',
                    retryCount: 0,
                };

                recordedBytesRef.current += blob.size;
                await putChunk(record);
                await persistSessionSnapshot();
                uploadQueueRef.current.push(record);
                syncUploadCounters();
                processUploadQueue();
            } finally {
                pendingChunkWritesRef.current -= 1;
            }
        },
        [persistSessionSnapshot, processUploadQueue, syncUploadCounters]
    );

    const startMediaRecorderForSegment = useCallback(
        (segmentIdx, segStartMs) => {
            const { destination } = ensureAudioGraph();
            const chosenMime = capabilities.preferredMimeType || '';
            const options = {
                audioBitsPerSecond: 64000,
            };
            if (chosenMime) {
                options.mimeType = chosenMime;
            }

            const recorder = new MediaRecorder(destination.stream, options);
            const activeMime = recorder.mimeType || chosenMime || 'audio/webm';
            mimeTypeRef.current = activeMime;
            setMimeType(activeMime);

            segmentIndexRef.current = segmentIdx;
            segmentSequenceRef.current = 0;
            segmentStartMsRef.current = segStartMs;
            lastChunkDurationMsRef.current = activeDurationMsRef.current;
            setCurrentSegmentIndex(segmentIdx);

            recorder.ondataavailable = (event) => {
                if (!event.data || event.data.size <= 0) return;
                const nowActiveMs = activeDurationMsRef.current;
                const durationMs = Math.max(0, Math.round(nowActiveMs - lastChunkDurationMsRef.current));
                lastChunkDurationMsRef.current = nowActiveMs;

                enqueueBlobChunk(event.data, {
                    segmentIndex: segmentIdx,
                    segmentStartMs: segStartMs,
                    durationMs,
                    mimeType: activeMime,
                });
            };

            recorder.onstop = () => {
                if (isRotatingRef.current) {
                    isRotatingRef.current = false;
                    if (statusRef.current === 'recording') {
                        startMediaRecorderForSegment(segmentIndexRef.current + 1, activeDurationMsRef.current);
                    }
                    return;
                }
                if (stopPromiseResolveRef.current) {
                    const resolve = stopPromiseResolveRef.current;
                    stopPromiseResolveRef.current = null;
                    resolve();
                }
            };

            recorder.onerror = () => {
                setErrorMessage('Browser media recorder encountered an error.');
                setRecordingStatus('interrupted');
                persistSessionSnapshot('interrupted');
            };

            mediaRecorderRef.current = recorder;
            recorder.start(chunkTimesliceMs);
        },
        [capabilities.preferredMimeType, chunkTimesliceMs, enqueueBlobChunk, ensureAudioGraph, persistSessionSnapshot]
    );

    const stopActiveTimer = useCallback(() => {
        if (activeTickStartedAtRef.current !== null) {
            activeDurationMsRef.current += Math.max(0, Date.now() - activeTickStartedAtRef.current);
            activeTickStartedAtRef.current = null;
        }
        if (timerIntervalRef.current) {
            window.clearInterval(timerIntervalRef.current);
            timerIntervalRef.current = null;
        }
        setDurationSeconds(Math.floor(activeDurationMsRef.current / 1000));
    }, []);

    const finalizeOnServer = useCallback(async () => {
        const uuid = sessionUuidRef.current;
        if (!uuid) return false;

        setRecordingStatus('finalizing');
        setStatusMessage('Uploading remaining audio chunks and finalizing recording...');

        // Wait up to 90s for active upload queue to drain
        const deadline = Date.now() + 90000;
        while (pendingChunkWritesRef.current > 0 || uploadQueueRef.current.length > 0) {
            if (!isUploadingRef.current && uploadQueueRef.current.length > 0 && navigator.onLine) {
                await processUploadQueue();
            }
            if (Date.now() > deadline) {
                break;
            }
            if (uploadQueueRef.current.length > 0 && (!navigator.onLine || failedCountRef.current > 0)) {
                break;
            }
            await new Promise((r) => window.setTimeout(r, 250));
        }

        if (uploadQueueRef.current.length > 0) {
            setRecordingStatus('interrupted');
            setStatusMessage(
                `${uploadQueueRef.current.length} chunk(s) could not be uploaded yet. Your recording is safely preserved in browser storage — click "Resume Upload & Finalize" when connected.`
            );
            await persistSessionSnapshot('interrupted');
            axios.patch(`/api/v1/ai/meetings/${uuid}`, {
                status: 'interrupted',
                duration_seconds: Math.floor(activeDurationMsRef.current / 1000),
            }).catch(() => {});
            return false;
        }

        const total = sequenceCounterRef.current;
        const startSeq = Math.max(1, takeStartSequenceRef.current || 1);
        if (total < startSeq) {
            setRecordingStatus('idle');
            setStatusMessage('No new audio was captured.');
            return false;
        }

        try {
            const res = await axios.post(`/api/v1/ai/meetings/${uuid}/finalize`, {
                start_sequence: startSeq,
                total_chunks: total,
                duration_seconds: Math.floor(activeDurationMsRef.current / 1000),
                mime_type: baseMimeType(mimeTypeRef.current),
            });

            const finalizedData = res.data?.data;
            await deleteSession(uuid);
            setFinalizedUuid(uuid);
            setRecordingStatus('idle');
            setStatusMessage('Saved & queued for transcription. You can continue recording anytime.');
            recordedBytesRef.current = 0;
            uploadedBytesRef.current = 0;
            sequenceCounterRef.current = 0;
            takeStartSequenceRef.current = 1;
            uploadedCountRef.current = 0;
            failedCountRef.current = 0;
            confirmedSequencesRef.current = new Set();
            uploadQueueRef.current = [];
            syncUploadCounters();
            onFinalizedRef.current?.(finalizedData);
            return true;
        } catch (err) {
            const missing = err?.response?.data?.missing_sequences;
            setRecordingStatus('interrupted');
            if (Array.isArray(missing) && missing.length > 0) {
                setErrorMessage(`Some chunks are missing on server (${missing.join(', ')}). Re-uploading pending chunks.`);
            } else {
                setErrorMessage(err?.response?.data?.message || 'Finalization failed. Your recording metadata is saved; please retry.');
            }
            await persistSessionSnapshot('interrupted');
            return false;
        }
    }, [persistSessionSnapshot, processUploadQueue]);

    const stopRecording = useCallback(async () => {
        if (isStoppingRef.current) return false;
        if (!['recording', 'paused'].includes(statusRef.current)) return false;

        isStoppingRef.current = true;
        setRecordingStatus('stopping');
        stopActiveTimer();

        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            await new Promise((resolve) => {
                stopPromiseResolveRef.current = resolve;
                try {
                    mediaRecorderRef.current.requestData();
                } catch {
                    // ignore
                }
                mediaRecorderRef.current.stop();
            });
        }

        // Brief wait so last ondataavailable finishes SHA-256 + IndexedDB write
        const writeWaitDeadline = Date.now() + 5000;
        while (pendingChunkWritesRef.current > 0 && Date.now() < writeWaitDeadline) {
            await new Promise((r) => window.setTimeout(r, 100));
        }

        stopLevelLoop();
        detachMic();
        detachSystemAudio();
        if (audioCtxRef.current) {
            audioCtxRef.current.close().catch(() => {});
            audioCtxRef.current = null;
        }

        setMicStatus('idle');
        setSystemStatus('idle');

        try {
            return await finalizeOnServer();
        } finally {
            isStoppingRef.current = false;
        }
    }, [detachMic, detachSystemAudio, finalizeOnServer, stopActiveTimer, stopLevelLoop]);

    const startActiveTimer = useCallback(() => {
        activeTickStartedAtRef.current = Date.now();
        if (timerIntervalRef.current) {
            window.clearInterval(timerIntervalRef.current);
        }
        timerIntervalRef.current = window.setInterval(() => {
            if (statusRef.current !== 'recording' || activeTickStartedAtRef.current === null) {
                return;
            }
            const now = Date.now();
            activeDurationMsRef.current += Math.max(0, now - activeTickStartedAtRef.current);
            activeTickStartedAtRef.current = now;
            const secs = Math.floor(activeDurationMsRef.current / 1000);
            setDurationSeconds(secs);

            if (secs >= maxRecordingSeconds) {
                stopRecording();
                return;
            }

            // Rotate MediaRecorder every segmentDurationSeconds so each segment is a standalone WebM without FFmpeg
            const sinceRotateMs = activeDurationMsRef.current - lastSegmentRotateAtMsRef.current;
            if (
                sinceRotateMs >= segmentDurationSeconds * 1000
                && !isRotatingRef.current
                && mediaRecorderRef.current?.state === 'recording'
            ) {
                lastSegmentRotateAtMsRef.current = activeDurationMsRef.current;
                isRotatingRef.current = true;
                try {
                    mediaRecorderRef.current.stop();
                } catch {
                    isRotatingRef.current = false;
                }
            }
        }, 500);
    }, [maxRecordingSeconds, segmentDurationSeconds, stopRecording]);

    const startRecording = useCallback(
        async (arg) => {
            setErrorMessage('');
            if (!capabilities.supported) {
                setErrorMessage('Your browser does not support Web Audio / MediaRecorder recording. Please use desktop Chrome or Edge.');
                return false;
            }

            const options = typeof arg === 'string' ? { meetingTitle: arg } : (arg || {});
            const existingUuid = options.existingRecordingUuid || null;

            // One-click recording: auto-connect selected microphone if no audio source is attached yet
            let hasMic = Boolean(micStreamRef.current);
            const hasSystem = Boolean(systemStreamRef.current);
            if (!hasMic && !hasSystem) {
                hasMic = await connectMicrophone();
                if (!hasMic) {
                    return false;
                }
            }

            setRecordingStatus('creating');

            try {
                let uuid;
                let startSeq = 1;
                let startSegIdx = 0;
                let baseDurationMs = 0;
                let resolvedTitle;

                if (existingUuid) {
                    const res = await axios.post(`/api/v1/ai/meetings/${existingUuid}/continue`);
                    const serverRec = res.data?.data;
                    const append = res.data?.append || {};
                    uuid = serverRec?.uuid || existingUuid;
                    resolvedTitle = serverRec?.title || titleRef.current || 'Meeting Recording';
                    startSeq = Math.max(1, Number(append.next_sequence || 1));
                    startSegIdx = Math.max(0, Number(append.next_segment_index || 0));
                    baseDurationMs = Math.max(0, Number(append.base_duration_ms || 0));
                } else {
                    const cleanTitle = (options.meetingTitle || titleRef.current || '').trim()
                        || `Meeting ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
                    const chosenMime = capabilities.preferredMimeType || 'audio/webm';
                    const res = await axios.post('/api/v1/ai/meetings', {
                        title: cleanTitle,
                        mime_type: baseMimeType(chosenMime),
                    });
                    uuid = res.data?.data?.uuid;
                    resolvedTitle = res.data?.data?.title || cleanTitle;
                }

                if (!uuid) {
                    throw new Error('Missing recording UUID from server.');
                }

                setTitle(resolvedTitle);
                titleRef.current = resolvedTitle;
                sessionUuidRef.current = uuid;
                setSessionUuid(uuid);
                confirmedSequencesRef.current = new Set();
                uploadQueueRef.current = [];
                takeStartSequenceRef.current = startSeq;
                sequenceCounterRef.current = startSeq - 1;
                segmentIndexRef.current = startSegIdx;
                segmentSequenceRef.current = 0;
                segmentStartMsRef.current = baseDurationMs;
                activeDurationMsRef.current = baseDurationMs;
                lastSegmentRotateAtMsRef.current = baseDurationMs;
                setDurationSeconds(Math.floor(baseDurationMs / 1000));
                recordedBytesRef.current = 0;
                uploadedBytesRef.current = 0;
                uploadedCountRef.current = 0;
                failedCountRef.current = 0;
                setFinalizedUuid(null);
                syncUploadCounters();

                setRecordingStatus('recording');
                if (hasMic) setMicStatus('active');
                if (hasSystem) setSystemStatus('active');

                startMediaRecorderForSegment(startSegIdx, baseDurationMs);
                startActiveTimer();
                await persistSessionSnapshot('recording');
                setStatusMessage(
                    existingUuid
                        ? 'Continuing recording in this meeting...'
                        : 'Recording live — chunks upload continuously.'
                );
                return true;
            } catch (err) {
                setRecordingStatus('idle');
                setErrorMessage(err?.response?.data?.message || 'Unable to start recording session.');
                return false;
            }
        },
        [capabilities.preferredMimeType, capabilities.supported, connectMicrophone, persistSessionSnapshot, startActiveTimer, startMediaRecorderForSegment, syncUploadCounters]
    );

    const pauseRecording = useCallback(() => {
        if (statusRef.current !== 'recording') return;
        stopActiveTimer();
        if (mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.pause();
        }
        setRecordingStatus('paused');
        setStatusMessage('Recording paused. Paused time is excluded from the recording.');
        persistSessionSnapshot('paused');
        if (sessionUuidRef.current) {
            axios.patch(`/api/v1/ai/meetings/${sessionUuidRef.current}`, {
                status: 'paused',
                duration_seconds: Math.floor(activeDurationMsRef.current / 1000),
            }).catch(() => {});
        }
    }, [persistSessionSnapshot, stopActiveTimer]);

    const resumeRecording = useCallback(() => {
        if (statusRef.current !== 'paused') return;
        if (audioCtxRef.current?.state === 'suspended') {
            audioCtxRef.current.resume().catch(() => {});
        }
        if (mediaRecorderRef.current?.state === 'paused') {
            mediaRecorderRef.current.resume();
        }
        setRecordingStatus('recording');
        startActiveTimer();
        setStatusMessage('Recording resumed.');
        persistSessionSnapshot('recording');
        if (sessionUuidRef.current) {
            axios.patch(`/api/v1/ai/meetings/${sessionUuidRef.current}`, {
                status: 'recording',
                duration_seconds: Math.floor(activeDurationMsRef.current / 1000),
            }).catch(() => {});
        }
    }, [persistSessionSnapshot, startActiveTimer]);

    const recoverSession = useCallback(
        async (targetUuid) => {
            setErrorMessage('');
            setStatusMessage('Loading interrupted session from local storage...');
            const localSession = await getSession(targetUuid);
            const localChunks = await getPendingChunks(targetUuid);

            if (!localSession && localChunks.length === 0) {
                setErrorMessage('No local recovery data was found for this recording session.');
                return false;
            }

            try {
                const serverRes = await axios.get(`/api/v1/ai/meetings/${targetUuid}`);
                const serverData = serverRes.data?.data;
                if (serverData?.status === 'finalized') {
                    await deleteSession(targetUuid);
                    setFinalizedUuid(targetUuid);
                    setRecordingStatus('completed');
                    return true;
                }

                const serverUploaded = new Set((serverData?.uploaded_sequences || []).map(Number));
                confirmedSequencesRef.current = serverUploaded;

                sessionUuidRef.current = targetUuid;
                setSessionUuid(targetUuid);
                setTitle(localSession?.title || serverData?.title || 'Recovered Meeting');
                titleRef.current = localSession?.title || serverData?.title || 'Recovered Meeting';
                mimeTypeRef.current = localSession?.mimeType || serverData?.mime_type || 'audio/webm';
                setMimeType(mimeTypeRef.current);

                activeDurationMsRef.current = Number(localSession?.activeDurationMs || (serverData?.duration_seconds || 0) * 1000);
                setDurationSeconds(Math.floor(activeDurationMsRef.current / 1000));
                takeStartSequenceRef.current = Math.max(1, Number(localSession?.takeStartSequence || 1));
                sequenceCounterRef.current = Math.max(
                    Number(localSession?.lastSequence || 0),
                    ...localChunks.map((c) => Number(c.sequence)),
                    ...Array.from(serverUploaded),
                    0
                );

                const remaining = [];
                for (const chunk of localChunks) {
                    if (serverUploaded.has(Number(chunk.sequence))) {
                        await deleteChunk(chunk.id);
                    } else {
                        remaining.push({ ...chunk, retryCount: 0 });
                    }
                }

                uploadQueueRef.current = remaining;
                uploadedCountRef.current = serverUploaded.size;
                recordedBytesRef.current = remaining.reduce((sum, c) => sum + Number(c.size || 0), 0);
                syncUploadCounters();

                return await finalizeOnServer();
            } catch (err) {
                setRecordingStatus('interrupted');
                setErrorMessage(err?.response?.data?.message || 'Unable to recover session right now. Please check your connection and retry.');
                return false;
            }
        },
        [finalizeOnServer, syncUploadCounters]
    );

    const retryPendingUploadsAndFinalize = useCallback(async () => {
        uploadQueueRef.current.forEach((c) => {
            c.retryCount = 0;
        });
        failedCountRef.current = 0;
        syncUploadCounters();
        return finalizeOnServer();
    }, [finalizeOnServer, syncUploadCounters]);

    // Online / Offline listeners for automatic chunk recovery
    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true);
            if (uploadQueueRef.current.length > 0) {
                uploadQueueRef.current.forEach((c) => {
                    c.retryCount = 0;
                });
                failedCountRef.current = 0;
                setStatusMessage('Connection restored — resuming pending chunk uploads.');
                processUploadQueue();
            }
        };
        const handleOffline = () => {
            setIsOnline(false);
            setStatusMessage('You are offline. Recording continues safely in local browser storage.');
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [processUploadQueue]);

    // Warn before leaving an active recording or while chunks remain unuploaded
    const hasUnsavedWork =
        ['recording', 'paused', 'stopping', 'finalizing'].includes(recordingStatus) || pendingChunks > 0;

    useEffect(() => {
        if (!hasUnsavedWork) return undefined;

        const handleBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = 'A meeting recording or upload is still in progress. Leaving now may interrupt it.';
            return event.returnValue;
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        const unregisterInertia = router.on('before', () => {
            return window.confirm('A meeting recording or upload is still in progress. Leave this page anyway?');
        });

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            if (typeof unregisterInertia === 'function') {
                unregisterInertia();
            }
        };
    }, [hasUnsavedWork]);

    // Cleanup timers & media tracks on unmount
    useEffect(() => {
        return () => {
            if (timerIntervalRef.current) window.clearInterval(timerIntervalRef.current);
            if (retryTimeoutRef.current) window.clearTimeout(retryTimeoutRef.current);
            stopLevelLoop();
            detachMic();
            detachSystemAudio();
            if (audioCtxRef.current) {
                audioCtxRef.current.close().catch(() => {});
            }
        };
    }, [detachMic, detachSystemAudio, stopLevelLoop]);

    return {
        capabilities,
        recordingStatus,
        sessionUuid,
        title,
        setTitle,
        mimeType,
        micStatus,
        systemStatus,
        audioInputDevices,
        selectedMicId,
        setSelectedMicId,
        refreshAudioDevices,
        statusMessage,
        errorMessage,
        durationSeconds,
        micLevel,
        systemLevel,
        mixedLevel,
        totalRecordedBytes,
        uploadedBytes,
        totalChunks,
        uploadedChunks,
        pendingChunks,
        failedChunks,
        isOnline,
        currentSegmentIndex,
        finalizedUuid,
        connectMicrophone,
        connectSystemAudio,
        startRecording,
        pauseRecording,
        resumeRecording,
        stopRecording,
        recoverSession,
        retryPendingUploadsAndFinalize,
    };
}
